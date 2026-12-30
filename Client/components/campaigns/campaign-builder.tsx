'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Loader2, Pause, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { ROUTES } from '@/lib/constants/routes';
import { CampaignStepper, type CampaignStep } from '@/components/campaigns/campaign-stepper';
import { ContactFormDialog } from '@/components/contacts/contact-form-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  CampaignSendingProfileBadge,
  CampaignSendingProfilePicker,
  SENDING_PROFILES,
} from '@/components/campaigns/campaign-sending-profile';
import { CampaignTestEmailCard } from '@/components/campaigns/campaign-test-email-card';
import { CampaignHistoryDetailsPanel } from '@/components/campaigns/campaign-history-details-dialog';
import { EmailTemplateBuilder } from '@/components/templates/email-template-builder';
import {
  createCampaign,
  deleteCampaign,
  getCampaignContacts,
  getCampaigns,
  pauseCampaign,
  resumeCampaign,
  startCampaign,
  updateCampaign,
} from '@/lib/api/campaigns';
import { createTemplate } from '@/lib/api/templates';
import { bulkAddLabelToContacts, updateContact } from '@/lib/api/contacts';
import { getAllContacts, getContactCategorySummary } from '@/lib/api/contacts';
import type { ContactCategorySummaryItem } from '@/lib/types/contact';
import { getSegments } from '@/lib/api/segments';
import { getSenderAccounts } from '@/lib/api/sender-accounts';
import { getTemplates } from '@/lib/api/templates';
import { HttpClientError } from '@/lib/api/errors';
import { canEditFeature } from '@/lib/constants/permissions';
import { useAuthStore } from '@/lib/stores/auth-store';
import type { Campaign, CampaignBuilderValues } from '@/lib/types/campaign';
import type { Contact, ContactsPagination } from '@/lib/types/contact';
import type { Segment } from '@/lib/types/segment';
import type { SenderAccount } from '@/lib/types/sender-account';
import type { MarketingTemplate } from '@/lib/types/template';
import type { ContactFormValues } from '@/lib/validators/contact';
import {
  campaignBuilderSchema,
  type CampaignBuilderFormValues,
} from '@/lib/validators/campaign';

const CAMPAIGN_STEPS: CampaignStep[] = [
  { id: 'details', label: 'Details' },
  { id: 'channel', label: 'Channel' },
  { id: 'audience', label: 'Audience' },
  { id: 'senders', label: 'Senders' },
  { id: 'template', label: 'Template' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'review', label: 'Review & Launch' },
];

const STEP_FIELDS: string[][] = [
  ['name'],
  ['channel'],
  ['targetMode', 'segmentId', 'contactIds', 'categoryName', 'cityName', 'countryName', 'createdById'],
  ['senderAccountIds'],
  // Step 5's template requirement depends on messageMode; checked in handleNext.
  [],
  ['scheduleMode', 'timezone', 'startAt'],
  [],
];

const DEFAULT_AUDIENCE_PAGINATION: ContactsPagination = {
  page: 1,
  limit: 10,
  total: 0,
  totalPages: 1,
};

function getErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Something went wrong. Please try again.';
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return <p className="text-xs text-rose-400">{message}</p>;
}

function getContactLabel(contact: Contact): string {
  if (contact.fullName && contact.fullName.trim().length > 0) {
    return contact.fullName;
  }

  const fromParts = [contact.firstName, contact.lastName].filter(Boolean).join(' ').trim();
  if (fromParts.length > 0) {
    return fromParts;
  }

  return contact.email ?? contact.phone ?? 'Contact';
}

function toggleId(ids: string[], id: string, checked: boolean): string[] {
  if (checked) {
    return Array.from(new Set([...ids, id]));
  }

  return ids.filter((item) => item !== id);
}

function toPreviewDocument(html: string): string {
  if (/<html[\s>]/i.test(html)) {
    return html;
  }

  return `<!doctype html><html><head><meta charset="utf-8" /><style>body{margin:0;padding:0;}</style></head><body>${html}</body></html>`;
}

