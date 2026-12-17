'use client';

import { Code2, Eye, ImagePlus, Redo2, Trash2, Undo2 } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import 'grapesjs/dist/css/grapes.min.css';
import { TemplateImagePickerDialog } from '@/components/templates/template-image-picker-dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Drag & drop editor for HTML email templates.
 *
 * Templates created from pasted HTML are stored as plain HTML (the `body`
 * field). Non-technical users cannot edit that code, so this editor loads the
 * same HTML into GrapesJS and writes the edited result back into `body` — the
 * saved document keeps the original `<head>`/`<body>` attributes and the CSS
 * rules it came with, so the final email looks exactly like before.
 */

interface HtmlTemplateDesignEditorProps {
  value: string;
  onChange: (value: string) => void;
  onUserEdit?: () => void;
  headerActions?: ReactNode;
  onSwitchToCode?: () => void;
  fullHeight?: boolean;
}

interface GrapesComponent {
  get: (key: string) => unknown;
  set: (key: string, value: unknown, options?: { silent?: boolean }) => void;
  getAttributes: () => Record<string, string>;
  setAttributes: (attrs: Record<string, string>) => void;
  getStyle?: () => Record<string, string>;
  setStyle?: (style: Record<string, string>) => void;
  getEl?: () => HTMLElement | null;
  is?: (type: string) => boolean;
  parent?: () => GrapesComponent | null;
  getId?: () => string;
  remove?: () => void;
  getInnerHTML?: (opts?: Record<string, unknown>) => string;
  toHTML?: () => string;
  trigger?: (event: string, ...args: unknown[]) => void;
}

interface GrapesEditor {
  getHtml: () => string;
  getCss: (opts?: { avoidProtected?: boolean }) => string;
  addComponents: (content: unknown, opts?: Record<string, unknown>) => unknown[];
  setComponents?: (content: unknown) => void;
  getSelected: () => GrapesComponent | null;
  select?: (component: GrapesComponent) => void;
  setDevice?: (name: string) => void;
  on: (event: string, callback: (...args: unknown[]) => void) => void;
  runCommand?: (id: string, options?: Record<string, unknown>) => unknown;
  destroy: () => void;
  UndoManager?: { undo: (all?: boolean) => void; redo: (all?: boolean) => void };
  Canvas?: {
    getDocument?: () => Document | null;
    getWindow?: () => Window | null;
    refresh?: (opts?: Record<string, unknown>) => void;
  };
  Components?: {
    addType?: (
      type: string,
      definition: {
        extend?: string;
        isComponent?: (el: HTMLElement) => { type: string } | false;
        model?: Record<string, unknown>;
        view?: Record<string, unknown>;
      },
    ) => unknown;
  };
  BlockManager?: {
    add?: (id: string, block: Record<string, unknown>) => unknown;
  };
  getWrapper?: () => GrapesComponent | null;
}

interface DocumentShell {
  isDocument: boolean;
  headHtml: string;
  htmlAttributes: Record<string, string>;
  bodyAttributes: Record<string, string>;
}

const EMPTY_SHELL: DocumentShell = {
  isDocument: false,
  headHtml: '',
  htmlAttributes: {},
  bodyAttributes: {},
};

function readAttributes(element: Element | null | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!element) {
    return result;
  }

  Array.from(element.attributes).forEach((attribute) => {
    result[attribute.name] = attribute.value;
  });

  return result;
}

function formatAttributes(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .map(([name, value]) => ` ${name}="${value.replace(/"/g, '&quot;')}"`)
    .join('');
}

/**
 * Split a pasted HTML document into the parts GrapesJS needs (body markup and
 * CSS rules) and the parts it does not touch (head content, `<html>`/`<body>`
 * attributes), so they can be put back on export.
 */
function extractDocument(source: string): {
  shell: DocumentShell;
  bodyHtml: string;
  css: string;
} {
  const trimmed = source.trim();
  if (!trimmed) {
    return { shell: EMPTY_SHELL, bodyHtml: '', css: '' };
  }

  if (typeof window === 'undefined' || !/<(html|body)[\s>]|<!doctype\s+html/i.test(trimmed)) {
    // Fragments are passed through unchanged; GrapesJS extracts inline <style>.
    return { shell: EMPTY_SHELL, bodyHtml: trimmed, css: '' };
  }

  try {
    const doc = new DOMParser().parseFromString(trimmed, 'text/html');
    const styles: string[] = [];

    doc.querySelectorAll('style').forEach((node) => {
      const cssText = node.textContent?.trim();
      if (cssText) {
        styles.push(cssText);
      }
      node.remove();
    });

    // Scripts are stripped from the canvas, so keep them with the head markup.
    const scripts: string[] = [];
    doc.body.querySelectorAll('script').forEach((node) => {
      scripts.push(node.outerHTML);
      node.remove();
    });

    const headHtml = [doc.head.innerHTML.trim(), ...scripts].filter(Boolean).join('\n');

    return {
      shell: {
        isDocument: true,
        headHtml,
        htmlAttributes: readAttributes(doc.documentElement),
        bodyAttributes: readAttributes(doc.body),
      },
      bodyHtml: doc.body.innerHTML.trim(),
      css: styles.join('\n'),
    };
  } catch {
    return { shell: EMPTY_SHELL, bodyHtml: trimmed, css: '' };
  }
}

/**
 * GrapesJS lists CSS rules for every component it has touched, including
 * generated `#id` rules that no longer match anything in the markup. Keep only
 * the rules that actually apply to the exported HTML so the saved template
 * carries the same styles as before (class rules from the original `<style>`).
 */
function pruneUnusedCss(css: string, bodyHtml: string): string {
  const trimmed = css.trim();
  if (!trimmed || typeof window === 'undefined' || typeof CSSStyleSheet === 'undefined') {
    return trimmed;
  }

  try {
    const doc = new DOMParser().parseFromString(
      `<!doctype html><html><body>${bodyHtml}</body></html>`,
      'text/html',
    );
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(trimmed);
    const kept: string[] = [];

    Array.from(sheet.cssRules).forEach((rule) => {
      if (rule instanceof CSSStyleRule) {
        const selectors = rule.selectorText
          .split(',')
          .map((selector) => selector.trim())
          .filter(Boolean);
        const matches = selectors.some((selector) => {
          try {
            return doc.querySelector(selector) !== null;
          } catch {
            return true;
          }
        });
        if (matches) {
          kept.push(rule.cssText);
        }
        return;
      }

      kept.push(rule.cssText);
    });

    return kept.join('\n');
  } catch {
    return trimmed;
  }
}

function readEditorOutput(editor: GrapesEditor): { bodyHtml: string; css: string } {
  const wrapper = editor.getWrapper?.() ?? null;
  const rawHtml = wrapper?.getInnerHTML?.() ?? editor.getHtml?.() ?? '';
  const bodyHtml = rawHtml
    .trim()
    .replace(/^<body[^>]*>/i, '')
    .replace(/<\/body>$/i, '')
    .trim();
  const css = pruneUnusedCss(editor.getCss?.({ avoidProtected: true }) ?? '', bodyHtml);

  return { bodyHtml, css };
}

function buildDocument(shell: DocumentShell, bodyHtml: string, css: string): string {
  const styleTag = css.trim() ? `<style>\n${css.trim()}\n</style>` : '';
  const body = bodyHtml.trim();

  if (!shell.isDocument) {
    return [body, styleTag].filter(Boolean).join('\n');
  }

  const headPieces: string[] = [];
  if (!/<meta[^>]+charset/i.test(shell.headHtml)) {
    headPieces.push('<meta charset="utf-8" />');
  }
  if (shell.headHtml.trim()) {
    headPieces.push(shell.headHtml.trim());
  }
  if (styleTag) {
    headPieces.push(styleTag);
  }

  return [
    '<!doctype html>',
    `<html${formatAttributes(shell.htmlAttributes)}>`,
    '<head>',
    headPieces.map((piece) => `  ${piece}`).join('\n'),
    '</head>',
    `<body${formatAttributes(shell.bodyAttributes)}>`,
    body,
    '</body>',
    '</html>',
  ].join('\n');
}

