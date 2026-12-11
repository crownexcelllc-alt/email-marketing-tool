export type ActivityLogSource = 'http' | 'system';
export type ActivityLogLevel = 'info' | 'warning' | 'error';

export interface ActivityLog {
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

export interface ActivityLogQuery {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  outcome?: 'success' | 'failure';
  source?: ActivityLogSource;
  from?: string;
  to?: string;
}

export interface ActivityLogListResponse {
  items: ActivityLog[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  summary: { last24h: number; failures24h: number; activeUsers24h: number };
  categories: string[];
}
