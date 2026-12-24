const HTML_DOCUMENT_PATTERN = /<!doctype\s+html[\s>]|<html[\s>]/i;
const HTML_STRUCTURE_PATTERN =
  /<(?:head|body|style|table|div|p|h[1-6])\s*(?:[\s>][^>]*>)\s*<\/(?:head|body|style|table|div|p|h[1-6])>/i;

export function isHtmlContent(value: string | null | undefined): boolean {
  const content = value?.trim();
  if (!content) return false;
  return HTML_DOCUMENT_PATTERN.test(content) || HTML_STRUCTURE_PATTERN.test(content);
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
  return value ?? '';
}
