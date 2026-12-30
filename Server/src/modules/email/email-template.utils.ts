export interface RenderedEmailContent {
  subject: string;
  html: string;
  text: string;
  unresolvedVariables: string[];
}

// Accepts both {{company}} and one-brace typo variants like {company}} that
// the editor used to produce, so raw tags never reach the recipient.
const VARIABLE_REGEX = /{{\s*([a-zA-Z0-9_.-]+)\s*}}|{\s*([a-zA-Z0-9_.-]+)\s*}}/g;

export const renderEmailTemplateWithContact = (
  subjectTemplate: string,
  htmlTemplate: string,
  textTemplate: string,
  context: Record<string, unknown>,
): RenderedEmailContent => {
  const subject = renderText(subjectTemplate, context);
  const html = renderText(htmlTemplate, context);
  const text = renderText(textTemplate, context);

  const unresolvedVariables = Array.from(
    new Set([
      ...subject.unresolvedVariables,
      ...html.unresolvedVariables,
      ...text.unresolvedVariables,
    ]),
  );

  return {
    subject: subject.rendered,
    html: html.rendered,
    text: text.rendered,
    unresolvedVariables,
  };
};

export const injectEmailTrackingPlaceholders = (input: {
  html: string;
  text: string;
  trackOpens: boolean;
  trackClicks: boolean;
  unsubscribeUrl?: string;
}): { html: string; text: string } => {
  let html = input.html;
  let text = input.text;
  const unsubscribeUrl = input.unsubscribeUrl?.trim().toLowerCase();

  if (input.trackClicks) {
    html = html.replace(
      /href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi,
      (full, doubleQuoted: string, singleQuoted: string, unquoted: string) => {
        const rawUrl = (doubleQuoted ?? singleQuoted ?? unquoted ?? '').trim();
        const url = decodeHtmlAttributeValue(rawUrl);
        if (!url || url.startsWith('{{TRACKED_LINK:')) {
          return full;
        }

        if (url.startsWith('#') || url.startsWith('mailto:')) {
          return full;
        }

        if (unsubscribeUrl && url.toLowerCase() === unsubscribeUrl) {
          return full;
        }

        return `href="{{TRACKED_LINK:${url}}}"`;
      },
    );

    text = text.replace(/\bhttps?:\/\/[^\s<>"')\]]+/gi, (url) =>
      unsubscribeUrl && url.toLowerCase() === unsubscribeUrl ? url : `{{TRACKED_LINK:${url}}}`,
    );
  }

  if (input.trackOpens) {
    const trackingPixel =
      '<img src="{{TRACKING_PIXEL_URL}}" alt="" width="1" height="1" style="margin:0;padding:0;border:0;width:1px;height:1px;display:block;" />';
    const bodyOpenTagPattern = /<body\b[^>]*>/i;
    const bodyCloseTagPattern = /<\/body\s*>/i;
    if (bodyOpenTagPattern.test(html)) {
      html = html.replace(bodyOpenTagPattern, (match) => `${match}${trackingPixel}`);
    } else if (bodyCloseTagPattern.test(html)) {
      html = html.replace(bodyCloseTagPattern, `${trackingPixel}</body>`);
    } else {
      const htmlCloseTagPattern = /<\/html\s*>/i;
      if (htmlCloseTagPattern.test(html)) {
        html = html.replace(htmlCloseTagPattern, `${trackingPixel}</html>`);
      } else {
        html = `${html}\n${trackingPixel}`.trim();
      }
    }
  }

  return { html, text };
};

const renderText = (
  template: string,
  context: Record<string, unknown>,
): { rendered: string; unresolvedVariables: string[] } => {
  const unresolved = new Set<string>();
  const rendered = template.replace(VARIABLE_REGEX, (full, properToken: string, mangledToken: string) => {
    const token = (properToken ?? mangledToken ?? '').trim();
    if (!token) {
      return full;
    }
    const value = resolvePath(context, token);

    // Track which variables had no data (for diagnostics / preview warnings)
    if (value === undefined || value === null) {
      unresolved.add(token);
      // Safe fallback: replace with empty string — NEVER leave raw {{variable}} in output
      return '';
    }

    // Empty string is a valid resolved value — output it as-is
    if (value === '') {
      return '';
    }

    if (Array.isArray(value)) {
      return value.map((item) => String(item)).join(', ');
    }

    if (typeof value === 'object') {
      // Avoid leaking raw JSON objects into email content
      return '';
    }

    return String(value);
  });

  return {
    rendered,
    unresolvedVariables: Array.from(unresolved),
  };
};

const decodeHtmlAttributeValue = (value: string): string =>
  value.replace(/&(amp|lt|gt|quot|#39);/gi, (entity) => {
    const normalized = entity.toLowerCase();
    if (normalized === '&amp;') {
      return '&';
    }
    if (normalized === '&lt;') {
      return '<';
    }
    if (normalized === '&gt;') {
      return '>';
    }
    if (normalized === '&quot;') {
      return '"';
    }
    return "'";
  });

const resolvePath = (context: Record<string, unknown>, token: string): unknown => {
  const segments = token.split('.');
  let current: unknown = context;

  for (const segment of segments) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      return undefined;
    }

    current = (current as Record<string, unknown>)[segment];
  }

  return current;
};