const STARTER_HTML = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;">
  <tbody>
    <tr>
      <td style="padding:28px 24px 8px;">
        <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:26px;line-height:1.3;font-weight:700;color:#111827;">Your heading goes here</p>
      </td>
    </tr>
    <tr>
      <td style="padding:8px 24px 24px;">
        <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#374151;">Write your message here. Drag blocks from the left panel and double-click any text to edit it.</p>
      </td>
    </tr>
  </tbody>
</table>`;

const PLACEHOLDER_IMAGE_SRC = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="240"><rect width="600" height="240" fill="#e2e8f0"/><text x="300" y="128" font-family="Arial" font-size="22" fill="#64748b" text-anchor="middle">Your image here</text></svg>',
)}`;

const CONTENT_FONT = 'font-family:Arial,Helvetica,sans-serif;';

function blockSection(cellStyle: string, inner: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;"><tbody><tr><td style="${cellStyle}">${inner}</td></tr></tbody></table>`;
}

interface HtmlBlockDefinition {
  id: string;
  label: string;
  media: string;
  content: string;
}

// Block icons match the general (layout) drag & drop editor, so both editors
// look identical. They are the SVG media shipped with the MJML blocks.
const BLOCK_ICONS = {
  oneColumn: `<svg viewBox="0 0 24 24">
      <path fill="currentColor" d="M2 20h20V4H2v16Zm-1 0V4a1 1 0 0 1 1-1h20a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1Z"/>
    </svg>`,
  twoColumns: `<svg viewBox="0 0 23 24">
      <path fill="currentColor" d="M2 20h8V4H2v16Zm-1 0V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1ZM13 20h8V4h-8v16Zm-1 0V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1Z"/>
    </svg>`,
  threeColumns: `<svg viewBox="0 0 23 24">
      <path fill="currentColor" d="M2 20h4V4H2v16Zm-1 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1ZM17 20h4V4h-4v16Zm-1 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1ZM9.5 20h4V4h-4v16Zm-1 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1Z"/>
    </svg>`,
  text: `<svg viewBox="0 0 24 24">
      <path fill="currentColor" d="M18.5,4L19.66,8.35L18.7,8.61C18.25,7.74 17.79,6.87 17.26,6.43C16.73,6 16.11,6 15.5,6H13V16.5C13,17 13,17.5 13.33,17.75C13.67,18 14.33,18 15,18V19H9V18C9.67,18 10.33,18 10.67,17.75C11,17.5 11,17 11,16.5V6H8.5C7.89,6 7.27,6 6.74,6.43C6.21,6.87 5.75,7.74 5.3,8.61L4.34,8.35L5.5,4H18.5Z" />
    </svg>`,
  button: `<svg viewBox="0 0 24 24">
        <path fill="currentColor" d="M20 20.5C20 21.3 19.3 22 18.5 22H13C12.6 22 12.3 21.9 12 21.6L8 17.4L8.7 16.6C8.9 16.4 9.2 16.3 9.5 16.3H9.7L12 18V9C12 8.4 12.4 8 13 8S14 8.4 14 9V13.5L15.2 13.6L19.1 15.8C19.6 16 20 16.6 20 17.1V20.5M20 2H4C2.9 2 2 2.9 2 4V12C2 13.1 2.9 14 4 14H8V12H4V4H20V12H18V14H20C21.1 14 22 13.1 22 12V4C22 2.9 21.1 2 20 2Z" />
    </svg>`,
  image: `<svg viewBox="0 0 24 24">
      <path fill="currentColor" d="M21,3H3C2,3 1,4 1,5V19A2,2 0 0,0 3,21H21C22,21 23,20 23,19V5C23,4 22,3 21,3M5,17L8.5,12.5L11,15.5L14.5,11L19,17H5Z" />
    </svg>`,
  divider: `<svg viewBox="0 0 24 24">
        <path fill="currentColor" d="M21 18H2V20H21V18M19 10V14H4V10H19M20 8H3C2.45 8 2 8.45 2 9V15C2 15.55 2.45 16 3 16H20C20.55 16 21 15.55 21 15V9C21 8.45 20.55 8 20 8M21 4H2V6H21V4Z" />
    </svg>`,
  spacer: `<svg viewBox="0 0 24 24">
        <path fill="currentColor" d="M8,18H11V15H2V13H22V15H13V18H16L12,22L8,18M12,2L8,6H11V9H2V11H22V9H13V6H16L12,2Z" />
    </svg>`,
  hero: `<svg viewBox="0 0 24 24">
        <path fill="currentColor" d="M20,20H4A2,2 0 0,1 2,18V6A2,2 0 0,1 4,4H20A2,2 0 0,1 22,6V18A2,2 0 0,1 20,20M4,6V18H20V6H4M6,9H18V11H6V9M6,13H16V15H6V13Z" />
    </svg>`,
};

const HTML_BLOCKS: HtmlBlockDefinition[] = [
  {
    id: 'email-column',
    label: '1 Column',
    media: BLOCK_ICONS.oneColumn,
    content: blockSection('padding:16px 24px;vertical-align:top;', '&nbsp;'),
  },
  {
    id: 'email-columns-2',
    label: '2 Columns',
    media: BLOCK_ICONS.twoColumns,
    content: '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;"><tbody><tr><td width="50%" style="padding:16px;vertical-align:top;">&nbsp;</td><td width="50%" style="padding:16px;vertical-align:top;">&nbsp;</td></tr></tbody></table>',
  },
  {
    id: 'email-columns-3',
    label: '3 Columns',
    media: BLOCK_ICONS.threeColumns,
    content: '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;"><tbody><tr><td width="33.33%" style="padding:16px;vertical-align:top;">&nbsp;</td><td width="33.33%" style="padding:16px;vertical-align:top;">&nbsp;</td><td width="33.33%" style="padding:16px;vertical-align:top;">&nbsp;</td></tr></tbody></table>',
  },
  {
    id: 'email-text',
    label: 'Text',
    media: BLOCK_ICONS.text,
    content: blockSection(
      'padding:8px 24px;',
      `<p style="margin:0;${CONTENT_FONT}font-size:15px;line-height:1.6;color:#374151;">Write your message here. Click to edit this text.</p>`,
    ),
  },
  {
    id: 'email-heading',
    label: 'Heading',
    media: BLOCK_ICONS.text,
    content: blockSection(
      'padding:24px 24px 8px;',
      `<p style="margin:0;${CONTENT_FONT}font-size:26px;line-height:1.3;font-weight:700;color:#111827;">Your heading goes here</p>`,
    ),
  },
  {
    id: 'email-button',
    label: 'Button',
    media: BLOCK_ICONS.button,
    content: blockSection(
      'padding:16px 24px;text-align:center;',
      `<a href="https://example.com" target="_blank" style="display:inline-block;padding:12px 28px;background-color:#0b6886;border-radius:6px;${CONTENT_FONT}font-size:15px;font-weight:700;text-decoration:none;"><span style="${CONTENT_FONT}font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">Click here</span></a>`,
    ),
  },
  {
    id: 'email-image',
    label: 'Image',
    media: BLOCK_ICONS.image,
    content: blockSection(
      'padding:16px 24px;',
      `<img src="${PLACEHOLDER_IMAGE_SRC}" alt="" style="display:block;width:100%;max-width:552px;height:auto;border:0;margin:0 auto;" />`,
    ),
  },
  {
    id: 'email-divider',
    label: 'Divider',
    media: BLOCK_ICONS.divider,
    content: blockSection(
      'padding:12px 24px;',
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;"><tbody><tr><td style="border-top:1px solid #d1d5db;height:1px;font-size:1px;line-height:1px;">&nbsp;</td></tr></tbody></table>',
    ),
  },
  {
    id: 'email-spacer',
    label: 'Spacer',
    media: BLOCK_ICONS.spacer,
    content: '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;"><tbody><tr><td style="height:32px;font-size:32px;line-height:32px;">&nbsp;</td></tr></tbody></table>',
  },
  {
    id: 'email-hero',
    label: 'Hero',
    media: BLOCK_ICONS.hero,
    content: blockSection(
      'padding:0;',
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;"><tbody><tr><td style="padding:24px 24px 0;"><img src="${PLACEHOLDER_IMAGE_SRC}" alt="" style="display:block;width:100%;height:auto;border:0;" /></td></tr><tr><td style="padding:16px 24px 8px;"><p style="margin:0;${CONTENT_FONT}font-size:26px;line-height:1.3;font-weight:700;color:#111827;">Your headline goes here</p></td></tr><tr><td style="padding:0 24px 16px;"><p style="margin:0;${CONTENT_FONT}font-size:15px;line-height:1.6;color:#374151;">Tell your story here. Click to edit this text.</p></td></tr><tr><td style="padding:0 24px 24px;text-align:center;"><a href="https://example.com" target="_blank" style="display:inline-block;padding:12px 28px;background-color:#0b6886;border-radius:6px;${CONTENT_FONT}font-size:15px;font-weight:700;text-decoration:none;"><span style="${CONTENT_FONT}font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">Click here</span></a></td></tr></tbody></table>`,
    ),
  },
];

