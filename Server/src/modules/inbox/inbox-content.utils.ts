const HTML_CONTENT_PATTERN = /<!doctype\s+html|<html[\s>]|<(?:body|head|style|table|div|p|h[1-6])[\s>]/i;

export function isHtmlContent(value: string | null | undefined): boolean {
  return Boolean(value && HTML_CONTENT_PATTERN.test(value.trim()));
}

export function htmlToPlainText(value: string): string {
  return value
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function normalizeInboxText(value: string | null | undefined): string {
  const text = value ?? '';
  return isHtmlContent(text) ? htmlToPlainText(text) : text;
}
