import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/types/auth-user.type';
import { ContactEmailStatus } from '../contacts/constants/contact.enums';
import { Contact, ContactDocument } from '../contacts/schemas/contact.schema';
import { EmailDeliverability } from './constants/email-verification.enums';
import {
  EmailVerificationLog,
  EmailVerificationLogDocument,
} from './schemas/email-verification-log.schema';
import { EmailVerifierService } from './email-verifier.service';
import { EmailVerificationResult } from './types/email-verification.result';
import { WorkspacesService } from '../workspaces/workspaces.service';
import {
  appendOwnerScope,
} from '../workspaces/constants/workspace-data-access';

export interface ContactVerificationSummary {
  /** Contacts examined (after scope + skip filters). */
  processed: number;
  deliverable: number;
  undeliverable: number;
  risky: number;
  unknown: number;
  /** Contacts whose stored emailStatus changed as a result. */
  updated: number;
}

/** One row in the recent-checks history. */
export interface VerificationHistoryItem {
  email: string;
  deliverability: EmailDeliverability;
  reason: string;
  score: number;
  checkCount: number;
  lastCheckedAt: string;
}

/**
 * Maps a deliverability verdict onto the contact's stored email status. Only the
 * two confident verdicts move the needle: clean "deliverable" → valid,
 * hard-bounce "undeliverable" → invalid. Risky/unknown stays "unknown" so we
 * neither send with false confidence nor discard a possibly-good address.
 */
function statusFor(deliverability: EmailDeliverability): ContactEmailStatus | null {
  switch (deliverability) {
    case EmailDeliverability.DELIVERABLE:
      return ContactEmailStatus.VALID;
    case EmailDeliverability.UNDELIVERABLE:
      return ContactEmailStatus.INVALID;
    default:
      return ContactEmailStatus.UNKNOWN;
  }
}