const STYLE_SECTORS = [
  {
    name: 'Text',
    open: true,
    properties: [
      'font-family',
      'font-size',
      'font-weight',
      'line-height',
      'letter-spacing',
      'color',
      'text-align',
    ],
  },
  {
    name: 'Size & spacing',
    open: false,
    properties: ['width', 'max-width', 'min-width', 'height', 'margin', 'padding'],
  },
  {
    name: 'Background & border',
    open: false,
    properties: ['background-color', 'border', 'border-radius'],
  },
  {
    name: 'Table cell',
    open: false,
    properties: ['vertical-align', 'display'],
  },
];

const RTE_VARIABLES = [
  '{{fullName}}',
  '{{firstName}}',
  '{{lastName}}',
  '{{email}}',
  '{{phone}}',
  '{{company}}',
  '{{category}}',
  '{{labels}}',
  '{{country}}',
  '{{telephone}}',
  '{{additionalNumber}}',
  '{{designation}}',
  '{{department}}',
  '{{city}}',
  '{{leadSource}}',
  '{{campaign.name}}',
];

type RteLike = {
  exec: (command: string, value?: string) => void;
  insertHTML: (html: string) => void;
  selection: () => Selection | null;
  disable?: () => void;
};
type RteAction = { btn?: Element | null };

const rteSelectValue = (action?: RteAction): string =>
  (action?.btn?.querySelector('select') as HTMLSelectElement | null)?.value ?? '';

const rteSeparator = (name: string, title: string) => ({
  name,
  icon: '<span class="gjs-rte-separator"></span>',
  attributes: { title, 'data-rte-separator': 'true' },
});

const RICH_TEXT_ACTIONS = [
  {
    name: 'formatBlock',
    icon: `<select class="gjs-rte-select" title="Text style"><option value="p" selected>Paragraph</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="pre">Preformatted</option></select>`,
    event: 'change',
    attributes: { title: 'Text style' },
    result: (rte: RteLike, action?: RteAction) => {
      const tag = rteSelectValue(action);
      if (tag) {
        rte.exec('formatBlock', `<${tag}>`);
      }
    },
  },
  {
    name: 'fontSize',
    icon: `<select class="gjs-rte-select" title="Font size"><option value="2">12px</option><option value="3" selected>14px</option><option value="4">16px</option><option value="5">18px</option><option value="6">24px</option></select>`,
    event: 'change',
    attributes: { title: 'Font size' },
    result: (rte: RteLike, action?: RteAction) => {
      const size = rteSelectValue(action);
      if (size) {
        rte.exec('fontSize', size);
      }
    },
  },
  {
    name: 'fontName',
    icon: `<select class="gjs-rte-select" title="Font family"><option value="Arial" selected>Arial</option><option value="Helvetica">Helvetica</option><option value="'Times New Roman'">Times New Roman</option><option value="Georgia">Georgia</option><option value="Tahoma">Tahoma</option><option value="Verdana">Verdana</option></select>`,
    event: 'change',
    attributes: { title: 'Font family' },
    result: (rte: RteLike, action?: RteAction) => {
      const font = rteSelectValue(action);
      if (font) {
        rte.exec('fontName', font);
      }
    },
  },
  rteSeparator('separator-1', 'Text formatting'),
  { name: 'bold', icon: '<b>B</b>', attributes: { title: 'Bold' } },
  { name: 'italic', icon: '<i>I</i>', attributes: { title: 'Italic' } },
  { name: 'underline', icon: '<u>U</u>', attributes: { title: 'Underline' } },
  { name: 'strikeThrough', icon: '<s>S</s>', attributes: { title: 'Strike-through' } },
  rteSeparator('separator-2', 'Alignment'),
  { name: 'justifyLeft', icon: '&#8676;', attributes: { title: 'Align left' } },
  { name: 'justifyCenter', icon: '&#8596;', attributes: { title: 'Align center' } },
  { name: 'justifyRight', icon: '&#8677;', attributes: { title: 'Align right' } },
  rteSeparator('separator-3', 'Lists'),
  { name: 'insertOrderedList', icon: '1.', attributes: { title: 'Number list' } },
  { name: 'insertUnorderedList', icon: '&#8226;', attributes: { title: 'Bullet list' } },
  { name: 'outdent', icon: '&#8672;', attributes: { title: 'Outdent' } },
  { name: 'indent', icon: '&#8674;', attributes: { title: 'Indent' } },
  rteSeparator('separator-4', 'Link'),
  {
    name: 'createLink',
    icon: '&#128279;',
    attributes: { title: 'Insert link' },
    result: (rte: RteLike) => {
      const url = window.prompt('Link URL', 'https://');
      if (url) {
        rte.exec('createLink', url);
      }
    },
  },
  { name: 'unlink', icon: '&#128683;', attributes: { title: 'Remove link' } },
  rteSeparator('separator-5', 'Variables'),
  {
    name: 'insertVariable',
    icon: `<select class="gjs-rte-select" title="Variables"><option value="" selected>Variables</option>${RTE_VARIABLES.map(
      (variable) => `<option value="${variable}">${variable}</option>`,
    ).join('')}</select>`,
    event: 'change',
    attributes: { title: 'Insert variable' },
    result: (rte: RteLike, action?: RteAction) => {
      const variable = rteSelectValue(action);
      if (!variable) {
        return;
      }
      const selectedText = rte.selection()?.toString() ?? '';
      rte.insertHTML(selectedText ? `${selectedText}${variable}` : variable);
    },
  },
  rteSeparator('separator-6', 'Close'),
  {
    name: 'closeRte',
    icon: '<span style="color:#ef4444;font-weight:700">&#10005;</span>',
    attributes: { title: 'Close toolbar' },
    result: (rte: RteLike) => {
      rte.disable?.();
    },
  },
];

type HtmlSettingsFields = {
  text: string;
  textColor: string;
  fontSize: string;
  fontFamily: string;
  lineHeight: string;
  textAlign: string;
  background: string;
  padding: string;
  width: string;
  border: string;
  borderRadius: string;
  verticalAlign: string;
  href: string;
  target: string;
  src: string;
  alt: string;
};

const EMPTY_HTML_SETTINGS: HtmlSettingsFields = {
  text: '',
  textColor: '',
  fontSize: '',
  fontFamily: '',
  lineHeight: '',
  textAlign: '',
  background: '',
  padding: '',
  width: '',
  border: '',
  borderRadius: '',
  verticalAlign: '',
  href: '',
  target: '_blank',
  src: '',
  alt: '',
};

function getComponentChildren(component: GrapesComponent | null): GrapesComponent[] {
  if (!component) {
    return [];
  }

  try {
    const getter = (component as unknown as { components?: () => unknown }).components;
    const raw = getter?.call(component);
    const maybe = raw as { length?: number; at?: (index: number) => unknown } | null;
    if (!maybe || typeof maybe.length !== 'number') {
      return [];
    }
    const list: GrapesComponent[] = [];
    for (let i = 0; i < maybe.length; i++) {
      const item = maybe.at ? maybe.at(i) : (maybe as unknown as ArrayLike<GrapesComponent>)[i];
      if (item) {
        list.push(item as GrapesComponent);
      }
    }
    return list;
  } catch {
    return [];
  }
}

