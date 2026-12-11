/**
 * Turns an API request (method + route) into a category and a readable
 * action for the activity log, e.g. POST /campaigns/:id/start →
 * { category: 'campaigns', action: 'Campaign launched' }.
 */

const OBJECT_ID_SEGMENT = /\/[a-f0-9]{24}(?=\/|$)/gi;

/** Exact labels for the requests people care most about. Keys are "METHOD /route". */
const SPECIFIC_LABELS: Record<string, string> = {
  'POST /auth/login': 'Login: password checked, code emailed',
  'POST /auth/verify-login-otp': 'Login: code verified, signed in',
  'POST /auth/signup': 'Sign-up: code emailed',
  'POST /auth/verify-otp': 'Sign-up: code verified, account created',
  'POST /auth/resend-otp': 'Verification code resent',
  'POST /auth/logout': 'Logged out',
  'POST /auth/refresh': 'Session refreshed',
  'POST /auth/forgot-password': 'Password reset requested',
  'POST /auth/reset-password': 'Password reset',
  'POST /auth/change-password': 'Password changed',

  'POST /campaigns': 'Campaign created',
  'PATCH /campaigns/:id': 'Campaign updated',
  'PUT /campaigns/:id': 'Campaign updated',
  'DELETE /campaigns/:id': 'Campaign deleted',
  'POST /campaigns/:id/start': 'Campaign launched',
  'POST /campaigns/:id/pause': 'Campaign paused',
  'POST /campaigns/:id/resume': 'Campaign resumed',
  'POST /campaigns/:id/stop': 'Campaign stopped',
  'POST /campaigns/:id/cancel': 'Campaign cancelled',
  'POST /campaigns/test-email': 'Test email sent',

  'POST /contacts': 'Contact created',
  'PATCH /contacts/:id': 'Contact updated',
  'DELETE /contacts/:id': 'Contact deleted',
  'POST /imports': 'Contacts import started',

  'POST /templates': 'Template created',
  'PATCH /templates/:id': 'Template updated',
  'DELETE /templates/:id': 'Template deleted',

  'POST /sender-accounts': 'Sender account added',
  'PATCH /sender-accounts/:id': 'Sender account updated',
  'DELETE /sender-accounts/:id': 'Sender account removed',

  'PATCH /team/workspace': 'Workspace renamed',
  'POST /team/members': 'Team member added',
  'PATCH /team/members/:id': 'Team member permissions changed',
  'DELETE /team/members/:id': 'Team member removed',

  'POST /admin/users': 'Admin: user created',
  'PATCH /admin/users/:id': 'Admin: user updated',
  'POST /admin/users/:id/reset-password': 'Admin: password reset',
  'DELETE /admin/users/:id': 'Admin: user deleted',
};

/** Wording for failures where "<action> — failed" would read badly. */
const FAILURE_LABELS: Record<string, string> = {
  'POST /auth/login': 'Login failed',
  'POST /auth/verify-login-otp': 'Login code rejected',
  'POST /auth/signup': 'Sign-up failed',
  'POST /auth/verify-otp': 'Sign-up code rejected',
  'POST /auth/resend-otp': 'Could not resend verification code',
};

const VERB_BY_METHOD: Record<string, string> = {
  POST: 'created',
  PUT: 'updated',
  PATCH: 'updated',
  DELETE: 'deleted',
  GET: 'viewed',
};

function humanize(segment: string): string {
  const words = segment.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function singular(word: string): string {
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ses')) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** "/api/campaigns/66ab…/start?x=1" → "/campaigns/:id/start" (prefix stripped). */
export function normalizeRoute(rawPath: string, apiPrefix: string): string {
  let path = rawPath.split('?')[0] ?? '';
  if (apiPrefix && (path === apiPrefix || path.startsWith(`${apiPrefix}/`))) {
    path = path.slice(apiPrefix.length);
  }
  path = path.replace(OBJECT_ID_SEGMENT, '/:id').replace(/\/+$/, '');
  return path || '/';
}

export function describeRequest(
  method: string,
  route: string,
  success = true,
): { category: string; action: string } {
  const segments = route.split('/').filter(Boolean);
  const category = segments[0] === 'admin' ? 'admin' : (segments[0] ?? 'app');
  const key = `${method} ${route}`;

  if (!success && FAILURE_LABELS[key]) return { category, action: FAILURE_LABELS[key] };
  const specific = SPECIFIC_LABELS[key];
  if (specific) return { category, action: success ? specific : `${specific} — failed` };

  const resourceSegments = segments[0] === 'admin' ? segments.slice(1) : segments;
  const resource = humanize(singular(resourceSegments[0] ?? 'app'));
  const trailing = resourceSegments
    .slice(1)
    .filter((segment) => segment !== ':id')
    .map(humanize)
    .join(' › ');

  const verb = VERB_BY_METHOD[method] ?? method.toLowerCase();
  const base = trailing ? `${resource}: ${trailing}` : `${resource} ${verb}`;
  const action = segments[0] === 'admin' ? `Admin: ${base}` : base;
  return { category, action: success ? action : `${action} — failed` };
}
