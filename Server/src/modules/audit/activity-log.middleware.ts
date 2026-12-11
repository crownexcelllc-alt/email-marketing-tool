import { NextFunction, Request, Response } from 'express';
import { AuthUser } from '../../common/types/auth-user.type';
import { describeRequest, normalizeRoute } from './activity-labels';
import { AuditService } from './audit.service';

/** High-volume or machine-to-machine routes that would drown out real activity. */
const IGNORED_ROUTE_PREFIXES = [
  '/health',
  '/tracking',
  '/webhooks',
  '/uploads',
  '/template-library',
  '/admin/logs',
];

/** Auth routes where the actor isn't logged in yet, so their email comes from the body. */
const AUTH_EMAIL_ROUTES = new Set([
  '/auth/login',
  '/auth/verify-login-otp',
  '/auth/signup',
  '/auth/verify-otp',
  '/auth/resend-otp',
  '/auth/forgot-password',
]);

function clientIp(request: Request): string | undefined {
  const forwarded = request.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first || request.headers['x-real-ip']?.toString() || request.socket.remoteAddress;
}

function shouldLog(method: string, route: string, statusCode: number): boolean {
  if (method === 'OPTIONS' || method === 'HEAD') return false;
  if (IGNORED_ROUTE_PREFIXES.some((prefix) => route === prefix || route.startsWith(`${prefix}/`))) {
    return false;
  }
  // Reads are constant (dashboards poll), so only log them when the server broke.
  if (method === 'GET') return statusCode >= 500;
  return true;
}

/**
 * Express middleware that writes one activity log per meaningful API request:
 * who did it, what it was, whether it worked and how long it took. Runs on
 * response "finish", so by then the auth guard has set request.user and the
 * exception filter has produced the error body.
 */
export function createActivityLogMiddleware(auditService: AuditService, apiPrefix: string) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const startedAt = Date.now();
    let errorBody: { code?: string; message?: string } | undefined;

    const originalJson = response.json.bind(response);
    response.json = (body: unknown) => {
      if (response.statusCode >= 400 && body && typeof body === 'object') {
        const error = (body as { error?: { code?: string; message?: string } }).error;
        if (error) errorBody = error;
      }
      return originalJson(body);
    };

    response.on('finish', () => {
      try {
        const method = request.method.toUpperCase();
        const route = normalizeRoute(request.originalUrl ?? request.url, apiPrefix);
        const statusCode = response.statusCode;
        if (!shouldLog(method, route, statusCode)) return;

        const success = statusCode < 400;
        const { category, action } = describeRequest(method, route, success);
        const user = (request as Request & { user?: AuthUser }).user;
        const bodyEmail =
          AUTH_EMAIL_ROUTES.has(route) && typeof request.body?.email === 'string'
            ? String(request.body.email).trim().toLowerCase()
            : undefined;

        auditService.record({
          category,
          action,
          success,
          userId: user?.sub,
          userEmail: user?.email ?? bodyEmail,
          workspaceId: user?.workspaceId,
          method,
          path: route,
          statusCode,
          durationMs: Date.now() - startedAt,
          ip: clientIp(request),
          userAgent: request.headers['user-agent'],
          errorCode: success ? undefined : errorBody?.code,
          errorMessage: success ? undefined : errorBody?.message,
          details:
            request.params && Object.keys(request.params).length
              ? { params: request.params }
              : undefined,
        });
      } catch {
        // Logging must never affect the request.
      }
    });

    next();
  };
}