function setComponentHtmlContent(component: GrapesComponent | null, html: string): void {
  if (!component) {
    return;
  }

  try {
    const setter = (component as unknown as { components?: (content: unknown) => unknown })
      .components;
    setter?.call(component, html);
    component.set('content', '', { silent: true });
  } catch {
    try {
      component.set('content', html);
    } catch {
      // no-op: detached component while editing quickly
    }
  }
}

function getComponentText(component: GrapesComponent | null): string {
  if (!component) {
    return '';
  }

  const children = getComponentChildren(component);
  if (children.length) {
    return children
      .map((child) => {
        const childType = String(child.get?.('type') ?? '');
        if (childType === 'textnode') {
          return String(child.get?.('content') ?? '');
        }
        return getComponentText(child);
      })
      .join('')
      .trim();
  }

  return String(component.get?.('content') ?? '').trim();
}

function plainTextToHtml(input: string): string {
  const escaped = input.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  return escaped.replace(/\r?\n/g, '<br>');
}

function toHexColor(value: string): string {
  const raw = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(raw)) {
    return raw;
  }
  if (/^#[0-9a-f]{3}$/i.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  const match = raw.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (match) {
    const toHex = (channel: string) =>
      Math.max(0, Math.min(255, Number(channel))).toString(16).padStart(2, '0');
    return `#${toHex(match[1])}${toHex(match[2])}${toHex(match[3])}`;
  }
  return '#000000';
}

function findEditableTextChild(component: GrapesComponent): GrapesComponent | null {
  const children = getComponentChildren(component);
  for (const child of children) {
    const type = String(child.get?.('type') ?? '');
    if (type === 'text') {
      return child;
    }
    if (type !== 'textnode') {
      const nested = findEditableTextChild(child);
      if (nested) {
        return nested;
      }
    }
  }
  return null;
}

/**
 * Table cells (and other plain containers) are not text components in
 * GrapesJS, so double-clicking them does nothing. Keep the cell's text inside
 * an editable span instead, then start editing it — the cell keeps its own
 * styling and the saved HTML stays a normal table cell.
 */
function startContainerTextEditing(container: GrapesComponent): void {
  const existing = findEditableTextChild(container);
  if (existing) {
    existing.trigger?.('focus');
    return;
  }

  const text = getComponentText(container);
  const html = text ? plainTextToHtml(text) : '&nbsp;';
  setComponentHtmlContent(container, `<span>${html}</span>`);

  const created = findEditableTextChild(container);
  if (created) {
    window.setTimeout(() => created.trigger?.('focus'), 0);
  }
}

/**
 * Table cells: double-click starts editing their text (see above).
 * Registered as a plugin so cells already in the pasted HTML use it.
 */
function registerEmailCellType(editor: GrapesEditor): void {
  editor.Components?.addType?.('email-cell', {
    extend: 'cell',
    isComponent: (element: HTMLElement) => {
      const tag = element.tagName;
      return tag === 'TD' || tag === 'TH' ? { type: 'email-cell' } : false;
    },
    view: {
      events(this: { el?: HTMLElement }) {
        return { dblclick: 'onCellDoubleClick' };
      },
      onCellDoubleClick(this: { model?: GrapesComponent; el?: HTMLElement }, ev?: Event) {
        const target = ev?.target as HTMLElement | null;
        if (target && (target.closest('img') || target.closest('a'))) {
          return;
        }
        const component = this.model ?? null;
        if (component) {
          startContainerTextEditing(component);
        }
      },
    },
  });
}

/**
 * Images: expose the source field in the Settings tab and open our Image
 * Manager (instead of the empty GrapesJS asset modal) on double click.
 * Registered as a plugin so images that were already in the pasted HTML use it.
 */
function registerEmailImageType(
  editor: GrapesEditor,
  onImageDoubleClick: (component: GrapesComponent) => void,
): void {
  editor.Components?.addType?.('email-image', {
    extend: 'image',
    isComponent: (element: HTMLElement) =>
      element.tagName === 'IMG' ? { type: 'email-image' } : false,
    model: {
      defaults: {
        traits: [
          {
            type: 'text',
            name: 'src',
            label: 'Image URL',
            placeholder: 'https://example.com/image.jpg',
            changeProp: true,
          },
          'alt',
        ],
      },
    },
    view: {
      onActive(this: { model?: GrapesComponent }) {
        const component = this.model ?? null;
        if (component) {
          onImageDoubleClick(component);
        }
      },
    },
  });
}

function registerBlocks(editor: GrapesEditor): void {
  const blockManager = editor.BlockManager;
  if (!blockManager?.add) {
    return;
  }

  HTML_BLOCKS.forEach((block) => {
    blockManager.add?.(block.id, {
      label: block.label,
      media: block.media,
      content: block.content,
      select: true,
    });
  });
}

function buildPreviewSrcDoc(source: string | null | undefined): string {
  const content = (source ?? '').trim();
  const injection =
    '<base target="_blank"><script>document.addEventListener("click",function(event){const anchor=event.target.closest&&event.target.closest("a");if(anchor&&anchor.href){window.open(anchor.href,"_blank");event.preventDefault();}},true);</script>';

  if (!content) {
    return `<!doctype html><html><head>${injection}</head><body></body></html>`;
  }

  if (/<html[\s>]/i.test(content)) {
    if (/<head[\s>]/i.test(content)) {
      return content.replace(/<head([^>]*)>/i, `<head$1>${injection}`);
    }
    return content.replace(/<html([^>]*)>/i, `<html$1><head>${injection}</head>`);
  }

  const bodyMatch = content.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    return `<!doctype html><html><head>${injection}</head><body>${bodyMatch[1]}</body></html>`;
  }

  return `<!doctype html><html><head>${injection}</head><body>${content}</body></html>`;
}

