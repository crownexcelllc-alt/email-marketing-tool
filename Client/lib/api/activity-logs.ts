import { apiRequest } from '@/lib/api/fetcher';
import type { ActivityLogListResponse, ActivityLogQuery } from '@/lib/types/activity-log';

export async function listActivityLogs(query: ActivityLogQuery): Promise<ActivityLogListResponse> {
  const params = Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== ''),
  );
  return apiRequest<ActivityLogListResponse>({ method: 'GET', url: '/admin/logs', params });
}