function formatCampaignTimestamp(timestamp?: string): string {
  if (!timestamp) {
    return 'Recently updated';
  }

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return 'Recently updated';
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function getStatusBadgeVariant(status?: string): 'neutral' | 'success' | 'warning' | 'danger' {
  switch (status) {
    case 'completed':
      return 'success';
    case 'running':
    case 'scheduled':
      return 'warning';
    case 'cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function buildRerunDefaults(campaign: Campaign): CampaignBuilderFormValues {
  return {
    name: `${campaign.name} (rerun)`,
    description: '',
    channel: 'email',
    targetMode: campaign.segmentId ? 'segment' : 'contacts',
    segmentId: campaign.segmentId ?? '',
    categoryName: '',
    cityName: '',
    countryName: '',
    createdById: '',
    contactIds: campaign.segmentId ? [] : campaign.contactIds,
    senderAccountIds: campaign.senderAccountIds,
    templateId: '',
    scheduleMode: 'now',
    timezone: campaign.timezone || 'UTC',
    startAt: '',
    sendingProfile: campaign.sendingProfile ?? 'custom',
    sendingWindowStart: campaign.sendingWindowStart ?? '',
    sendingWindowEnd: campaign.sendingWindowEnd ?? '',
    dailyCap: campaign.dailyCap ?? undefined,
    rampEnabled: campaign.rampEnabled ?? false,
    rampStartCap: campaign.rampStartCap ?? 30,
    rampStepPerDay: campaign.rampStepPerDay ?? 10,
    rampMaxCap: campaign.rampMaxCap ?? 100,
    mirrorToSentFolder: campaign.mirrorToSentFolder ?? false,
  };
}

/**
 * Reconstructs form values for a DRAFT campaign so "Continue Editing" resumes
 * the same unfinished campaign in place (name/template/schedule preserved),
 * instead of the "(rerun)" copy that buildRerunDefaults makes for campaigns
 * that already sent.
 */
function buildResumeDraftDefaults(campaign: Campaign): CampaignBuilderFormValues {
  return {
    name: campaign.name,
    description: '',
    channel: campaign.channel ?? 'email',
    targetMode: campaign.segmentId ? 'segment' : 'contacts',
    segmentId: campaign.segmentId ?? '',
    categoryName: '',
    cityName: '',
    countryName: '',
    createdById: '',
    contactIds: campaign.segmentId ? [] : campaign.contactIds,
    senderAccountIds: campaign.senderAccountIds,
    templateId: campaign.templateId ?? '',
    scheduleMode: campaign.startAt ? 'scheduled' : 'now',
    timezone: campaign.timezone || 'UTC',
    startAt: campaign.startAt ?? '',
    sendingProfile: campaign.sendingProfile ?? 'custom',
    sendingWindowStart: campaign.sendingWindowStart ?? '',
    sendingWindowEnd: campaign.sendingWindowEnd ?? '',
    dailyCap: campaign.dailyCap ?? undefined,
    rampEnabled: campaign.rampEnabled ?? false,
    rampStartCap: campaign.rampStartCap ?? 30,
    rampStepPerDay: campaign.rampStepPerDay ?? 10,
    rampMaxCap: campaign.rampMaxCap ?? 100,
    mirrorToSentFolder: campaign.mirrorToSentFolder ?? false,
  };
}

const DEFAULT_CAMPAIGN_VALUES: CampaignBuilderFormValues = {
  name: '',
  description: '',
  channel: 'email',
  targetMode: 'contacts',
  segmentId: '',
  categoryName: '',
  cityName: '',
  countryName: '',
  createdById: '',
  contactIds: [],
  senderAccountIds: [],
  templateId: '',
  scheduleMode: 'now',
  timezone: 'UTC',
  startAt: '',
  sendingProfile: 'custom',
  sendingWindowStart: '',
  sendingWindowEnd: '',
  dailyCap: undefined,
  rampEnabled: false,
  rampStartCap: 30,
  rampStepPerDay: 10,
  rampMaxCap: 100,
  mirrorToSentFolder: false,
};

interface CampaignDraft {
  values: CampaignBuilderFormValues;
  currentStep: number;
  activeCampaignId: string | null;
  messageMode?: 'template' | 'custom';
  customMessage?: string;
  updatedAt: string;
}

/** True when the editor holds only empty markup (e.g. "<p><br></p>"). */
function isCustomMessageEmpty(html: string): boolean {
  return !html.replace(/<[^>]*>/g, '').replace(/&nbsp;|\u00a0/g, ' ').trim();
}

function isDraftEmpty(values: CampaignBuilderFormValues): boolean {
  return (
    !values.name &&
    !values.description &&
    (!values.contactIds || values.contactIds.length === 0) &&
    !values.categoryName &&
    (!values.senderAccountIds || values.senderAccountIds.length === 0) &&
    !values.templateId
  );
}

export function CampaignBuilder() {
  const user = useAuthStore((state) => state.user);
  if (!user?.id || !user.workspaceId) return null;

  const draftKey = `campaign_builder_draft:${user.workspaceId}:${user.id}`;
  return (
    <WorkspaceCampaignBuilder
      key={draftKey}
      draftKey={draftKey}
      canEditCampaigns={canEditFeature(user, 'campaigns')}
      canEditContacts={canEditFeature(user, 'contacts')}
    />
  );
}

function WorkspaceCampaignBuilder({
  draftKey,
  canEditCampaigns,
  canEditContacts,
}: {
  draftKey: string;
  canEditCampaigns: boolean;
  canEditContacts: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<'list' | 'builder'>('list');
  const [currentStep, setCurrentStep] = useState(0);
  const [isLoadingOptions, setIsLoadingOptions] = useState(true);
  const [optionErrors, setOptionErrors] = useState<string[]>([]);
  const [isLoadingRecentCampaigns, setIsLoadingRecentCampaigns] = useState(true);
  const [isLoadingAudience, setIsLoadingAudience] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [isAudienceBulkLoading, setIsAudienceBulkLoading] = useState(false);
  const [isAudienceSaving, setIsAudienceSaving] = useState(false);
  const [lastLaunchedCampaignId, setLastLaunchedCampaignId] = useState<string | null>(null);
  const [deletingCampaignId, setDeletingCampaignId] = useState<string | null>(null);
  const [campaignToDelete, setCampaignToDelete] = useState<Campaign | null>(null);
  const [pausingCampaignId, setPausingCampaignId] = useState<string | null>(null);
  const [resumingCampaignId, setResumingCampaignId] = useState<string | null>(null);
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);
  const [messageMode, setMessageMode] = useState<'template' | 'custom'>('template');
  const [customMessage, setCustomMessage] = useState('');
  const [isCreatingCustomTemplate, setIsCreatingCustomTemplate] = useState(false);
  const hasServerDraftRef = useRef(false);
  // Personal template created from the custom message, reused across
  // draft saves / launch while the message text stays unchanged.
  const customTemplateRef = useRef<{ id: string; key: string } | null>(null);

  const [pendingDraft, setPendingDraft] = useState<CampaignDraft | null>(null);
  const [isReadyToSave, setIsReadyToSave] = useState(false);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [categories, setCategories] = useState<ContactCategorySummaryItem[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [senderAccounts, setSenderAccounts] = useState<SenderAccount[]>([]);
  const [templates, setTemplates] = useState<MarketingTemplate[]>([]);
  const [recentCampaigns, setRecentCampaigns] = useState<Campaign[]>([]);
  // Mirrors recentCampaigns for code paths that need the freshest list
  // without waiting for a render (draft-row resolution).
  const recentCampaignsRef = useRef<Campaign[]>([]);
  const [detailsCampaign, setDetailsCampaign] = useState<Campaign | null>(null);
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);
  const [campaignAudience, setCampaignAudience] = useState<Contact[]>([]);
  const [audiencePagination, setAudiencePagination] = useState<ContactsPagination>(
    DEFAULT_AUDIENCE_PAGINATION,
  );
  const [selectedAudienceIds, setSelectedAudienceIds] = useState<string[]>([]);
  const [audienceLabelInput, setAudienceLabelInput] = useState('');
  const [editingAudienceContact, setEditingAudienceContact] = useState<Contact | null>(null);

  const form = useForm<CampaignBuilderFormValues>({
    resolver: zodResolver(campaignBuilderSchema) as never,
    defaultValues: DEFAULT_CAMPAIGN_VALUES,
  });

  const watchedChannel = useWatch({
    control: form.control,
    name: 'channel',
  }) ?? 'email';

  const watchedTargetMode = useWatch({
    control: form.control,
    name: 'targetMode',
  }) ?? 'contacts';

  const watchedSegmentId = useWatch({
    control: form.control,
    name: 'segmentId',
  }) ?? '';

  const watchedContactIdsRaw = useWatch({
    control: form.control,
    name: 'contactIds',
  });
  const watchedContactIds = useMemo(
    () => watchedContactIdsRaw ?? [],
    [watchedContactIdsRaw],
  );

  const watchedSenderAccountIdsRaw = useWatch({
    control: form.control,
    name: 'senderAccountIds',
  });
  const watchedSenderAccountIds = useMemo(
    () => watchedSenderAccountIdsRaw ?? [],
    [watchedSenderAccountIdsRaw],
  );

  const watchedTemplateId = useWatch({
    control: form.control,
    name: 'templateId',
  }) ?? '';

  const watchedScheduleMode = useWatch({
    control: form.control,
    name: 'scheduleMode',
  }) ?? 'now';

  const watchedSendingProfile = useWatch({
    control: form.control,
    name: 'sendingProfile',
  }) ?? 'custom';

  const preset =
    watchedChannel === 'email' &&
    watchedSendingProfile !== 'custom' &&
    watchedSendingProfile !== 'priority'
      ? SENDING_PROFILES[watchedSendingProfile]
      : null;

  const watchedTimezone = useWatch({
    control: form.control,
    name: 'timezone',
  }) ?? 'UTC';

  const watchedCategoryName = useWatch({
    control: form.control,
    name: 'categoryName',
  }) ?? '';

  const watchedCityName = useWatch({
    control: form.control,
    name: 'cityName',
  }) ?? '';

  const watchedCountryName = useWatch({
    control: form.control,
    name: 'countryName',
  }) ?? '';

  const watchedCreatedById = useWatch({
    control: form.control,
    name: 'createdById',
  }) ?? '';

  const formValues = form.watch();

  // Mount effect: Check for existing draft in localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const timezone = getBrowserTimezone();
      form.setValue('timezone', timezone, { shouldDirty: false });

      // Defer to resolvePendingDraft: it hides the row when the server
      // already saved this campaign. recentCampaignsRef is empty on the
      // first pass, so the post-load effect re-resolves against the real
      // server list once getCampaigns returns.
      const resolved = resolvePendingDraft(recentCampaignsRef.current);
      if (resolved) {
        setPendingDraft({ ...resolved, values: { ...resolved.values, timezone } });
      } else {
        setPendingDraft(null);
      }
      setIsReadyToSave(true);
    }
    // resolvePendingDraft reads localStorage + the ref; mount-only is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, draftKey]);

  // Auto-save effect: only while the builder is open. An empty form never
  // overwrites the stored draft — that's cleared explicitly (launch / discard).
  // Once the campaign exists on the server (explicit or auto draft save), the
  // local unsaved copy is redundant: re-writing it resurrects the "unsaved
  // draft" row in the list next to the server draft.
  useEffect(() => {
    if (!isReadyToSave || view !== 'builder') return;
    if (hasServerDraftRef.current && activeCampaignId) {
      localStorage.removeItem(draftKey);
      return;
    }
    if (isDraftEmpty(formValues)) return;

    const draft: CampaignDraft = {
      values: formValues,
      currentStep,
      activeCampaignId,
      messageMode,
      customMessage,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(draftKey, JSON.stringify(draft));
  }, [formValues, currentStep, activeCampaignId, isReadyToSave, view, draftKey, messageMode, customMessage]);

  /**
   * Reads the local unsaved draft and suppresses it when the server already
   * has that same campaign (matched by id, or by name among server drafts).
   * Without this check the browser-local row shows up next to the server
   * draft of the same campaign — the "campaign appears twice" bug.
   */
  const resolvePendingDraft = (campaigns: Campaign[]): CampaignDraft | null => {
    let saved: CampaignDraft | null = null;
    try {
      const raw = localStorage.getItem(draftKey);
      const parsed = raw ? (JSON.parse(raw) as CampaignDraft) : null;
      if (parsed?.values && !isDraftEmpty(parsed.values)) saved = parsed;
    } catch {
      saved = null;
    }
    if (!saved) return null;

    const sameId = saved.activeCampaignId
      ? campaigns.some((campaign) => campaign.id === saved?.activeCampaignId)
      : false;
    const name = saved.values.name?.trim().toLowerCase();
    const sameName = name
      ? campaigns.some(
          (campaign) =>
            campaign.status === 'draft' && campaign.name.trim().toLowerCase() === name,
        )
      : false;
    if (sameId || sameName) {
      // The server has this campaign; the local copy is stale.
      localStorage.removeItem(draftKey);
      return null;
    }
    return saved;
  };

  /** Back to the campaigns list, refreshing the "Unsaved draft" row from storage. */
  const showCampaignList = () => {
    // recentCampaigns refresh happens in loadRecentCampaigns; resolving
    // against the freshest copy of the list avoids a stale-closure match.
    setPendingDraft(resolvePendingDraft(recentCampaignsRef.current));
    setView('list');
  };

  /** "Continue Editing" on the local unsaved-draft row. */
  const handleResumeDraft = () => {
    if (!canEditCampaigns) return;
    if (!pendingDraft) return;
    form.reset({ ...pendingDraft.values, timezone: getBrowserTimezone() });
    setMessageMode(pendingDraft.messageMode ?? 'template');
    setCustomMessage(pendingDraft.customMessage ?? '');
    setCurrentStep(pendingDraft.currentStep);
    setActiveCampaignId(pendingDraft.activeCampaignId);
    setLastLaunchedCampaignId(null);
    setIsReadyToSave(true);
    setView('builder');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** Top-right "+ Start New Campaign" button on the campaigns list. */
  const handleStartNewCampaign = () => {
    if (!canEditCampaigns) return;
    form.reset({ ...DEFAULT_CAMPAIGN_VALUES, timezone: getBrowserTimezone() });
    setMessageMode('template');
    setCustomMessage('');
    setActiveCampaignId(null);
    setLastLaunchedCampaignId(null);
    setCurrentStep(0);
    setView('builder');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** Opens a draft or manually paused campaign in the builder for in-place edits. */
  const handleEditCampaign = (campaign: Campaign) => {
    if (!canEditCampaigns) return;
    if (
      campaign.status !== 'draft' &&
      !(campaign.status === 'paused' && campaign.stopReason === 'manually stopped')
    ) {
      return;
    }
    form.reset({ ...buildResumeDraftDefaults(campaign), timezone: getBrowserTimezone() });
    setActiveCampaignId(campaign.id);
    setLastLaunchedCampaignId(null);
    setCurrentStep(0);
    setView('builder');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDiscardDraft = () => {
    localStorage.removeItem(draftKey);
    setPendingDraft(null);
    toast.info('Draft discarded.');
  };

  const loadOptions = useCallback(async (channel: 'email' | 'whatsapp') => {
    setIsLoadingOptions(true);

    const [contactsResult, segmentsResult, senderResult, templateResult, categoriesResult] = await Promise.allSettled([
      getAllContacts(),
      getSegments({ page: 1, limit: 100 }),
      getSenderAccounts(channel),
      getTemplates({ page: 1, limit: 100, type: channel }),
      getContactCategorySummary(),
    ]);

    if (contactsResult.status === 'fulfilled') {
      setContacts(contactsResult.value);
    } else {
      setContacts([]);
    }

    if (segmentsResult.status === 'fulfilled') {
      setSegments(segmentsResult.value.items);
    } else {
      setSegments([]);
    }

    if (senderResult.status === 'fulfilled') {
      setSenderAccounts(senderResult.value);
    } else {
      setSenderAccounts([]);
    }

    if (templateResult.status === 'fulfilled') {
      setTemplates(templateResult.value.items);
    } else {
      setTemplates([]);
    }

    if (categoriesResult.status === 'fulfilled') {
      setCategories(categoriesResult.value.categories);
    } else {
      setCategories([]);
    }

    const results = [
      { label: 'Contacts', result: contactsResult },
      { label: 'Segments', result: segmentsResult },
      { label: 'Sender accounts', result: senderResult },
      { label: 'Templates', result: templateResult },
      { label: 'Categories', result: categoriesResult },
    ];
    setOptionErrors(
      results.flatMap(({ label, result }) =>
        result.status === 'rejected' ? [label + ': ' + getErrorMessage(result.reason)] : [],
      ),
    );

    setIsLoadingOptions(false);
  }, []);

  useEffect(() => {
    // Viewing existing campaigns needs only campaign APIs. Builder-only APIs
    // can fail (or be forbidden) without preventing delivery details opening.
    if (view === 'builder') void loadOptions(watchedChannel);
  }, [loadOptions, watchedChannel, view]);

  useEffect(() => {
    if (watchedChannel !== 'email') {
      form.setValue('channel', 'email', { shouldDirty: true });
      form.setValue('senderAccountIds', [], { shouldDirty: true });
      form.setValue('templateId', '', { shouldDirty: true });
    }
  }, [form, watchedChannel]);

  const loadRecentCampaigns = useCallback(async () => {
    setIsLoadingRecentCampaigns(true);

    try {
      // High limit so the campaigns list shows everything (drafts + sent) by
      // default, not just the last few — server caps at 100 per request.
      const response = await getCampaigns({ page: 1, limit: 100 });
      setRecentCampaigns(response.items);
      recentCampaignsRef.current = response.items;
      setDetailsCampaign((current) => {
        if (!current) return current;
        return response.items.find((item) => item.id === current.id) ?? current;
      });
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
      setRecentCampaigns([]);
      recentCampaignsRef.current = [];
    } finally {
      setIsLoadingRecentCampaigns(false);
    }
  }, []);

  useEffect(() => {
    void loadRecentCampaigns().then(() => {
      // Once the server list is known, drop the local unsaved-draft row when
      // the server already saved that campaign (otherwise it shows twice).
      setPendingDraft((current) => {
        if (!current) return current;
        return resolvePendingDraft(recentCampaignsRef.current);
      });
    });
    // resolvePendingDraft reads localStorage + the ref; run-once on mount is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadRecentCampaigns]);

  const loadCampaignAudience = useCallback(
    async (campaign: Campaign, page = 1) => {
      setSelectedCampaign(campaign);
      setIsLoadingAudience(true);

      try {
        const response = await getCampaignContacts(campaign.id, {
          page,
          limit: audiencePagination.limit,
        });
        setCampaignAudience(response.items);
        setAudiencePagination(response.pagination);
        setSelectedAudienceIds([]);
      } catch (error: unknown) {
        toast.error(getErrorMessage(error));
        setCampaignAudience([]);
        setAudiencePagination(DEFAULT_AUDIENCE_PAGINATION);
      } finally {
        setIsLoadingAudience(false);
      }
    },
    [audiencePagination.limit],
  );

  const selectedSegment = useMemo(
    () => segments.find((segment) => segment.id === watchedSegmentId),
    [segments, watchedSegmentId],
  );

  const selectedContacts = useMemo(() => {
    const selectedIds = new Set(watchedContactIds);
    return contacts.filter((contact) => selectedIds.has(contact.id));
  }, [contacts, watchedContactIds]);

  /** Contacts belonging to the category chosen in the By Category audience mode. */
  const categoryContacts = useMemo(
    () =>
      watchedCategoryName
        ? contacts.filter(
            (contact) =>
              (contact.category ?? '').trim().toLowerCase() ===
              watchedCategoryName.trim().toLowerCase(),
          )
        : [],
    [contacts, watchedCategoryName],
  );

  /** First audience contact with an email — fills {{merge tags}} in the Step 7 test send. */
  const sampleTestContact = useMemo<Contact | null>(() => {
    const hasEmail = (contact: Contact) => Boolean(contact.email);
    const matches = (value: unknown, wanted: string) =>
      String(value ?? '').trim().toLowerCase() === wanted.trim().toLowerCase();

    switch (watchedTargetMode) {
      case 'contacts':
        return selectedContacts.find(hasEmail) ?? null;
      case 'category':
        return watchedCategoryName
          ? contacts.find((c) => hasEmail(c) && matches(c.category, watchedCategoryName)) ?? null
          : null;
      case 'city':
        return watchedCityName
          ? contacts.find((c) => hasEmail(c) && matches(c.customFields?.city, watchedCityName)) ?? null
          : null;
      case 'country':
        return watchedCountryName
          ? contacts.find((c) => hasEmail(c) && matches(c.customFields?.country, watchedCountryName)) ??
              null
          : null;
      case 'creator':
        return watchedCreatedById
          ? contacts.find((c) => hasEmail(c) && c.createdBy?.id === watchedCreatedById) ?? null
          : null;
      default:
        return null;
    }
  }, [
    contacts,
    selectedContacts,
    watchedTargetMode,
    watchedCategoryName,
    watchedCityName,
    watchedCountryName,
    watchedCreatedById,
  ]);

  /**
   * Distinct cities/countries present on the loaded contacts (from
   * customFields.city / customFields.country, e.g. imported leads), with a
   * contact count each — used by the "By City" / "By Country" audience modes.
   */
  const cityOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const contact of contacts) {
      const city = String(contact.customFields?.city ?? '').trim();
      if (!city) continue;
      counts.set(city, (counts.get(city) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city));
  }, [contacts]);

  const countryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const contact of contacts) {
      const country = String(contact.customFields?.country ?? '').trim();
      if (!country) continue;
      counts.set(country, (counts.get(country) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([country, count]) => ({ country, count }))
      .sort((a, b) => b.count - a.count || a.country.localeCompare(b.country));
  }, [contacts]);

  const creatorOptions = useMemo(() => {
    const counts = new Map<string, { id: string; fullName: string; email: string; count: number }>();
    for (const contact of contacts) {
      const creator = contact.createdBy;
      if (!creator?.id) continue;

      const current = counts.get(creator.id);
      counts.set(creator.id, {
        id: creator.id,
        fullName: creator.fullName,
        email: creator.email,
        count: (current?.count ?? 0) + 1,
      });
    }

    return Array.from(counts.values())
      .map((creator) => ({
        ...creator,
        label: creator.fullName.trim() || creator.email || creator.id,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [contacts]);

  const categoryCreators = useMemo(() => {
    const creatorsByCategory = new Map<
      string,
      Map<string, { id: string; label: string; count: number }>
    >();

    for (const contact of contacts) {
      const category = contact.category?.trim() || contact.labels?.[0]?.trim();
      const creator = contact.createdBy;
      if (!category || !creator?.id) continue;

      let creators = creatorsByCategory.get(category);
      if (!creators) {
        creators = new Map();
        creatorsByCategory.set(category, creators);
      }

      const label = creator.fullName.trim() || creator.email || creator.id;
      const current = creators.get(creator.id);
      creators.set(creator.id, {
        id: creator.id,
        label,
        count: (current?.count ?? 0) + 1,
      });
    }

    return new Map(
      Array.from(creatorsByCategory, ([category, creators]) => {
        const sortedCreators = Array.from(creators.values()).sort(
          (a, b) => b.count - a.count || a.label.localeCompare(b.label),
        );
        const primaryCreator = sortedCreators[0];
        const otherCount = Math.max(0, sortedCreators.length - 1);

        return [
          category,
          {
            label: primaryCreator
              ? primaryCreator.label + (otherCount > 0 ? ' + ' + otherCount + ' others' : '')
              : '—',
            title: sortedCreators
              .map((creator) => creator.label + ' (' + creator.count + ')')
              .join(', '),
          },
        ];
      }),
    );
  }, [contacts]);

  const selectedSenderAccounts = useMemo(() => {
    const selectedIds = new Set(watchedSenderAccountIds);
    return senderAccounts.filter((sender) => selectedIds.has(sender.id));
  }, [senderAccounts, watchedSenderAccountIds]);

  const selectedTemplate = useMemo(
    () => templates.find((template) => template.id === watchedTemplateId),
    [templates, watchedTemplateId],
  );

  const handleNext = async () => {
    // Step 5 (Template): template mode needs a pick; custom mode needs text.
    if (currentStep === 4) {
      if (messageMode === 'template' && !form.getValues('templateId')) {
        toast.error('Pick a template first.');
        return;
      }
      if (messageMode === 'custom' && isCustomMessageEmpty(customMessage)) {
        toast.error('Write your custom message first.');
        return;
      }
    }
    const fields = STEP_FIELDS[currentStep];
    if (fields.length > 0) {
      const isValid = await form.trigger(fields as never, { shouldFocus: true });
      if (!isValid) {
        return;
      }
    }

    setCurrentStep((prev) => Math.min(CAMPAIGN_STEPS.length - 1, prev + 1));
  };

  const handleBack = () => {
    setCurrentStep((prev) => Math.max(0, prev - 1));
  };

  /** Creates (or reuses) the personal template for the written custom message. */
  const ensureCustomTemplate = useCallback(async (values: CampaignBuilderFormValues): Promise<string> => {
    const key = `${values.name.trim() || 'Custom Message'}|${customMessage}`;
    const cached = customTemplateRef.current;
    if (cached && cached.key === key) {
      return cached.id;
    }
    const created = await createTemplate({
      name: `${values.name.trim() || 'Custom Message'} — custom`,
      type: 'email',
      subject: values.name.trim() || 'Custom Message',
      body: customMessage,
      category: 'general',
      editorType: 'html',
      status: 'active',
    });
    customTemplateRef.current = { id: created.id, key };
    setTemplates((prev) => (prev.some((t) => t.id === created.id) ? prev : [created, ...prev]));
    return created.id;
  }, [customMessage]);

  const handleLaunch = form.handleSubmit(async (values) => {
    if (!canEditCampaigns) return;
    setIsLaunching(true);
    setIsReadyToSave(false);
    hasServerDraftRef.current = true;

    try {
      let resolvedContactIds = values.contactIds;

      // Template mode requires an explicit pick (zod no longer blocks it).
      if (messageMode === 'template' && !values.templateId) {
        toast.error('Pick a template first.');
        setIsLaunching(false);
        setIsReadyToSave(true);
        return;
      }

      // Custom-message mode: turn the written message into a personal template
      // and use it for this campaign.
      let effectiveTemplateId = values.templateId;
      if (messageMode === 'custom') {
        if (isCustomMessageEmpty(customMessage)) {
          toast.error('Write your custom message first.');
          setIsLaunching(false);
          setIsReadyToSave(true);
          return;
        }
        setIsCreatingCustomTemplate(true);
        try {
          effectiveTemplateId = await ensureCustomTemplate(values);
        } catch (error: unknown) {
          toast.error(getErrorMessage(error));
          setIsCreatingCustomTemplate(false);
          setIsLaunching(false);
          setIsReadyToSave(true);
          return;
        } finally {
          setIsCreatingCustomTemplate(false);
        }
      }

      // If targeting by category/city/country, resolve all matching contact IDs first
      if (values.targetMode === 'category' && values.categoryName) {
        const categoryContacts = await getAllContacts({ category: values.categoryName });
        resolvedContactIds = categoryContacts.map((contact) => contact.id);
        if (resolvedContactIds.length === 0) {
          toast.error(`No contacts found in category "${values.categoryName}".`);
          setIsLaunching(false);
          setIsReadyToSave(true);
          return;
        }
      } else if (values.targetMode === 'city' && values.cityName) {
        const cityContacts = await getAllContacts({ city: values.cityName });
        resolvedContactIds = cityContacts.map((contact) => contact.id);
        if (resolvedContactIds.length === 0) {
          toast.error(`No contacts found in city "${values.cityName}".`);
          setIsLaunching(false);
          setIsReadyToSave(true);
          return;
        }
      } else if (values.targetMode === 'country' && values.countryName) {
        const countryContacts = await getAllContacts({ country: values.countryName });
        resolvedContactIds = countryContacts.map((contact) => contact.id);
        if (resolvedContactIds.length === 0) {
          toast.error(`No contacts found in country "${values.countryName}".`);
          setIsLaunching(false);
          setIsReadyToSave(true);
          return;
        }
      }

      if (values.targetMode === 'creator' && values.createdById) {
        const creatorContacts = await getAllContacts();
        resolvedContactIds = creatorContacts
          .filter((contact) => contact.createdBy?.id === values.createdById)
          .map((contact) => contact.id);
        if (resolvedContactIds.length === 0) {
          const creator = creatorOptions.find((item) => item.id === values.createdById);
          toast.error('No contacts found created by ' + (creator?.label ?? 'that user') + '.');
          setIsLaunching(false);
          setIsReadyToSave(true);
          return;
        }
      }

      const campaignValues = { ...values };
      delete campaignValues.createdById;
      const payload = {
        ...campaignValues,
        templateId: effectiveTemplateId,
        contactIds: resolvedContactIds,
        // Normalize: backend only understands 'segment' | 'contacts'
        targetMode:
          values.targetMode === 'category' || values.targetMode === 'city' || values.targetMode === 'country' || values.targetMode === 'creator'
            ? 'contacts'
            : values.targetMode,
      } as CampaignBuilderValues;

      let campaign;
      if (activeCampaignId) {
        campaign = await updateCampaign(activeCampaignId, payload);
        await startCampaign(activeCampaignId);
        setActiveCampaignId(null);
      } else {
        campaign = await createCampaign(payload);
        await startCampaign(campaign.id);
      }

      setLastLaunchedCampaignId(campaign.id);
      localStorage.removeItem(draftKey);
      setPendingDraft(null);
      toast.success(`Campaign "${campaign.name}" launched.`);
      await loadRecentCampaigns();
      router.push(ROUTES.dashboard.segments);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
      setIsReadyToSave(true);
    } finally {
      setIsLaunching(false);
    }
  });

  const handleReuseCampaign = (campaign: Campaign) => {
    if (!canEditCampaigns) return;
    form.reset({
      ...buildRerunDefaults(campaign),
      categoryName: '',
      timezone: getBrowserTimezone(),
    });
    setActiveCampaignId(null);
    setCurrentStep(4);
    setLastLaunchedCampaignId(null);
    setView('builder');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast.success(`"${campaign.name}" loaded. Pick a different template and launch when ready.`);
  };

  /** Persists the in-progress campaign as a server-side draft so other
   *  admins / the Super Admin can see and resume it. */
  const handleSaveDraft = async () => {
    if (!canEditCampaigns) return;
    const values = form.getValues();
    if (!values.name.trim()) {
      toast.error('Enter a campaign name before saving the draft.');
      setCurrentStep(0);
      return;
    }
    setIsLaunching(true);
    hasServerDraftRef.current = true;

    try {
      let resolvedContactIds = values.contactIds ?? [];

      // Only resolve the audience when the user actually got to that step;
      // otherwise an empty contactIds array is fine for a draft.
      if (values.targetMode === 'category' && values.categoryName && values.contactIds.length > 0) {
        const categoryContacts = await getAllContacts({ category: values.categoryName });
        resolvedContactIds = categoryContacts.map((contact) => contact.id);
      } else if (values.targetMode === 'city' && values.cityName && values.contactIds.length > 0) {
        const cityContacts = await getAllContacts({ city: values.cityName });
        resolvedContactIds = cityContacts.map((contact) => contact.id);
      } else if (values.targetMode === 'country' && values.countryName && values.contactIds.length > 0) {
        const countryContacts = await getAllContacts({ country: values.countryName });
        resolvedContactIds = countryContacts.map((contact) => contact.id);
      } else if (values.targetMode === 'creator' && values.createdById && values.contactIds.length > 0) {
        const creatorContacts = await getAllContacts();
        resolvedContactIds = creatorContacts
          .filter((contact) => contact.createdBy?.id === values.createdById)
          .map((contact) => contact.id);
      }

      const campaignValues = { ...values };
      delete campaignValues.createdById;
      // Custom mode: drafts must still reference a valid template (the API
      // requires an id). Create the personal template from the written
      // message once instead of borrowing an unrelated saved template.
      let draftTemplateId = values.templateId || templates[0]?.id || '';
      if (messageMode === 'custom') {
        if (isCustomMessageEmpty(customMessage)) {
          toast.error('Write your custom message first.');
          setCurrentStep(4);
          setIsLaunching(false);
          return;
        }
        draftTemplateId = await ensureCustomTemplate(values);
      }
      const payload = {
        ...campaignValues,
        templateId: draftTemplateId,
        contactIds: resolvedContactIds,
        targetMode:
          values.targetMode === 'category' || values.targetMode === 'city' || values.targetMode === 'country' || values.targetMode === 'creator'
            ? 'contacts'
            : values.targetMode,
      } as CampaignBuilderValues;

      if (activeCampaignId) {
        await updateCampaign(activeCampaignId, payload);
        toast.success('Draft updated.');
      } else {
        // Server defaults new campaigns to 'draft' until startCampaign is called.
        const campaign = await createCampaign(payload);
        setActiveCampaignId(campaign.id);
        toast.success('Campaign saved as draft. It is now visible to workspace admins.');
      }

      localStorage.removeItem(draftKey);
      setPendingDraft(null);
      await loadRecentCampaigns();
      setView('list');
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsLaunching(false);
    }
  };

  /** Auto-save the in-progress campaign as a server-side draft when the user
   *  leaves the builder without pressing "Save as Draft" (back to list,
   *  another tab, or closing the page). Silently skips when the form is
   *  still empty or a save/launch is already running. */
  const autoSaveDraftOnLeave = useCallback(async () => {
    if (!canEditCampaigns) return;
    if (isLaunching) return;
    if (hasServerDraftRef.current) return;

    const values = form.getValues();
    if (!values.name?.trim()) return;
    if (isDraftEmpty(values as CampaignBuilderFormValues)) return;

    try {
      let resolvedContactIds = values.contactIds ?? [];

      if (values.targetMode === 'category' && values.categoryName && values.contactIds.length > 0) {
        const categoryContacts = await getAllContacts({ category: values.categoryName });
        resolvedContactIds = categoryContacts.map((contact) => contact.id);
      } else if (values.targetMode === 'city' && values.cityName && values.contactIds.length > 0) {
        const cityContacts = await getAllContacts({ city: values.cityName });
        resolvedContactIds = cityContacts.map((contact) => contact.id);
      } else if (values.targetMode === 'country' && values.countryName && values.contactIds.length > 0) {
        const countryContacts = await getAllContacts({ country: values.countryName });
        resolvedContactIds = countryContacts.map((contact) => contact.id);
      } else if (values.targetMode === 'creator' && values.createdById && values.contactIds.length > 0) {
        const creatorContacts = await getAllContacts();
        resolvedContactIds = creatorContacts
          .filter((contact) => contact.createdBy?.id === values.createdById)
          .map((contact) => contact.id);
      }

      const campaignValues = { ...values };
      delete campaignValues.createdById;
      let draftTemplateId = values.templateId || templates[0]?.id || '';
      if (messageMode === 'custom') {
        if (isCustomMessageEmpty(customMessage)) return;
        draftTemplateId = await ensureCustomTemplate(values);
      }
      const payload = {
        ...campaignValues,
        templateId: draftTemplateId,
        contactIds: resolvedContactIds,
        targetMode:
          values.targetMode === 'category' || values.targetMode === 'city' || values.targetMode === 'country' || values.targetMode === 'creator'
            ? 'contacts'
            : values.targetMode,
      } as CampaignBuilderValues;

      if (activeCampaignId) {
        await updateCampaign(activeCampaignId, payload);
      } else {
        const campaign = await createCampaign(payload);
        setActiveCampaignId(campaign.id);
      }

      hasServerDraftRef.current = true;
      localStorage.removeItem(draftKey);
      setPendingDraft(null);
      await loadRecentCampaigns();
      toast.info('Campaign auto-saved as draft.');
    } catch {
      // Keep the local draft so nothing is lost when the auto-save fails.
    }
  }, [
    canEditCampaigns,
    isLaunching,
    form,
    activeCampaignId,
    templates,
    draftKey,
    loadRecentCampaigns,
    messageMode,
    customMessage,
    ensureCustomTemplate,
  ]);

  /** Runs the auto-save once when the builder unmounts (tab switch, route
   *  change, or browser close). Uses a ref so the latest state is captured
   *  without re-registering the cleanup on every keystroke. */
  const autoSaveDraftOnLeaveRef = useRef(autoSaveDraftOnLeave);
  useEffect(() => {
    autoSaveDraftOnLeaveRef.current = autoSaveDraftOnLeave;
  }, [autoSaveDraftOnLeave]);

  useEffect(() => {
    if (view !== 'builder') {
      return;
    }

    return () => {
      void autoSaveDraftOnLeaveRef.current();
    };
  }, [view]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      void autoSaveDraftOnLeaveRef.current();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  const handleDeleteCampaign = async (campaign: Campaign) => {
    if (!canEditCampaigns) return;
    setDeletingCampaignId(campaign.id);

    try {
      await deleteCampaign(campaign.id);
      toast.success(`Campaign "${campaign.name}" deleted.`);
      await loadRecentCampaigns();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setDeletingCampaignId(null);
    }
  };

  const handleConfirmDeleteCampaign = async () => {
    if (!campaignToDelete) return;
    await handleDeleteCampaign(campaignToDelete);
    setCampaignToDelete(null);
  };

  const handleResumeCampaign = async (campaign: Campaign) => {
    if (!canEditCampaigns) return;
    setResumingCampaignId(campaign.id);

    try {
      const resumedCampaign = await resumeCampaign(campaign.id);
      if (resumedCampaign.status === 'paused' && resumedCampaign.limitResumeAt) {
        toast.success(
          `Campaign will resume automatically on ${formatCampaignTimestamp(resumedCampaign.limitResumeAt)}.`,
        );
      } else {
        toast.success(`Campaign "${campaign.name}" resumed.`);
      }
      await loadRecentCampaigns();
      if (detailsCampaign?.id === campaign.id) {
        setDetailsCampaign(resumedCampaign);
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setResumingCampaignId(null);
    }
  };

  const handlePauseCampaign = async (campaign: Campaign) => {
    if (!canEditCampaigns) return;
    setPausingCampaignId(campaign.id);

    try {
      await pauseCampaign(campaign.id);
      toast.success(`Campaign "${campaign.name}" paused. You can edit it now.`);
      await loadRecentCampaigns();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setPausingCampaignId(null);
    }
  };

  const handleOpenCampaignAudience = (campaign: Campaign) => {
    void loadCampaignAudience(campaign, 1);
  };

  const handleToggleSelectAllAudience = (checked: boolean) => {
    if (!checked) {
      setSelectedAudienceIds([]);
      return;
    }

    setSelectedAudienceIds(campaignAudience.map((contact) => contact.id));
  };

  const handleToggleSelectAudience = (contactId: string, checked: boolean) => {
    if (checked) {
      setSelectedAudienceIds((prev) => Array.from(new Set([...prev, contactId])));
      return;
    }

    setSelectedAudienceIds((prev) => prev.filter((id) => id !== contactId));
  };

  const handleBulkAddAudienceLabel = async () => {
    const newLabel = audienceLabelInput.trim();
    if (!newLabel || selectedAudienceIds.length === 0) {
      return;
    }

    setIsAudienceBulkLoading(true);

    try {
      const result = await bulkAddLabelToContacts(selectedAudienceIds, newLabel);
      toast.success(`Label "${newLabel}" added to ${result.modified} of ${result.requested} users.`);
      setAudienceLabelInput('');
      if (selectedCampaign) {
        await loadCampaignAudience(selectedCampaign, audiencePagination.page);
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsAudienceBulkLoading(false);
    }
  };

  const handleSaveAudienceContact = async (values: ContactFormValues) => {
    if (!editingAudienceContact) {
      return;
    }

    setIsAudienceSaving(true);

    try {
      await updateContact(editingAudienceContact.id, values);
      toast.success('User updated.');
      setEditingAudienceContact(null);
      if (selectedCampaign) {
        await loadCampaignAudience(selectedCampaign, audiencePagination.page);
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error));
      throw error;
    } finally {
      setIsAudienceSaving(false);
    }
  };

  const audienceSummaryLabel = useMemo(() => {
    if (!selectedCampaign) {
      return '';
    }

    return selectedCampaign.segmentId
      ? 'Segment-based audience'
      : `${selectedCampaign.contactIds.length} direct contacts`;
  }, [selectedCampaign]);

  const renderStepContent = () => {
    if (currentStep === 0) {
      return (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Campaign Name</Label>
            <Input
              id="name"
              className="border-zinc-800 bg-zinc-900 text-zinc-100"
              placeholder="April Product Launch"
              {...form.register('name')}
            />
            <FieldError message={form.formState.errors.name?.message} />
          </div>
          <p className="text-xs text-zinc-500">
            The campaign name is used as the email subject line.
          </p>
        </div>
      );
    }

    if (currentStep === 1) {
      return (
        <div className="space-y-4">
          <p className="text-sm text-zinc-400">Choose which channel this campaign should use.</p>
          <div className="grid gap-3 sm:grid-cols-1">
            <button
              type="button"
              className="rounded-lg border border-zinc-300 bg-zinc-100 p-4 text-left text-zinc-900"
              onClick={() => {
                form.setValue('channel', 'email', { shouldDirty: true });
                form.setValue('senderAccountIds', [], { shouldDirty: true });
                form.setValue('templateId', '', { shouldDirty: true });
              }}
            >
              <p className="font-medium">Email</p>
              <p className="mt-1 text-xs opacity-80">
                Use email sender accounts and email templates.
              </p>
            </button>
          </div>
        </div>
      );
    }

    if (currentStep === 2) {
      return (
        <div className="space-y-4">
          {/* Mode switcher */}
          <div className="inline-flex flex-wrap rounded-md border border-zinc-200 bg-white p-1">
            {(['contacts', 'category', 'city', 'country', 'creator'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
                  watchedTargetMode === mode
                    ? 'bg-[#fafafa] text-black border border-zinc-300 shadow-sm'
                    : 'bg-white text-black hover:bg-zinc-50'
                }`}
                onClick={() => {
                  form.setValue('targetMode', mode);
                  // Clear the irrelevant fields when switching mode
                  if (mode !== 'contacts') form.setValue('contactIds', []);
                  if (mode !== 'category') form.setValue('categoryName', '');
                  if (mode !== 'city') form.setValue('cityName', '');
                  if (mode !== 'country') form.setValue('countryName', '');
                  if (mode !== 'creator') form.setValue('createdById', '');
                }}
              >
                {mode === 'contacts'
                  ? 'Select Contacts'
                  : mode === 'category'
                    ? 'By Category'
                    : mode === 'city'
                      ? 'By City'
                      : mode === 'country'
                        ? 'By Country'
                        : 'By Creator'}
              </button>
            ))}
          </div>

          {isLoadingOptions ? (
            <p className="text-sm text-zinc-500">Loading audience options...</p>
          ) : watchedTargetMode === 'contacts' ? (
            /* Individual contacts mode */
            <div className="max-h-72 space-y-2 overflow-y-auto rounded-md border border-zinc-800 p-2">
              {contacts.length === 0 ? (
                <p className="px-2 py-3 text-sm text-zinc-500">No contacts found.</p>
              ) : (
                <>
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-2 hover:bg-zinc-800/80 transition-colors">
                    <div>
                      <p className="text-sm font-semibold text-zinc-100">Select All</p>
                      <p className="text-xs text-zinc-400">
                        {watchedContactIds.length === contacts.length ? 'Deselect all' : 'Select all'} {contacts.length} contacts
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer"
                      checked={contacts.length > 0 && watchedContactIds.length === contacts.length}
                      onChange={(event) => {
                        const allIds = event.target.checked ? contacts.map((c) => c.id) : [];
                        form.setValue('contactIds', allIds, { shouldDirty: true });
                      }}
                    />
                  </label>
                  {contacts.map((contact) => (
                    <label
                      key={contact.id}
                      className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2"
                    >
                      <div>
                        <p className="text-sm font-medium text-zinc-100">{getContactLabel(contact)}</p>
                        <p className="text-xs text-zinc-500">
                          {contact.email ?? contact.phone ?? '-'}
                          {contact.category ? (
                            <span className="ml-2 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                              {contact.category}
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={watchedContactIds.includes(contact.id)}
                        onChange={(event) =>
                          form.setValue(
                            'contactIds',
                            toggleId(watchedContactIds, contact.id, event.target.checked),
                            { shouldDirty: true },
                          )
                        }
                      />
                    </label>
                  ))}
                </>
              )}
              {watchedContactIds.length > 0 && (
                <p className="pt-1 text-right text-xs text-zinc-400">
                  {watchedContactIds.length} contact{watchedContactIds.length !== 1 ? 's' : ''} selected
                </p>
              )}
              <FieldError message={form.formState.errors.contactIds?.message as string | undefined} />
            </div>

          ) : watchedTargetMode === 'category' ? (
            /* By Category mode: pick a category, then pick recipients inside it */
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs font-medium text-zinc-500">1. Choose a category</p>
                <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-md border border-zinc-800 p-2">
                  {categories.length === 0 ? (
                    <p className="px-2 py-3 text-sm text-zinc-500">No categories found.</p>
                  ) : (
                    categories.map((item) => (
                      <button
                        key={item.category}
                        type="button"
                        className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left transition-colors ${
                          watchedCategoryName === item.category
                            ? 'border-emerald-500 bg-emerald-500/10'
                            : 'border-zinc-800 bg-zinc-900 hover:bg-zinc-800/80'
                        }`}
                        onClick={() => form.setValue('categoryName', item.category, { shouldDirty: true })}
                      >
                        <span className="text-sm font-medium text-zinc-100">{item.category}</span>
                        <span className="text-xs text-zinc-500">{item.count}</span>
                      </button>
                    ))
                  )}
                </div>
                <FieldError message={form.formState.errors.categoryName?.message} />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-zinc-500">
                  2. Choose recipients{watchedCategoryName ? ` in "${watchedCategoryName}"` : ''}
                </p>
                <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-md border border-zinc-800 p-2">
                  {!watchedCategoryName ? (
                    <p className="px-2 py-3 text-sm text-zinc-500">Select a category first.</p>
                  ) : categoryContacts.length === 0 ? (
                    <p className="px-2 py-3 text-sm text-zinc-500">No contacts in this category.</p>
                  ) : (
                    <>
                      <label className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-2">
                        <span className="text-sm font-semibold text-zinc-100">Select All</span>
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={
                            categoryContacts.length > 0 &&
                            watchedContactIds.length === categoryContacts.length
                          }
                          onChange={(event) => {
                            const allIds = event.target.checked
                              ? categoryContacts.map((c) => c.id)
                              : [];
                            form.setValue('contactIds', allIds, { shouldDirty: true });
                          }}
                        />
                      </label>
                      {categoryContacts.map((contact) => (
                        <label
                          key={contact.id}
                          className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2"
                        >
                          <div>
                            <p className="text-sm font-medium text-zinc-100">{getContactLabel(contact)}</p>
                            <p className="text-xs text-zinc-500">{contact.email ?? contact.phone ?? '-'}</p>
                          </div>
                          <input
                            type="checkbox"
                            className="h-4 w-4"
                            checked={watchedContactIds.includes(contact.id)}
                            onChange={(event) =>
                              form.setValue(
                                'contactIds',
                                toggleId(watchedContactIds, contact.id, event.target.checked),
                                { shouldDirty: true },
                              )
                            }
                          />
                        </label>
                      ))}
                    </>
                  )}
                </div>
                {watchedCategoryName && (
                  <p className="text-xs text-zinc-400">
                    {watchedContactIds.length} of {categoryContacts.length} selected
                  </p>
                )}
              </div>
            </div>
          ) : watchedTargetMode === 'city' ? (
            /* By City mode */
            <div className="space-y-2">
              <p className="text-xs text-zinc-400">
                All contacts in the selected city will be included when the campaign launches.
              </p>
              {cityOptions.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  No cities found. Import contacts with a City column to use this.
                </p>
              ) : (
                cityOptions.map((item) => (
                  <label
                    key={item.city}
                    className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium text-zinc-100">{item.city}</p>
                      <p className="text-xs text-zinc-500">{item.count} contact{item.count !== 1 ? 's' : ''}</p>
                    </div>
                    <input
                      type="radio"
                      className="h-4 w-4"
                      checked={watchedCityName === item.city}
                      onChange={() => form.setValue('cityName', item.city, { shouldDirty: true })}
                    />
                  </label>
                ))
              )}
              <FieldError message={form.formState.errors.cityName?.message} />
            </div>
          ) : watchedTargetMode === 'creator' ? (
            /* By Creator mode */
            <div className="space-y-2">
              <p className="text-xs text-zinc-400">
                All contacts created by the selected team member will be included when the campaign launches.
              </p>
              {creatorOptions.length === 0 ? (
                <p className="text-sm text-zinc-500">No contacts have creator details available.</p>
              ) : (
                creatorOptions.map((item) => (
                  <label
                    key={item.id}
                    className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium text-zinc-100">{item.label}</p>
                      <p className="text-xs text-zinc-500">
                        {item.email && item.fullName ? item.email + ' · ' : ''}
                        {item.count} contact{item.count !== 1 ? 's' : ''}
                      </p>
                    </div>
                    <input
                      type="radio"
                      className="h-4 w-4"
                      checked={watchedCreatedById === item.id}
                      onChange={() => form.setValue('createdById', item.id, { shouldDirty: true })}
                    />
                  </label>
                ))
              )}
              <FieldError message={form.formState.errors.createdById?.message} />
            </div>
          ) : (
            /* By Country mode */
            <div className="space-y-2">
              <p className="text-xs text-zinc-400">
                All contacts in the selected country will be included when the campaign launches.
              </p>
              {countryOptions.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  No countries found. Import contacts with a Country column to use this.
                </p>
              ) : (
                countryOptions.map((item) => (
                  <label
                    key={item.country}
                    className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium text-zinc-100">{item.country}</p>
                      <p className="text-xs text-zinc-500">{item.count} contact{item.count !== 1 ? 's' : ''}</p>
                    </div>
                    <input
                      type="radio"
                      className="h-4 w-4"
                      checked={watchedCountryName === item.country}
                      onChange={() => form.setValue('countryName', item.country, { shouldDirty: true })}
                    />
                  </label>
                ))
              )}
              <FieldError message={form.formState.errors.countryName?.message} />
            </div>
          )}
        </div>
      );
    }

    if (currentStep === 3) {
      return (
        <div className="space-y-4">
          <p className="text-sm text-zinc-400">Select one or more sender accounts.</p>
          {isLoadingOptions ? (
            <p className="text-sm text-zinc-500">Loading sender accounts...</p>
          ) : senderAccounts.length === 0 ? (
            <p className="text-sm text-zinc-500">No sender accounts found for this channel.</p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto rounded-md border border-zinc-800 p-2">
              {senderAccounts.map((sender) => (
                <label
                  key={sender.id}
                  className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-medium text-zinc-100">{sender.name}</p>
                    <p className="text-xs text-zinc-500">
                      {sender.type === 'email' ? sender.email : sender.phoneNumber}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={watchedSenderAccountIds.includes(sender.id)}
                    onChange={(event) =>
                      form.setValue(
                        'senderAccountIds',
                        toggleId(watchedSenderAccountIds, sender.id, event.target.checked),
                        { shouldDirty: true },
                      )
                    }
                  />
                </label>
              ))}
            </div>
          )}
          <FieldError message={form.formState.errors.senderAccountIds?.message as string | undefined} />
        </div>
      );
    }

    if (currentStep === 4) {
      return (
        <div className="space-y-4">
          {/* Message mode toggle */}
          <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-900 p-1">
            {(['template', 'custom'] as const).map((mode) => (
              <Button
                key={mode}
                type="button"
                size="sm"
                variant={messageMode === mode ? 'default' : 'ghost'}
                className={messageMode === mode ? '' : 'text-zinc-400 hover:text-zinc-100'}
                onClick={() => {
                  setMessageMode(mode);
                  // Never let a previously picked template leak into custom mode.
                  if (mode === 'custom') {
                    form.setValue('templateId', '', { shouldDirty: true });
                  }
                }}
              >
                {mode === 'template' ? 'Use a Template' : 'Write Custom Message'}
              </Button>
            ))}
          </div>

          {messageMode === 'template' ? (
            <>
              <p className="text-sm text-zinc-400">Pick the template used for message rendering.</p>
              {isLoadingOptions ? (
                <p className="text-sm text-zinc-500">Loading templates...</p>
              ) : templates.length === 0 ? (
                <p className="text-sm text-zinc-500">No templates found for this channel.</p>
              ) : (
                <div className="max-h-[32rem] overflow-y-auto rounded-md border border-zinc-800 p-2">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {templates.map((template) => (
                    <button
                      key={template.id}
                      type="button"
                      className={`overflow-hidden rounded-xl border p-3 text-left transition ${
                        watchedTemplateId === template.id
                          ? 'border-emerald-400 bg-zinc-800 ring-1 ring-emerald-400/40'
                          : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
                      }`}
                      onClick={() =>
                        form.setValue('templateId', template.id, {
                          shouldDirty: true,
                          shouldTouch: true,
                          shouldValidate: true,
                        })
                      }
                    >
                      <div className="mb-2 flex items-start justify-between gap-2">
                        <div className="flex flex-col gap-1 min-w-0">
                          <p className="line-clamp-1 text-xs font-medium text-zinc-200">{template.name}</p>
                          <div className="flex flex-wrap gap-1">
                            {template.isCopy ? (
                              <Badge variant="warning" className="text-[10px] px-1.5 py-0 font-semibold uppercase tracking-wider">
                                Copy {template.copyNumber ?? 1}
                              </Badge>
                            ) : (
                              <Badge variant="success" className="text-[10px] px-1.5 py-0 font-semibold uppercase tracking-wider">
                                Original
                              </Badge>
                            )}
                          </div>
                        </div>
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            watchedTemplateId === template.id
                              ? 'border-emerald-400 bg-emerald-400/20'
                              : 'border-zinc-500 bg-transparent'
                          }`}
                          aria-hidden="true"
                        >
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${
                              watchedTemplateId === template.id ? 'bg-emerald-400' : 'bg-transparent'
                            }`}
                          />
                        </span>
                      </div>
                      <div className="h-56 overflow-hidden rounded-md border border-zinc-800 bg-white">
                        <div className="h-[200%] w-[200%] origin-top-left scale-50">
                          <iframe
                            title={`${template.name} preview`}
                            className="h-full w-full pointer-events-none"
                            sandbox=""
                            srcDoc={toPreviewDocument(template.body)}
                          />
                        </div>
                      </div>
                      <input
                        type="radio"
                        name="campaign-template"
                        className="sr-only"
                        checked={watchedTemplateId === template.id}
                        readOnly
                        aria-label={`Select template ${template.name}`}
                      />
                    </button>
                  ))}
                  </div>
                </div>
              )}
              <FieldError message={form.formState.errors.templateId?.message} />
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-zinc-400">
                Write your message below. It is saved as a personal template
                {" '"}{form.getValues('name') || 'Custom Message'}{" '"} and used for this campaign.
              </p>
              <EmailTemplateBuilder value={customMessage} onChange={setCustomMessage} />
            </div>
          )}
        </div>
      );
    }

    if (currentStep === 5) {
      return (
        <div className="space-y-4">
          <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-900 p-1">
            {(['now', 'scheduled'] as const).map((mode) => (
              <Button
                key={mode}
                type="button"
                size="sm"
                variant={watchedScheduleMode === mode ? 'default' : 'ghost'}
                className={watchedScheduleMode === mode ? '' : 'text-zinc-400 hover:text-zinc-100'}
                onClick={() => form.setValue('scheduleMode', mode)}
              >
                {mode === 'now' ? 'Launch Immediately' : 'Schedule'}
              </Button>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="timezone">Detected Timezone</Label>
              <Input
                id="timezone"
                className="border-zinc-800 bg-zinc-900 text-zinc-100"
                value={watchedTimezone}
                readOnly
                aria-readonly="true"
              />
              <p className="text-xs text-zinc-500">Automatically detected from your device.</p>
            </div>

            {watchedScheduleMode === 'scheduled' && (
              <div className="space-y-2">
                <Label htmlFor="startAt">Start At</Label>
                <Input
                  id="startAt"
                  type="datetime-local"
                  className="border-zinc-800 bg-zinc-900 text-zinc-100"
                  {...form.register('startAt')}
                />
                <FieldError message={form.formState.errors.startAt?.message} />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="sendingWindowStart">Sending Window Start</Label>
              <Input
                id="sendingWindowStart"
                type="time"
                className="border-zinc-800 bg-zinc-900 text-zinc-100"
                {...form.register('sendingWindowStart')}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="sendingWindowEnd">Sending Window End</Label>
              <Input
                id="sendingWindowEnd"
                type="time"
                className="border-zinc-800 bg-zinc-900 text-zinc-100"
                {...form.register('sendingWindowEnd')}
              />
            </div>

            {watchedChannel === 'email' && (
              <div className="md:col-span-2">
                <CampaignSendingProfilePicker
                  value={watchedSendingProfile}
                  dailyCap={formValues.dailyCap}
                  onChange={(profile) => form.setValue('sendingProfile', profile, { shouldDirty: true })}
                />
              </div>
            )}

            {!preset && (
              <div className="space-y-2">
                <Label htmlFor="dailyCap">Daily Cap</Label>
                <Input
                  id="dailyCap"
                  type="number"
                  className="border-zinc-800 bg-zinc-900 text-zinc-100"
                  placeholder="1000"
                  {...form.register('dailyCap')}
                  disabled={form.watch('rampEnabled')}
                />
              </div>
            )}

            {/* Daily ramp — auto-increasing daily volume */}
            <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 sm:col-span-2">
              {!preset && (
                <>
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-700 accent-sky-500"
                  {...form.register('rampEnabled')}
                />
                <span>
                  <span className="block text-sm font-medium text-zinc-100">
                    Auto-increase daily volume (ramp)
                  </span>
                  <span className="block text-xs text-zinc-400">
                    Warm up gradually — start small and send a little more each day until every lead is
                    reached. Recommended for cold outreach.
                  </span>
                </span>
              </label>

              {form.watch('rampEnabled') && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="rampStartCap">Start / day</Label>
                    <Input
                      id="rampStartCap"
                      type="number"
                      min={1}
                      placeholder="30"
                      className="border-zinc-800 bg-zinc-900 text-zinc-100"
                      {...form.register('rampStartCap')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="rampStepPerDay">Increase / day</Label>
                    <Input
                      id="rampStepPerDay"
                      type="number"
                      min={0}
                      placeholder="10"
                      className="border-zinc-800 bg-zinc-900 text-zinc-100"
                      {...form.register('rampStepPerDay')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="rampMaxCap">Max / day</Label>
                    <Input
                      id="rampMaxCap"
                      type="number"
                      min={1}
                      placeholder="100"
                      className="border-zinc-800 bg-zinc-900 text-zinc-100"
                      {...form.register('rampMaxCap')}
                    />
                  </div>
                  <p className="text-xs text-zinc-400 sm:col-span-3">
                    Day 1 sends {form.watch('rampStartCap') || 30}, then +
                    {form.watch('rampStepPerDay') ?? 10} each day (Day 2:{' '}
                    {(Number(form.watch('rampStartCap')) || 30) +
                      (Number(form.watch('rampStepPerDay')) || 10)}
                    , Day 3:{' '}
                    {(Number(form.watch('rampStartCap')) || 30) +
                      2 * (Number(form.watch('rampStepPerDay')) || 10)}
                    …) up to {form.watch('rampMaxCap') || 100}/day. When ramp is on it overrides Daily
                    Cap.
                  </p>
                </div>
              )}
                </>
              )}

              <label className={`flex cursor-pointer items-start gap-2.5 ${preset ? '' : 'border-t border-zinc-800 pt-3'}`}>
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-700 accent-sky-500"
                  {...form.register('mirrorToSentFolder')}
                />
                <span>
                  <span className="block text-sm font-medium text-zinc-100">
                    Show these sends in Mail → Sent
                  </span>
                  <span className="block text-xs text-zinc-400">
                    Each delivered email also appears in your Mail → Sent folder so you can see what went
                    out.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>
      );
    }

    const values = form.getValues();

    return (
      <div className="space-y-4">
        {lastLaunchedCampaignId && (
          <div className="rounded-md border border-emerald-700/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
            Last launch successful. Campaign ID: {lastLaunchedCampaignId}
          </div>
        )}

        <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
          <CardHeader>
            <CardTitle className="text-base">Campaign Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              <span className="text-zinc-500">Name:</span> {values.name}
            </p>
            <p>
              <span className="text-zinc-500">Channel:</span>{' '}
              <Badge variant={values.channel === 'email' ? 'neutral' : 'warning'}>
                {values.channel}
              </Badge>
            </p>
            <p>
              <span className="text-zinc-500">Audience:</span>{' '}
              {values.targetMode === 'segment'
                ? selectedSegment?.name ?? 'No segment selected'
                : values.targetMode === 'category'
                ? `Category: ${values.categoryName || 'None selected'}`
                : values.targetMode === 'city'
                ? `City: ${values.cityName || 'None selected'}`
                : values.targetMode === 'country'
                ? `Country: ${values.countryName || 'None selected'}`
                : values.targetMode === 'creator'
                ? 'Created by: ' + (creatorOptions.find((item) => item.id === values.createdById)?.label || 'None selected')
                : `${selectedContacts.length} contacts selected`}
            </p>
            <p>
              <span className="text-zinc-500">Sender Accounts:</span>{' '}
              {selectedSenderAccounts.length}
            </p>
            <p>
              <span className="text-zinc-500">Template:</span>{' '}
              {messageMode === 'custom' ? 'Custom message' : (selectedTemplate?.name ?? 'No template selected')}
            </p>
            <p>
              <span className="text-zinc-500">Schedule:</span>{' '}
              {values.scheduleMode === 'scheduled'
                ? `Scheduled at ${values.startAt || '-'} (${values.timezone})`
                : `Launch immediately (${values.timezone})`}
            </p>
            <p>
              <span className="text-zinc-500">Daily volume:</span>{' '}
              {preset
                ? `${preset.label} per sender. ${preset.volume}`
                : values.rampEnabled
                ? `Ramp ${values.rampStartCap ?? 30} → +${values.rampStepPerDay ?? 10}/day, up to ${values.rampMaxCap ?? 100}/day`
                : values.dailyCap
                  ? `${values.dailyCap}/day`
                  : 'Account default'}
            </p>
            {preset && (
              <p>
                <span className="text-zinc-500">Pacing</span> {preset.pacing}
              </p>
            )}
            {values.mirrorToSentFolder && (
              <p>
                <span className="text-zinc-500">Sent copy:</span> Mirrored into Mail → Sent
              </p>
            )}
          </CardContent>
        </Card>

        {values.channel === 'email' && (
          <CampaignTestEmailCard
            campaignName={values.name}
            senderAccountId={selectedSenderAccounts[0]?.id}
            senderLabel={
              selectedSenderAccounts[0]
                ? `${selectedSenderAccounts[0].name}${
                    'email' in selectedSenderAccounts[0] ? ` <${selectedSenderAccounts[0].email}>` : ''
                  }`
                : undefined
            }
            templateId={messageMode === 'custom' ? undefined : selectedTemplate?.id}
            customHtml={messageMode === 'custom' ? customMessage : undefined}
            customSubject={values.name}
            sampleContact={sampleTestContact}
          />
        )}
      </div>
    );
  };

  return (
    <section className="space-y-5">
      {view === 'list' ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-zinc-100">Campaigns</h2>
              <p className="text-sm text-zinc-400">
                Every draft, scheduled, and sent campaign in one place.
              </p>
            </div>
            {canEditCampaigns ? (
              <Button type="button" onClick={handleStartNewCampaign}>
                <Plus className="mr-1.5 h-4 w-4" />
                Start New Campaign
              </Button>
            ) : null}
          </div>

          <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">All Campaigns</CardTitle>
                <p className="mt-1 text-sm text-zinc-400">
                  View campaign status and delivery details.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                onClick={() => void loadRecentCampaigns()}
                disabled={isLoadingRecentCampaigns}
              >
                {isLoadingRecentCampaigns ? 'Refreshing...' : 'Refresh'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingDraft && canEditCampaigns && (
                <div className="flex flex-col gap-3 rounded-lg border border-dashed border-amber-500/50 bg-amber-500/5 p-4 text-zinc-100 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">
                        {pendingDraft.values.name || 'Untitled Campaign'}
                      </p>
                      <Badge variant="warning">unsaved draft</Badge>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
                      <span>
                        Step {pendingDraft.currentStep + 1} of {CAMPAIGN_STEPS.length}:{' '}
                        {CAMPAIGN_STEPS[pendingDraft.currentStep]?.label}
                      </span>
                      <span>Last edited {formatCampaignTimestamp(pendingDraft.updatedAt)}</span>
                      <span>Starting a new campaign replaces this unsaved draft.</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" onClick={handleResumeDraft}>
                      Continue Editing
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                      onClick={handleDiscardDraft}
                    >
                      Discard
                    </Button>
                  </div>
                </div>
              )}

              {isLoadingRecentCampaigns ? (
                <p className="text-sm text-zinc-500">Loading campaigns...</p>
              ) : recentCampaigns.length === 0 ? (
                pendingDraft ? null : (
                <p className="text-sm text-zinc-500">
                  No campaigns yet. Click &quot;Start New Campaign&quot; to create one.
                </p>
                )
              ) : (
                recentCampaigns.map((campaign) => (
                  <div
                    key={campaign.id}
                    role="button"
                    tabIndex={0}
                    aria-label={'View details for ' + campaign.name}
                    onClick={() => setDetailsCampaign(campaign)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setDetailsCampaign(campaign);
                      }
                    }}
                    className="flex cursor-pointer flex-col gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 text-zinc-100 transition-colors hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex-row lg:items-center lg:justify-between"
                  >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="min-w-0 max-w-full truncate text-sm font-medium sm:max-w-[28rem] lg:max-w-[34rem] xl:max-w-[42rem]" title={campaign.name}>{campaign.name}</p>
                          <Badge variant={campaign.channel === 'email' ? 'neutral' : 'warning'}>
                            {campaign.channel}
                          </Badge>
                          <Badge variant={getStatusBadgeVariant(campaign.status)}>
                            {campaign.status ?? 'draft'}
                          </Badge>
                          <CampaignSendingProfileBadge campaign={campaign} />
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
                          <span>
                            Audience:{' '}
                            {campaign.segmentId
                              ? 'Segment-based'
                              : `${campaign.contactIds.length} direct contacts`}
                          </span>
                          <span>Senders: {campaign.senderAccountIds.length}</span>
                          <span>Recipients: {campaign.stats?.totalRecipients ?? 0}</span>
                          <span>{formatCampaignTimestamp(campaign.updatedAt ?? campaign.createdAt)}</span>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-nowrap">
                        {campaign.copyNumber === 0 || !campaign.copyNumber ? (
                          <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800 font-medium">
                            Original
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="border-violet-200 bg-violet-50 text-violet-800 font-medium">
                            Copy {campaign.copyNumber}
                          </Badge>
                        )}
                        {canEditCampaigns && campaign.status === 'paused' && (() => {
                          const isLimitPaused =
                            Boolean(campaign.limitFailedAt) ||
                            campaign.stopReason === 'daily sending limit reached' ||
                            campaign.stopReason === 'hourly sending limit reached' ||
                            campaign.stopReason === 'system limit reached' ||
                            campaign.stopReason === 'circuit breaker triggered';
                          const autoResumePending =
                            isLimitPaused &&
                            Boolean(campaign.limitResumeAt) &&
                            new Date(campaign.limitResumeAt as string).getTime() > Date.now();

                          if (autoResumePending) return null;

                          return (
                            <Button
                              type="button"
                              variant="outline"
                              className="border-emerald-700/60 text-emerald-300 hover:bg-emerald-500/10"
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleResumeCampaign(campaign);
                              }}
                              disabled={resumingCampaignId === campaign.id}
                            >
                              {resumingCampaignId === campaign.id ? 'Scheduling...' : 'Resume'}
                            </Button>
                          );
                        })()}
                        {canEditCampaigns &&
                        (campaign.status === 'running' || campaign.status === 'scheduled') ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="border-amber-700/60 text-amber-300 hover:bg-amber-500/10"
                            onClick={(event) => {
                              event.stopPropagation();
                              void handlePauseCampaign(campaign);
                            }}
                            disabled={pausingCampaignId === campaign.id}
                            title="Pause this campaign to enable editing"
                          >
                            <Pause aria-hidden="true" className="mr-1.5 size-3.5" />
                            {pausingCampaignId === campaign.id ? 'Pausing...' : 'Pause'}
                          </Button>
                        ) : null}
                        {canEditCampaigns && campaign.status === 'draft' ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleEditCampaign(campaign);
                            }}
                          >
                            Continue Editing
                          </Button>
                        ) : canEditCampaigns && campaign.status === 'paused' && campaign.stopReason === 'manually stopped' ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleEditCampaign(campaign);
                            }}
                            title="Edit this campaign while it is paused"
                          >
                            <Pencil className="mr-1.5 h-3.5 w-3.5" />
                            Edit
                          </Button>
                        ) : canEditCampaigns && (campaign.status === 'running' || campaign.status === 'scheduled' || campaign.status === 'paused') ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="cursor-not-allowed border-zinc-700 text-zinc-500 opacity-50"
                            disabled
                            title={
                              campaign.status === 'paused'
                                ? 'This campaign will resume automatically. Pause it manually before editing.'
                                : 'Pause this campaign before editing.'
                            }
                          >
                            <Pencil className="mr-1.5 h-3.5 w-3.5" />
                            Edit
                          </Button>
                        ) : canEditCampaigns ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleReuseCampaign(campaign);
                            }}
                          >
                            Reuse
                          </Button>
                        ) : null}
                        {canEditCampaigns ? <Button
                          type="button"
                          variant="destructive"
                          size="icon"
                          className="border-red-600 text-white hover:bg-red-600/90"
                          aria-label={
                            deletingCampaignId === campaign.id
                              ? `Deleting ${campaign.name}`
                              : `Delete ${campaign.name}`
                          }
                          title={
                            deletingCampaignId === campaign.id
                              ? `Deleting ${campaign.name}`
                              : `Delete ${campaign.name}`
                          }
                          onClick={(event) => {
                            event.stopPropagation();
                            setCampaignToDelete(campaign);
                          }}
                          disabled={deletingCampaignId === campaign.id}
                        >
                          {deletingCampaignId === campaign.id ? (
                            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                          ) : (
                            <Trash2 aria-hidden="true" className="size-4" />
                          )}
                        </Button> : null}
                      </div>
                    </div>
                  ))
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-zinc-100">Campaign Builder</h2>
              <p className="text-sm text-zinc-400">
                Configure and launch campaigns through a guided SaaS workflow.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
              onClick={showCampaignList}
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to Campaigns
            </Button>
          </div>

          {optionErrors.length > 0 && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-foreground"
            >
              <p className="font-medium">Some campaign builder options could not be loaded.</p>
              <ul className="list-inside list-disc text-muted-foreground">
                {optionErrors.map((error) => <li key={error}>{error}</li>)}
              </ul>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLoadingOptions}
                onClick={() => void loadOptions(watchedChannel)}
              >
                {isLoadingOptions ? 'Retrying...' : 'Retry loading options'}
              </Button>
            </div>
          )}

          <CampaignStepper
            steps={CAMPAIGN_STEPS}
            currentStep={currentStep}
            onStepClick={(stepIndex) => {
              if (stepIndex <= currentStep) {
                setCurrentStep(stepIndex);
              }
            }}
          />

          <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
            <CardHeader>
              <CardTitle className="text-base">{CAMPAIGN_STEPS[currentStep].label}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {renderStepContent()}

              <div className="flex flex-col gap-2 border-t border-zinc-800 pt-4 sm:flex-row sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                  onClick={handleBack}
                  disabled={currentStep === 0 || isLaunching}
                >
                  Back
                </Button>

                {currentStep < CAMPAIGN_STEPS.length - 1 ? (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                      onClick={() => void handleSaveDraft()}
                      disabled={isLaunching}
                    >
                      {isLaunching ? 'Saving...' : 'Save as Draft'}
                    </Button>
                    <Button type="button" onClick={() => void handleNext()} disabled={isLaunching}>
                      Next Step
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                      onClick={() => void handleSaveDraft()}
                      disabled={isLaunching}
                    >
                      {isLaunching ? 'Saving...' : 'Save as Draft'}
                    </Button>
                    <Button type="button" onClick={() => void handleLaunch()} disabled={isLaunching}>
                      {isLaunching ? 'Launching...' : 'Launch Campaign'}
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {detailsCampaign && (
        <CampaignHistoryDetailsPanel
          key={detailsCampaign.id}
          open
          onOpenChange={(open) => {
            if (!open) setDetailsCampaign(null);
          }}
          campaign={detailsCampaign}
        />
      )}

      <Dialog
        open={Boolean(campaignToDelete)}
        onOpenChange={(open) => {
          if (!open && deletingCampaignId !== campaignToDelete?.id) {
            setCampaignToDelete(null);
          }
        }}
      >
        <DialogContent
          className="max-w-md"
          aria-labelledby="campaign-delete-title"
          showClose={deletingCampaignId !== campaignToDelete?.id}
        >
          <DialogHeader>
            <DialogTitle id="campaign-delete-title">Delete campaign?</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete {campaignToDelete?.name}? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCampaignToDelete(null)}
              disabled={deletingCampaignId === campaignToDelete?.id}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={() => void handleConfirmDeleteCampaign()}
              disabled={deletingCampaignId === campaignToDelete?.id}
            >
              {deletingCampaignId === campaignToDelete?.id ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : null}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canEditContacts ? <ContactFormDialog
        open={Boolean(editingAudienceContact)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingAudienceContact(null);
          }
        }}
        contact={editingAudienceContact}
        onSubmit={handleSaveAudienceContact}
        isSubmitting={isAudienceSaving}
      /> : null}

    </section>
  );
}