export function HtmlTemplateDesignEditor({
  value,
  onChange,
  onUserEdit,
  headerActions,
  onSwitchToCode,
  fullHeight = false,
}: HtmlTemplateDesignEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<GrapesEditor | null>(null);
  const onChangeRef = useRef(onChange);
  const onUserEditRef = useRef(onUserEdit);
  const documentShellRef = useRef<DocumentShell>(EMPTY_SHELL);
  const imageReplaceTargetRef = useRef<GrapesComponent | null>(null);
  const selectedComponentRef = useRef<GrapesComponent | null>(null);
  const isReadyRef = useRef(false);
  const updateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastEmittedValueRef = useRef(value);
  const [selectedComponent, setSelectedComponent] = useState<GrapesComponent | null>(null);
  const [, bumpSelectedComponent] = useState(0);
  const [activeRightPanel, setActiveRightPanel] = useState<'styles' | 'traits' | 'layers'>(
    'styles',
  );
  const [previewMode, setPreviewMode] = useState(false);
  const [isImagePickerOpen, setIsImagePickerOpen] = useState(false);
  const [htmlSettings, setHtmlSettings] = useState<HtmlSettingsFields>(EMPTY_HTML_SETTINGS);

  onChangeRef.current = onChange;
  onUserEditRef.current = onUserEdit;

  const shellId = useMemo(
    () => `html-design-shell-${Math.random().toString(36).slice(2, 10)}`,
    [],
  );
  const targets = useMemo(
    () => ({
      blocks: `${shellId}-blocks`,
      styles: `${shellId}-styles`,
      traits: `${shellId}-traits`,
      layers: `${shellId}-layers`,
    }),
    [shellId],
  );

  const selectedType = String(selectedComponent?.get?.('type') ?? '');
  const isImageSelected = selectedType === 'image' || selectedType === 'email-image';
  const selectedImageSrc = isImageSelected
    ? String(selectedComponent?.get?.('src') ?? (selectedComponent?.getAttributes?.() ?? {}).src ?? '')
    : '';
  const selectedStyles = selectedComponent?.getStyle?.() ?? {};
  const selectedTag = String(selectedComponent?.get?.('tagName') ?? '').toLowerCase();
  const isTextElement = selectedType === 'text' || selectedType === 'textnode';
  const isAnchorElement = selectedTag === 'a';
  const isButtonElement =
    isAnchorElement && String(selectedStyles.display ?? '').toLowerCase().includes('inline-block');
  const isLinkElement = isAnchorElement && !isButtonElement;
  const selectedParent = selectedComponent?.parent?.() ?? null;
  const selectedParentTag = String(selectedParent?.get?.('tagName') ?? '').toLowerCase();
  const selectedParentStyles = selectedParent?.getStyle?.() ?? {};
  const isButtonTextElement =
    isTextElement &&
    selectedParentTag === 'a' &&
    String(selectedParentStyles.display ?? '').toLowerCase().includes('inline-block');

  useEffect(() => {
    if (!selectedComponent) {
      setHtmlSettings(EMPTY_HTML_SETTINGS);
      return;
    }

    const styles = selectedComponent.getStyle?.() ?? {};
    const attrs = selectedComponent.getAttributes?.() ?? {};
    setHtmlSettings({
      text: getComponentText(selectedComponent),
      textColor: styles.color ?? '',
      fontSize: styles['font-size'] ?? '',
      fontFamily: styles['font-family'] ?? '',
      lineHeight: styles['line-height'] ?? '',
      textAlign: styles['text-align'] ?? '',
      background: styles['background-color'] ?? '',
      padding: styles.padding ?? '',
      width: styles.width ?? '',
      border: styles.border ?? '',
      borderRadius: styles['border-radius'] ?? '',
      verticalAlign: styles['vertical-align'] ?? '',
      href: attrs.href ?? '',
      target: attrs.target ?? '_blank',
      src: attrs.src ?? String(selectedComponent.get?.('src') ?? ''),
      alt: attrs.alt ?? '',
    });
  }, [selectedComponent]);

  useEffect(() => {
    let disposed = false;
    let editor: GrapesEditor | null = null;

    async function init() {
      if (!containerRef.current) {
        return;
      }

      try {
        const grapesjsModule = await import('grapesjs');
        if (disposed || !containerRef.current) {
          return;
        }

        const grapesjsLib = (grapesjsModule.default ?? grapesjsModule) as {
          init?: (config: Record<string, unknown>) => unknown;
        };
        if (typeof grapesjsLib.init !== 'function') {
          throw new Error('GrapesJS init function is unavailable');
        }

        const initial = extractDocument(value);
        documentShellRef.current = initial.shell;

        const initialComponents = (() => {
          const body = initial.bodyHtml || STARTER_HTML;
          return initial.css ? `${body}\n<style>\n${initial.css}\n</style>` : body;
        })();

        editor = grapesjsLib.init({
          container: containerRef.current,
          fromElement: false,
          storageManager: false,
          noticeOnUnload: false,
          height: '100%',
          // Email-safe output: keep styles inline on the elements instead of
          // generating classes/rules that many email clients ignore.
          avoidInlineStyle: false,
          forceClass: false,
          panels: { defaults: [] },
          blockManager: { appendTo: `#${targets.blocks}` },
          styleManager: { appendTo: `#${targets.styles}`, sectors: STYLE_SECTORS },
          traitManager: { appendTo: `#${targets.traits}` },
          layerManager: { appendTo: `#${targets.layers}` },
          deviceManager: {
            devices: [
              // No explicit width so GrapesJS does not wrap inline styles in a
              // `@media` query (desktop is simply the full canvas width).
              { id: 'Desktop', name: 'Desktop' },
              { id: 'Mobile', name: 'Mobile', width: '375px', widthMedia: '480px' },
            ],
          },
          assetManager: { autoAdd: true },
          richTextEditor: { actions: RICH_TEXT_ACTIONS },
          plugins: [
            (editorInstance: unknown) => {
              registerEmailImageType(editorInstance as GrapesEditor, (component) => {
                if (disposed) {
                  return;
                }
                imageReplaceTargetRef.current = component;
                setIsImagePickerOpen(true);
              });
              registerEmailCellType(editorInstance as GrapesEditor);
            },
          ],
          components: initialComponents,
        }) as GrapesEditor;

        editorRef.current = editor;

        registerBlocks(editor);

        editor.on('load', () => {
          const frameDoc = editor?.Canvas?.getDocument?.();
          if (frameDoc && !frameDoc.getElementById('html-design-canvas-fixes')) {
            const styleEl = frameDoc.createElement('style');
            styleEl.id = 'html-design-canvas-fixes';
            styleEl.textContent = `
              html, body {
                background: #ffffff !important;
              }
              body {
                margin: 0 !important;
                padding: 24px !important;
                box-sizing: border-box !important;
              }
              .gjs-selected, .gjs-hovered, .gjs-selected-parent {
                opacity: 1 !important;
                filter: none !important;
              }
              .gjs-dashed * { opacity: 1 !important; }
            `;
            frameDoc.head.appendChild(styleEl);
          }
        });

        const emitCurrentValue = () => {
          const currentEditor = editorRef.current;
          if (!currentEditor || !isReadyRef.current) {
            return;
          }

          const { bodyHtml, css } = readEditorOutput(currentEditor);
          const nextValue = buildDocument(documentShellRef.current, bodyHtml, css);

          if (!nextValue || nextValue === lastEmittedValueRef.current) {
            return;
          }

          lastEmittedValueRef.current = nextValue;
          onUserEditRef.current?.();
          onChangeRef.current(nextValue);
        };

        const scheduleEmit = () => {
          if (updateTimerRef.current !== null) {
            clearTimeout(updateTimerRef.current);
          }
          updateTimerRef.current = setTimeout(() => {
            updateTimerRef.current = null;
            emitCurrentValue();
          }, 300);
        };

        editor.on('component:selected', (component) => {
          const selected = (component as GrapesComponent | null) ?? null;
          selectedComponentRef.current = selected;
          setSelectedComponent(selected);
          bumpSelectedComponent((version) => version + 1);
        });

        editor.on('component:deselected', () => {
          const selected = editorRef.current?.getSelected?.() ?? null;
          selectedComponentRef.current = selected;
          setSelectedComponent(selected);
          bumpSelectedComponent((version) => version + 1);
        });

        editor.on('component:update', (component) => {
          if (selectedComponentRef.current && component === selectedComponentRef.current) {
            bumpSelectedComponent((version) => version + 1);
          }
          scheduleEmit();
        });

        ['update', 'component:add', 'component:remove', 'component:drag:end', 'styleUpdate'].forEach(
          (eventName) => editor?.on(eventName, scheduleEmit),
        );

        const initialOutput = readEditorOutput(editor);
        const initialExport = buildDocument(
          documentShellRef.current,
          initialOutput.bodyHtml,
          initialOutput.css,
        );

        window.setTimeout(() => {
          if (disposed) {
            return;
          }
          // Treat the loaded design as the starting point so simply opening the
          // editor does not mark the template as changed.
          lastEmittedValueRef.current = initialExport || value;
          isReadyRef.current = true;
        }, 0);
      } catch (error) {
        console.error('[HtmlTemplateDesignEditor] Failed to initialize editor', error);
      }
    }

    void init();

    return () => {
      disposed = true;
      if (updateTimerRef.current !== null) {
        clearTimeout(updateTimerRef.current);
        updateTimerRef.current = null;
      }
      isReadyRef.current = false;
      if (editorRef.current) {
        editorRef.current.destroy();
        editorRef.current = null;
      }
    };
    // The editor instance lives for as long as the mounted shell is visible.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets.blocks, targets.layers, targets.styles, targets.traits]);

  const handleUndo = () => {
    editorRef.current?.UndoManager?.undo();
  };

  const handleRedo = () => {
    editorRef.current?.UndoManager?.redo();
  };

  const runPreviewToggle = () => {
    setPreviewMode((prev) => !prev);
  };

  const openImagePicker = () => {
    const selected = editorRef.current?.getSelected?.() ?? null;
    const selectedTypeName = String(selected?.get?.('type') ?? '');
    imageReplaceTargetRef.current =
      selected && (selectedTypeName === 'image' || selectedTypeName === 'email-image')
        ? selected
        : null;
    setIsImagePickerOpen(true);
  };

  const handleSelectImage = (imageUrl: string) => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }

    const target = imageReplaceTargetRef.current;
    const currentType = String(target?.get?.('type') ?? '');

    if (target && (currentType === 'image' || currentType === 'email-image')) {
      const attributes = { ...(target.getAttributes?.() ?? {}) };
      target.setAttributes?.({ ...attributes, src: imageUrl });
      target.set?.('src', imageUrl);
      editor.select?.(target);
      selectedComponentRef.current = target;
      setSelectedComponent(target);
      bumpSelectedComponent((version) => version + 1);
      imageReplaceTargetRef.current = null;
      return;
    }

    const imageBlock = blockSection(
      'padding:16px 24px;',
      `<img src="${imageUrl}" alt="" style="display:block;width:100%;max-width:552px;height:auto;border:0;margin:0 auto;" />`,
    );
    const added = editor.addComponents(imageBlock);
    const firstAdded = (added?.[0] as GrapesComponent | undefined) ?? null;
    if (firstAdded) {
      editor.select?.(firstAdded);
      selectedComponentRef.current = firstAdded;
      setSelectedComponent(firstAdded);
      bumpSelectedComponent((version) => version + 1);
    }
    imageReplaceTargetRef.current = null;
  };

  const handleRemoveSelected = () => {
    const editor = editorRef.current;
    const selected =
      (editor?.getSelected?.() ?? null) ?? selectedComponentRef.current ?? selectedComponent;
    if (!editor || !selected) {
      return;
    }
    selected.remove?.();
    selectedComponentRef.current = null;
    setSelectedComponent(null);
  };

  const previewDocument = useMemo(() => buildPreviewSrcDoc(value), [value]);

  const updateSelectedStyleProp = (property: string, value: string) => {
    const component = selectedComponent;
    if (!component) {
      return;
    }
    const current = component.getStyle?.() ?? {};
    const next: Record<string, string> = { ...current };
    const trimmed = value.trim();
    if (trimmed) {
      next[property] = trimmed;
    } else {
      delete next[property];
    }
    try {
      component.setStyle?.(next);
    } catch {
      // no-op: detached component while editing quickly
    }
    bumpSelectedComponent((version) => version + 1);
  };

  const updateSelectedAttributeProp = (key: string, value: string) => {
    const component = selectedComponent;
    if (!component) {
      return;
    }
    const current = component.getAttributes?.() ?? {};
    const next: Record<string, string> = { ...current };
    const trimmed = value.trim();
    if (trimmed) {
      next[key] = trimmed;
    } else {
      delete next[key];
    }
    try {
      component.setAttributes?.(next);
    } catch {
      // no-op: detached component while editing quickly
    }
    bumpSelectedComponent((version) => version + 1);
  };

  const updateSelectedText = (value: string) => {
    const component = selectedComponent;
    if (!component) {
      return;
    }
    const children = getComponentChildren(component);
    const textChild = children.find((child) => String(child.get?.('type') ?? '') === 'text');
    setComponentHtmlContent(textChild ?? component, plainTextToHtml(value));
    bumpSelectedComponent((version) => version + 1);
  };

  const handleSettingStyle = (key: keyof HtmlSettingsFields, property: string, value: string) => {
    setHtmlSettings((prev) => ({ ...prev, [key]: value }));
    updateSelectedStyleProp(property, value);
  };

  const handleSettingAttribute = (key: keyof HtmlSettingsFields, name: string, value: string) => {
    setHtmlSettings((prev) => ({ ...prev, [key]: value }));
    updateSelectedAttributeProp(name, value);
  };

  const handleSettingText = (value: string) => {
    setHtmlSettings((prev) => ({ ...prev, text: value }));
    updateSelectedText(value);
  };

  const handleSettingImageSrc = (value: string) => {
    setHtmlSettings((prev) => ({ ...prev, src: value }));
    const component = selectedComponent;
    if (!component) {
      return;
    }
    updateSelectedAttributeProp('src', value);
    try {
      component.set?.('src', value);
    } catch {
      // no-op
    }
  };

  const settingsInputClass =
    'w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]';
  const settingsLabelClass = 'mb-1 block text-xs font-semibold text-slate-700';

  const renderColorSetting = (
    label: string,
    value: string,
    onChange: (next: string) => void,
  ) => (
    <label className="block">
      <span className={settingsLabelClass}>{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          className="h-8 w-10 shrink-0 cursor-pointer rounded border border-slate-300 bg-white"
          value={toHexColor(value)}
          onChange={(event) => onChange(event.target.value)}
        />
        <input
          type="text"
          className={settingsInputClass}
          placeholder="#111827"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </label>
  );

  const renderComponentSettings = () => {
    if (!selectedComponent) {
      return null;
    }

    const title = isImageSelected
      ? 'Image settings'
      : isButtonElement
        ? 'Button settings'
        : isLinkElement
          ? 'Link settings'
          : isButtonTextElement
            ? 'Button text'
            : isTextElement
              ? 'Text settings'
              : 'Element settings';

    return (
      <div className="space-y-3 rounded-md border border-slate-300 bg-white p-3">
        <div className="text-sm font-semibold text-[#0b6886]">{title}</div>

        {isImageSelected ? (
          <>
            {selectedImageSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={selectedImageSrc}
                alt=""
                className="h-24 w-full rounded border border-slate-200 bg-slate-50 object-contain"
              />
            ) : null}
            <Button type="button" size="sm" className="h-8 w-full" onClick={openImagePicker}>
              <ImagePlus className="h-3.5 w-3.5" />
              Change image
            </Button>
            <label className="block">
              <span className={settingsLabelClass}>Image URL</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="https://example.com/image.jpg"
                value={htmlSettings.src}
                onChange={(event) => handleSettingImageSrc(event.target.value)}
              />
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Alt text</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="Describe the image"
                value={htmlSettings.alt}
                onChange={(event) =>
                  handleSettingAttribute('alt', 'alt', event.target.value)
                }
              />
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Width</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="100%"
                value={htmlSettings.width}
                onChange={(event) =>
                  handleSettingStyle('width', 'width', event.target.value)
                }
              />
            </label>
          </>
        ) : null}

        {isButtonElement || isLinkElement ? (
          <>
            <label className="block">
              <span className={settingsLabelClass}>
                {isButtonElement ? 'Button text' : 'Link text'}
              </span>
              <input
                type="text"
                className={settingsInputClass}
                value={htmlSettings.text}
                onChange={(event) => handleSettingText(event.target.value)}
              />
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Link URL</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="https://example.com"
                value={htmlSettings.href}
                onChange={(event) =>
                  handleSettingAttribute('href', 'href', event.target.value)
                }
              />
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Open in</span>
              <select
                className={settingsInputClass}
                value={htmlSettings.target}
                onChange={(event) =>
                  handleSettingAttribute('target', 'target', event.target.value)
                }
              >
                <option value="_blank">New tab</option>
                <option value="_self">Same tab</option>
              </select>
            </label>
          </>
        ) : null}

        {isButtonElement ? (
          <>
            {renderColorSetting('Background color', htmlSettings.background, (next) =>
              handleSettingStyle('background', 'background-color', next),
            )}
            <label className="block">
              <span className={settingsLabelClass}>Padding</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="12px 28px"
                value={htmlSettings.padding}
                onChange={(event) =>
                  handleSettingStyle('padding', 'padding', event.target.value)
                }
              />
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Corner radius</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="6px"
                value={htmlSettings.borderRadius}
                onChange={(event) =>
                  handleSettingStyle('borderRadius', 'border-radius', event.target.value)
                }
              />
            </label>
          </>
        ) : null}

        {isTextElement && !isButtonTextElement ? (
          <label className="block">
            <span className={settingsLabelClass}>Text</span>
            <textarea
              className={settingsInputClass}
              rows={3}
              value={htmlSettings.text}
              onChange={(event) => handleSettingText(event.target.value)}
            />
          </label>
        ) : null}

        {isTextElement || isButtonTextElement ? (
          <>
            {renderColorSetting('Text color', htmlSettings.textColor, (next) =>
              handleSettingStyle('textColor', 'color', next),
            )}
            <label className="block">
              <span className={settingsLabelClass}>Font size</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="16px"
                value={htmlSettings.fontSize}
                onChange={(event) =>
                  handleSettingStyle('fontSize', 'font-size', event.target.value)
                }
              />
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Font</span>
              <select
                className={settingsInputClass}
                value={htmlSettings.fontFamily}
                onChange={(event) =>
                  handleSettingStyle('fontFamily', 'font-family', event.target.value)
                }
              >
                <option value="">Default</option>
                <option value="Arial, Helvetica, sans-serif">Arial</option>
                <option value="Helvetica, Arial, sans-serif">Helvetica</option>
                <option value="'Trebuchet MS', Helvetica, sans-serif">Trebuchet MS</option>
                <option value="Georgia, serif">Georgia</option>
                <option value="'Times New Roman', Times, serif">Times New Roman</option>
                <option value="Tahoma, Verdana, sans-serif">Tahoma</option>
                <option value="Verdana, Geneva, sans-serif">Verdana</option>
              </select>
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Line height</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="1.6"
                value={htmlSettings.lineHeight}
                onChange={(event) =>
                  handleSettingStyle('lineHeight', 'line-height', event.target.value)
                }
              />
            </label>
          </>
        ) : null}

        {!isImageSelected && !isAnchorElement ? (
          <>
            {renderColorSetting('Background color', htmlSettings.background, (next) =>
              handleSettingStyle('background', 'background-color', next),
            )}
            <label className="block">
              <span className={settingsLabelClass}>Padding</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="16px"
                value={htmlSettings.padding}
                onChange={(event) =>
                  handleSettingStyle('padding', 'padding', event.target.value)
                }
              />
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Width</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="100%"
                value={htmlSettings.width}
                onChange={(event) =>
                  handleSettingStyle('width', 'width', event.target.value)
                }
              />
            </label>
          </>
        ) : null}

        {!isImageSelected && !isAnchorElement ? (
          <>
            <label className="block">
              <span className={settingsLabelClass}>Text align</span>
              <select
                className={settingsInputClass}
                value={htmlSettings.textAlign}
                onChange={(event) =>
                  handleSettingStyle('textAlign', 'text-align', event.target.value)
                }
              >
                <option value="">Default</option>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Border</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="1px solid #d1d5db"
                value={htmlSettings.border}
                onChange={(event) =>
                  handleSettingStyle('border', 'border', event.target.value)
                }
              />
            </label>
            <label className="block">
              <span className={settingsLabelClass}>Corner radius</span>
              <input
                type="text"
                className={settingsInputClass}
                placeholder="6px"
                value={htmlSettings.borderRadius}
                onChange={(event) =>
                  handleSettingStyle('borderRadius', 'border-radius', event.target.value)
                }
              />
            </label>
          </>
        ) : null}

        <div id={targets.traits} />
      </div>
    );
  };

  return (
    <div
      className={cn(
        'html-design-shell flex w-full flex-col overflow-hidden bg-slate-100',
        fullHeight
          ? 'h-full min-h-0 flex-1 rounded-none border-0'
          : 'h-[620px] min-h-[520px] rounded-md border border-slate-300',
      )}
    >
      <div className="mjml-shell__topbar flex items-center justify-between gap-3 border-b border-[#0c5f79] bg-[#064a63] px-4 py-2 text-white">
        <div className="text-sm font-semibold">Drag&amp;Drop Editor</div>
        <div className="flex items-center gap-2">
          {previewMode ? null : (
            <>
              {headerActions ? (
                <div className="mr-2 flex items-center gap-2">{headerActions}</div>
              ) : null}
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1d718d] bg-[#0f5b76] hover:bg-[#0c6784]"
                onClick={handleUndo}
                title="Undo"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1d718d] bg-[#0f5b76] hover:bg-[#0c6784]"
                onClick={handleRedo}
                title="Redo"
              >
                <Redo2 className="h-4 w-4" />
              </button>
              {selectedComponent ? (
                <button
                  type="button"
                  title="Delete selected element"
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[#1d718d] bg-[#0f5b76] px-3 text-xs font-semibold text-white hover:bg-[#0c6784]"
                  onClick={handleRemoveSelected}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              ) : null}
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-[#1d718d] bg-[#0f5b76] px-3 text-xs font-semibold text-white hover:bg-[#0c6784]"
                onClick={openImagePicker}
              >
                <ImagePlus className="h-3.5 w-3.5" />
                {isImageSelected ? 'Change image' : 'Insert image'}
              </button>
              {onSwitchToCode ? (
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[#1d718d] bg-[#0f5b76] px-3 text-xs font-semibold text-white hover:bg-[#0c6784]"
                  onClick={onSwitchToCode}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  Code
                </button>
              ) : null}
            </>
          )}
          <button
            type="button"
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-md border px-3 text-xs font-semibold',
              previewMode
                ? 'border-[#99d9f0] bg-[#cfeef9] text-[#0a4f68]'
                : 'border-[#1d718d] bg-[#0f5b76] text-white hover:bg-[#0c6784]',
            )}
            onClick={runPreviewToggle}
          >
            <Eye className="h-3.5 w-3.5" />
            {previewMode ? 'Back to editor' : 'Preview'}
          </button>
        </div>
      </div>

      {previewMode ? (
        <main className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#dfe3e7] p-4">
          <div className="grid h-full min-h-0 gap-3 lg:grid-cols-[1.4fr_0.7fr]">
            <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-300 bg-white">
              <div className="border-b px-4 py-3 text-sm font-semibold text-slate-700">
                Desktop preview
              </div>
              <iframe
                className="h-full w-full border-0"
                srcDoc={previewDocument}
                title="Desktop preview"
                sandbox=""
              />
            </div>
            <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-300 bg-white">
              <div className="border-b px-4 py-3 text-sm font-semibold text-slate-700">
                Mobile preview
              </div>
              <div className="flex h-full min-h-0 items-center justify-center bg-slate-100 p-3">
                <iframe
                  className="h-full w-full max-w-[375px] border border-slate-200"
                  srcDoc={previewDocument}
                  title="Mobile preview"
                  sandbox=""
                />
              </div>
            </div>
          </div>
        </main>
      ) : null}

      <div
        className={cn(
          'grid h-full min-h-0 flex-1 grid-cols-[108px_minmax(0,1fr)_320px] overflow-hidden',
          previewMode && 'hidden',
        )}
      >
        <aside className="flex h-full min-h-0 flex-col overflow-hidden border-r border-slate-300 bg-[#eef3f6] p-2">
          <div className="rounded-md border border-[#cdd7df] bg-white p-2 text-center text-xs font-semibold text-[#1f4f68]">
            Blocks
          </div>
          <div
            id={targets.blocks}
            className="editor-pane-scroll mt-2 min-h-0 flex-1 overflow-y-auto"
          />
        </aside>

        <main className="relative min-h-0 min-w-0 overflow-hidden bg-[#dfe3e7]">
          <div ref={containerRef} className="h-full w-full" />
        </main>

        <aside className="flex h-full min-h-0 flex-col overflow-hidden border-l border-slate-300 bg-[#f3f6f8]">
          <div className="flex border-b border-slate-300">
            {[
              { key: 'styles', label: 'Styles' },
              { key: 'traits', label: 'Settings' },
              { key: 'layers', label: 'Layers' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={cn(
                  'flex-1 border-r border-slate-300 px-3 py-2 text-xs font-semibold last:border-r-0',
                  activeRightPanel === tab.key
                    ? 'bg-white text-[#0b6886]'
                    : 'bg-[#ecf1f5] text-slate-600 hover:bg-white',
                )}
                onClick={() => setActiveRightPanel(tab.key as 'styles' | 'traits' | 'layers')}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="editor-pane-scroll min-h-0 flex-1 overflow-y-auto p-2">
            <div
              className={cn(activeRightPanel === 'styles' ? 'block' : 'hidden')}
              id={targets.styles}
            />

            <div className={cn('space-y-3', activeRightPanel === 'traits' ? 'block' : 'hidden')}>
              {!selectedComponent ? (
                <div className="rounded-md border border-slate-300 bg-white p-3 text-xs leading-relaxed text-slate-600">
                  Click any element in the design to see its settings here.
                </div>
              ) : (
                renderComponentSettings()
              )}
            </div>

            <div
              className={cn(activeRightPanel === 'layers' ? 'block' : 'hidden')}
              id={targets.layers}
            />
          </div>
        </aside>
      </div>

      <TemplateImagePickerDialog
        open={isImagePickerOpen}
        onOpenChange={(open) => {
          setIsImagePickerOpen(open);
          if (!open) {
            imageReplaceTargetRef.current = null;
          }
        }}
        onSelectImage={(imageUrl) => handleSelectImage(imageUrl)}
      />

      <style jsx global>{`
        .html-design-shell .gjs-editor,
        .html-design-shell .gjs-editor-cont,
        .html-design-shell .gjs-frame-wrapper {
          top: 0 !important;
          height: 100% !important;
        }

        .html-design-shell .gjs-highlighter {
          pointer-events: none !important;
        }

        .html-design-shell .gjs-badge {
          pointer-events: none !important;
        }

        .html-design-shell .gjs-placeholder {
          pointer-events: none !important;
        }

        .html-design-shell .gjs-editor-cont {
          background: transparent !important;
        }

        .html-design-shell .gjs-cv-canvas {
          background: transparent !important;
          width: 100% !important;
          height: 100% !important;
          top: 0 !important;
          left: 0 !important;
          right: 0 !important;
        }

        .html-design-shell .gjs-frame-wrapper {
          width: 100% !important;
          max-width: 100% !important;
          background: transparent !important;
        }

        .html-design-shell .gjs-frame {
          width: 100% !important;
          height: 100% !important;
          background: transparent !important;
        }

        .html-design-shell .editor-pane-scroll {
          scrollbar-width: none;
          -ms-overflow-style: none;
        }

        .html-design-shell .editor-pane-scroll::-webkit-scrollbar {
          width: 0;
          height: 0;
          display: none;
        }

        .html-design-shell .gjs-pn-panels,
        .html-design-shell .gjs-pn-views-container,
        .html-design-shell .gjs-pn-options,
        .html-design-shell .gjs-pn-devices-c,
        .html-design-shell .gjs-pn-views,
        .html-design-shell .gjs-pn-buttons {
          display: none !important;
        }

        .html-design-shell .gjs-blocks-c {
          padding: 0 !important;
        }

        .html-design-shell .gjs-block {
          width: 100% !important;
          min-height: 74px !important;
          margin: 0 0 8px !important;
          border: 1px solid #cdd7df !important;
          border-radius: 8px !important;
          background: #ffffff !important;
          box-shadow: none !important;
        }

        .html-design-shell .gjs-block:hover {
          border-color: #56b7da !important;
          background: #f4fbfe !important;
        }

        .html-design-shell .gjs-block-label {
          color: #31556a !important;
          font-size: 12px !important;
          font-weight: 600 !important;
        }

        .html-design-shell .gjs-sm-sector-title,
        .html-design-shell .gjs-trt-trait__label,
        .html-design-shell .gjs-layer-title {
          color: #334155 !important;
        }

        .html-design-shell .gjs-sm-sector-title,
        .html-design-shell .gjs-sm-label,
        .html-design-shell .gjs-sm-property,
        .html-design-shell .gjs-sm-clear,
        .html-design-shell .gjs-trt-trait,
        .html-design-shell .gjs-trt-trait__label,
        .html-design-shell .gjs-label,
        .html-design-shell .gjs-field,
        .html-design-shell .gjs-field input,
        .html-design-shell .gjs-field select,
        .html-design-shell .gjs-field textarea,
        .html-design-shell .gjs-layer,
        .html-design-shell .gjs-layer-title,
        .html-design-shell .gjs-layer-name {
          color: #111827 !important;
        }

        .html-design-shell .gjs-field input,
        .html-design-shell .gjs-field select,
        .html-design-shell .gjs-field textarea {
          background: #ffffff !important;
          color: #111827 !important;
          -webkit-text-fill-color: #111827 !important;
          opacity: 1 !important;
        }

        .html-design-shell .gjs-field input::placeholder,
        .html-design-shell .gjs-field textarea::placeholder {
          color: #374151 !important;
          opacity: 1 !important;
        }

        .html-design-shell .gjs-field input:disabled,
        .html-design-shell .gjs-field select:disabled,
        .html-design-shell .gjs-field textarea:disabled,
        .html-design-shell .gjs-field input[readonly],
        .html-design-shell .gjs-field textarea[readonly] {
          color: #111827 !important;
          -webkit-text-fill-color: #111827 !important;
          opacity: 1 !important;
        }

        .html-design-shell .gjs-one-bg,
        .html-design-shell .gjs-two-color,
        .html-design-shell .gjs-three-bg,
        .html-design-shell .gjs-four-color {
          background: transparent !important;
          color: inherit !important;
        }

        .html-design-shell .gjs-sm-properties,
        .html-design-shell .gjs-traits-c,
        .html-design-shell .gjs-layers {
          background: #f3f6f8 !important;
        }

        .html-design-shell .gjs-mdl-container {
          background: rgb(15 23 42 / 0.32) !important;
        }

        .html-design-shell .gjs-mdl-dialog {
          width: min(850px, calc(100vw - 48px)) !important;
          border: 1px solid #e2e8f0 !important;
          border-radius: 10px !important;
          background: #ffffff !important;
          color: #111827 !important;
          box-shadow: 0 24px 60px rgb(15 23 42 / 0.24) !important;
          overflow: hidden !important;
        }

        .html-design-shell .gjs-mdl-header {
          display: flex !important;
          align-items: center !important;
          min-height: 48px !important;
          border-bottom: 1px solid #e2e8f0 !important;
          padding: 12px 16px !important;
          background: #ffffff !important;
        }

        .html-design-shell .gjs-mdl-title {
          color: #0f172a !important;
          font-size: 16px !important;
          font-weight: 700 !important;
        }

        .html-design-shell .gjs-mdl-btn-close {
          top: 10px !important;
          right: 14px !important;
          color: #94a3b8 !important;
          opacity: 1 !important;
        }

        .html-design-shell .gjs-mdl-content {
          padding: 16px !important;
        }

        /* Native text toolbar, kept in the same light style as the shell. */
        .html-design-shell .gjs-rte-toolbar {
          border: 1px solid #cbd5e1 !important;
          border-radius: 10px !important;
          background: #f1f5f9 !important;
          box-shadow: 0 4px 24px rgba(0, 0, 0, 0.13), 0 1.5px 6px rgba(0, 0, 0, 0.08) !important;
          padding: 4px 6px !important;
        }

        .html-design-shell .gjs-rte-actionbar {
          display: flex !important;
          flex-wrap: nowrap !important;
          gap: 3px !important;
        }

        .html-design-shell .gjs-rte-action {
          width: auto !important;
          min-width: 30px !important;
          height: 30px !important;
          border: 1px solid #d1d5db !important;
          border-radius: 6px !important;
          background: #ffffff !important;
          color: #0f172a !important;
          font-size: 13px !important;
          line-height: 1 !important;
          padding: 0 8px !important;
        }

        .html-design-shell .gjs-rte-action:hover {
          border-color: #56b7da !important;
          background: #f4fbfe !important;
        }

        /* Drop-down actions (Paragraph, size, font, variables) are just a
           frame for the select, so let the select show the chosen value. */
        .html-design-shell .gjs-rte-action:has(select) {
          min-width: 0 !important;
          border: 0 !important;
          background: transparent !important;
          padding: 0 !important;
        }

        .html-design-shell .gjs-rte-select {
          height: 30px !important;
          width: auto !important;
          min-width: 92px !important;
          max-width: 160px !important;
          border: 1px solid #d1d5db !important;
          border-radius: 6px !important;
          background: #ffffff !important;
          color: #0f172a !important;
          font-size: 12px !important;
          padding: 0 6px !important;
        }

        .html-design-shell .gjs-rte-action[data-rte-separator='true'] {
          min-width: 1px !important;
          width: 1px !important;
          padding: 0 !important;
          border: 0 !important;
          background: transparent !important;
          pointer-events: none !important;
        }

        .html-design-shell .gjs-rte-separator {
          display: inline-block !important;
          width: 1px !important;
          height: 22px !important;
          background: #cbd5e1 !important;
          margin: 4px 2px !important;
        }
      `}</style>
    </div>
  );
}
