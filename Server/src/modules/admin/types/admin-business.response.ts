import { UserAccountStatus } from '../../users/schemas/user.schema';
import { WorkspaceRole } from '../../workspaces/constants/workspace-role.enum';
import { WorkspaceDataAccess } from '../../workspaces/constants/workspace-data-access';

export interface AdminBusinessSummaryResponse {
  id: string;
  name: string;
  ownerName: string | null;
  ownerEmail: string | null;
  memberCount: number;
  createdAt?: Date;
}

export interface AdminBusinessUserResponse {
  id: string;
  fullName: string;
  email: string;
  role: WorkspaceRole;
  isSuperAdmin: boolean;
  permissions: string[];
  dataAccess: WorkspaceDataAccess;
  status: UserAccountStatus;
  createdAt?: Date;
}

export interface AdminBusinessSettingsResponse {
  profile: {
    fullName: string;
    email: string;
    timezone: string;
  };
  smtp: {
    defaultFromName: string;
    defaultFromEmail: string;
    replyToEmail: string;
    providerType: string;
    trackReplies: boolean;
  };
  whatsapp: {
    businessAccountId: string;
    phoneNumberId: string;
    defaultLanguage: string;
    webhookConfigured: boolean;
  };
  sendingLimits: {
    dailyLimit: number;
    hourlyLimit: number;
    minDelaySeconds: number;
    maxDelaySeconds: number;
    respectSenderLimits: boolean;
    email?: {
      dailyLimit?: number;
      hourlyLimit?: number;
      minDelaySeconds?: number;
      maxDelaySeconds?: number;
    } | null;
    sms?: {
      dailyLimit?: number;
      hourlyLimit?: number;
      minDelaySeconds?: number;
      maxDelaySeconds?: number;
    } | null;
    whatsapp?: {
      dailyLimit?: number;
      hourlyLimit?: number;
      minDelaySeconds?: number;
      maxDelaySeconds?: number;
    } | null;
  };
  tracking: {
    trackOpens: boolean;
    trackClicks: boolean;
    appendUtm: boolean;
    utmSource: string;
    utmMedium: string;
  };
}

export interface AdminBusinessDetailsResponse extends AdminBusinessSummaryResponse {
  users: AdminBusinessUserResponse[];
  settings: AdminBusinessSettingsResponse;
}
