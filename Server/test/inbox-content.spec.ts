import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  htmlToPlainText,
  isHtmlContent,
  normalizeInboxText,
} from '../src/modules/inbox/inbox-content.utils';

test('treats complete Microsoft-style notice HTML as HTML', () => {
  const html =
    '<html><body><table><tr><td>Your message could not be delivered.</td></tr></table></body></html>';
  assert.equal(isHtmlContent(html), true);
  assert.equal(normalizeInboxText(html), html);
});

test('keeps prose mentioning markup as plain text', () => {
  const text = 'Use <p> tags in the editor. Review the HTML at the link.';
  assert.equal(isHtmlContent(text), false);
  assert.equal(normalizeInboxText(text), text);
});

test('extracts readable text from rich HTML without script contents', () => {
  const html =
    '<html><body><style>p{color:red}</style><p>Hello&nbsp;world</p><script>alert(1)</script></body></html>';
  assert.equal(htmlToPlainText(html), 'Hello world');
});