@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);

  constructor(
    private readonly verifier: EmailVerifierService,
    @InjectModel(Contact.name)
    private readonly contactModel: Model<ContactDocument>,
    @InjectModel(EmailVerificationLog.name)
    private readonly logModel: Model<EmailVerificationLogDocument>,
    private readonly workspacesService: WorkspacesService,
  ) {}

  private workspaceObjectId(authUser: AuthUser): Types.ObjectId {
    if (!authUser.workspaceId || !Types.ObjectId.isValid(authUser.workspaceId)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_CONTEXT_REQUIRED',
        'A valid workspace context is required',
      );
    }
    return new Types.ObjectId(authUser.workspaceId);
  }

  /** Workspace id when present, else null — history is best-effort, never blocks. */
  private optionalWorkspaceId(authUser: AuthUser): Types.ObjectId | null {
    return authUser.workspaceId && Types.ObjectId.isValid(authUser.workspaceId)
      ? new Types.ObjectId(authUser.workspaceId)
      : null;
  }

  /** Ad-hoc single-address verification; records the result in history. */
  async verify(authUser: AuthUser, email: string): Promise<EmailVerificationResult> {
    const result = await this.verifier.verifyOne(email);
    await this.recordHistory(authUser, [result]);
    return result;
  }

  /** Ad-hoc multi-address verification; records the results in history. */
  async verifyBatch(authUser: AuthUser, emails: string[]): Promise<EmailVerificationResult[]> {
    const results = await this.verifier.verifyMany(emails);
    await this.recordHistory(authUser, results);
    return results;
  }

  /** Recent checked addresses, newest first. */
  async listHistory(authUser: AuthUser, limit = 50): Promise<VerificationHistoryItem[]> {
    const workspaceId = this.optionalWorkspaceId(authUser);
    if (!workspaceId) {
      return [];
    }
    const filter: Record<string, unknown> = { workspaceId };
    const access = await this.workspacesService.getUserDataAccess(workspaceId.toString(), authUser);
    appendOwnerScope(filter, access.dataAccess.emailVerifier, authUser.sub);
    const rows = await this.logModel
      .find(filter)
      .sort({ lastCheckedAt: -1 })
      .limit(Math.max(1, Math.min(limit, 200)))
      .lean<
        Array<{
          email: string;
          deliverability: EmailDeliverability;
          reason: string;
          score: number;
          checkCount: number;
          lastCheckedAt: Date;
        }>
      >()
      .exec();

    return rows.map((row) => ({
      email: row.email,
      deliverability: row.deliverability,
      reason: row.reason,
      score: row.score,
      checkCount: row.checkCount,
      lastCheckedAt: new Date(row.lastCheckedAt).toISOString(),
    }));
  }

  /** Clears the workspace's verification history. */
  async clearHistory(authUser: AuthUser): Promise<{ cleared: number }> {
    const workspaceId = this.workspaceObjectId(authUser);
    const filter: Record<string, unknown> = { workspaceId };
    const access = await this.workspacesService.getUserDataAccess(workspaceId.toString(), authUser);
    appendOwnerScope(filter, access.dataAccess.emailVerifier, authUser.sub);
    const res = await this.logModel.deleteMany(filter);
    return { cleared: res.deletedCount ?? 0 };
  }

  /** Upserts one history row per address. Never throws into the caller. */
  private async recordHistory(
    authUser: AuthUser,
    results: EmailVerificationResult[],
  ): Promise<void> {
    const workspaceId = this.optionalWorkspaceId(authUser);
    if (!workspaceId || results.length === 0) {
      return;
    }
    const now = new Date();
    const writes = results
      .filter((r) => r.email)
      .map((r) => ({
        updateOne: {
          filter: { workspaceId, email: r.email },
          update: {
            $set: {
              createdBy: new Types.ObjectId(authUser.sub),
              deliverability: r.deliverability,
              reason: r.reason,
              score: r.score,
              lastCheckedAt: now,
            },
            $inc: { checkCount: 1 },
          },
          upsert: true,
        },
      }));

    if (writes.length === 0) {
      return;
    }
    try {
      await this.logModel.bulkWrite(writes, { ordered: false });
    } catch (error) {
      this.logger.warn(
        `Failed to record verification history: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /**
   * Verifies the workspace's contacts and writes the resulting email status back
   * so campaigns can skip the undeliverable ones and stop bouncing.
   */
  async verifyContacts(
    authUser: AuthUser,
    options: { contactIds?: string[]; onlyUnverified?: boolean },
  ): Promise<ContactVerificationSummary> {
    const workspaceId = this.workspaceObjectId(authUser);
    const onlyUnverified = options.onlyUnverified ?? true;

    const filter: Record<string, unknown> = { workspaceId };
    if (options.contactIds?.length) {
      filter._id = {
        $in: options.contactIds
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id)),
      };
    }
    if (onlyUnverified) {
      // Never re-touch addresses we already know are good/bad, bounced or
      // suppressed — only resolve the unknowns.
      filter.emailStatus = ContactEmailStatus.UNKNOWN;
    } else {
      // A forced re-check still leaves bounced/suppressed decisions in place.
      filter.emailStatus = {
        $nin: [ContactEmailStatus.BOUNCED, ContactEmailStatus.SUPPRESSED],
      };
    }

    const contacts = await this.contactModel
      .find(filter)
      .select('_id email emailStatus')
      .lean<Array<{ _id: Types.ObjectId; email: string; emailStatus: ContactEmailStatus }>>()
      .exec();

    const summary: ContactVerificationSummary = {
      processed: contacts.length,
      deliverable: 0,
      undeliverable: 0,
      risky: 0,
      unknown: 0,
      updated: 0,
    };

    if (contacts.length === 0) {
      return summary;
    }

    const results = await this.verifier.verifyMany(contacts.map((contact) => contact.email));
    const writes: Array<{
      updateOne: {
        filter: { _id: Types.ObjectId };
        update: { $set: { emailStatus: ContactEmailStatus } };
      };
    }> = [];

    contacts.forEach((contact, index) => {
      const result = results[index];
      switch (result.deliverability) {
        case EmailDeliverability.DELIVERABLE:
          summary.deliverable += 1;
          break;
        case EmailDeliverability.UNDELIVERABLE:
          summary.undeliverable += 1;
          break;
        case EmailDeliverability.RISKY:
          summary.risky += 1;
          break;
        default:
          summary.unknown += 1;
      }

      const nextStatus = statusFor(result.deliverability);
      if (nextStatus && nextStatus !== contact.emailStatus) {
        writes.push({
          updateOne: {
            filter: { _id: contact._id },
            update: { $set: { emailStatus: nextStatus } },
          },
        });
      }
    });

    if (writes.length > 0) {
      await this.contactModel.bulkWrite(writes);
      summary.updated = writes.length;
    }

    this.logger.log(
      `Verified ${summary.processed} contacts (${summary.updated} updated) for workspace ${authUser.workspaceId}`,
    );

    return summary;
  }
}
