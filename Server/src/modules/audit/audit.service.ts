import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter, Types } from 'mongoose';
import { ListActivityLogsDto } from './dto/list-activity-logs.dto';
import { ActivityLog, ActivityLogLevel, ActivityLogSource } from './schemas/activity-log.schema';

export interface RecordActivityInput {
  source?: ActivityLogSource;
  level?: ActivityLogLevel;
  category: string;
  action: string;
  success: boolean;
  userId?: string;
  userEmail?: string;
  workspaceId?: string;
  method?: string;
  path?: string;
  statusCode?: number;
  durationMs?: number;
  ip?: string;
  userAgent?: string;
  errorCode?: string;
  errorMessage?: string;
  details?: Record<string, unknown>;
}

export interface ActivityLogItem {
  id: string;
  createdAt: string;
  source: ActivityLogSource;
  level: ActivityLogLevel;
  category: string;
  action: string;
  success: boolean;
  userId: string | null;
  userEmail: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
  method: string | null;
  path: string | null;
  statusCode: number | null;
  durationMs: number | null;
  ip: string | null;
  userAgent: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  details: Record<string, unknown> | null;
}

export interface ActivityLogListResponse {
  items: ActivityLogItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  summary: { last24h: number; failures24h: number; activeUsers24h: number };
  categories: string[];
}

function toObjectId(value: string | undefined): Types.ObjectId | undefined {
  return value && Types.ObjectId.isValid(value) ? new Types.ObjectId(value) : undefined;
}

function truncate(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined;
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectModel(ActivityLog.name)
    private readonly activityLogModel: Model<ActivityLog>,
  ) {}

  /**
   * Fire-and-forget: logging must never slow down or break the action being
   * logged, so failures here are only written to the server console.
   */
  record(input: RecordActivityInput): void {
    void this.activityLogModel
      .create({
        source: input.source ?? ActivityLogSource.HTTP,
        level: input.level ?? (input.success ? ActivityLogLevel.INFO : ActivityLogLevel.ERROR),
        category: input.category,
        action: truncate(input.action, 200),
        success: input.success,
        userId: toObjectId(input.userId),
        userEmail: truncate(input.userEmail, 200),
        workspaceId: toObjectId(input.workspaceId),
        method: input.method,
        path: truncate(input.path, 500),
        statusCode: input.statusCode,
        durationMs: input.durationMs,
        ip: truncate(input.ip, 100),
        userAgent: truncate(input.userAgent, 300),
        errorCode: truncate(input.errorCode, 100),
        errorMessage: truncate(input.errorMessage, 1000),
        details: input.details,
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `Could not write activity log: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }

  async list(query: ListActivityLogsDto): Promise<ActivityLogListResponse> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;

    const filter: QueryFilter<ActivityLog> = {};
    if (query.category) filter.category = query.category;
    if (query.outcome) filter.success = query.outcome === 'success';
    if (query.source) filter.source = query.source;
    if (query.userId) filter.userId = new Types.ObjectId(query.userId);
    if (query.workspaceId) filter.workspaceId = new Types.ObjectId(query.workspaceId);
    if (query.from || query.to) {
      filter.createdAt = {
        ...(query.from ? { $gte: new Date(query.from) } : {}),
        ...(query.to ? { $lte: new Date(query.to) } : {}),
      };
    }
    const search = query.search?.trim();
    if (search) {
      const pattern = new RegExp(escapeRegex(search), 'i');
      filter.$or = [
        { userEmail: pattern },
        { action: pattern },
        { path: pattern },
        { errorMessage: pattern },
        { errorCode: pattern },
        { ip: pattern },
      ];
    }

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [rows, total, last24h, failures24h, activeUsers, categories] = await Promise.all([
      this.activityLogModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.activityLogModel.countDocuments(filter).exec(),
      this.activityLogModel.countDocuments({ createdAt: { $gte: since24h } }).exec(),
      this.activityLogModel
        .countDocuments({ createdAt: { $gte: since24h }, success: false })
        .exec(),
      this.activityLogModel
        .distinct('userId', { createdAt: { $gte: since24h }, userId: { $ne: null } })
        .exec(),
      this.activityLogModel.distinct('category').exec(),
    ]);

    const workspaceIds = [
      ...new Set(rows.map((row) => row.workspaceId?.toString()).filter(Boolean)),
    ] as string[];
    const workspaceNames = new Map<string, string>();
    if (workspaceIds.length) {
      const workspaces = await this.activityLogModel.db
        .collection<{ _id: Types.ObjectId; name?: string }>('workspaces')
        .find(
          { _id: { $in: workspaceIds.map((id) => new Types.ObjectId(id)) } },
          { projection: { name: 1 } },
        )
        .toArray();
      for (const workspace of workspaces) {
        workspaceNames.set(workspace._id.toString(), workspace.name ?? '');
      }
    }

    return {
      items: rows.map((row) => {
        const workspaceId = row.workspaceId?.toString() ?? null;
        return {
          id: String(row._id),
          createdAt: new Date(row.createdAt).toISOString(),
          source: row.source,
          level: row.level,
          category: row.category,
          action: row.action,
          success: row.success,
          userId: row.userId?.toString() ?? null,
          userEmail: row.userEmail ?? null,
          workspaceId,
          workspaceName: workspaceId ? (workspaceNames.get(workspaceId) ?? null) : null,
          method: row.method ?? null,
          path: row.path ?? null,
          statusCode: row.statusCode ?? null,
          durationMs: row.durationMs ?? null,
          ip: row.ip ?? null,
          userAgent: row.userAgent ?? null,
          errorCode: row.errorCode ?? null,
          errorMessage: row.errorMessage ?? null,
          details: row.details ?? null,
        };
      }),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      summary: { last24h, failures24h, activeUsers24h: activeUsers.length },
      categories: (categories as string[]).filter(Boolean).sort(),
    };
  }
}
