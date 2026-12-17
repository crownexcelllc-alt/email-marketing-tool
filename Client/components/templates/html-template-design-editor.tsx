'use client';

import { Eye, ImagePlus, Monitor, Redo2, Smartphone, Undo2 } from 'lucide-react';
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
  onTogglePreview?: () => void;
  fullHeight?: boolean;
}

interface GrapesComponent {
  get: (key: string) => unknown;
  set: (key: string, value: unknown, options?: { silent?: boolean }) => void;
  getAttributes: () => Record<string, string>;
  setAttributes: (attrs: Record<string, string>) => void;
  getStyle?: () => Record<string, string>;
  getEl?: () => HTMLElement | null;
  is?: (type: string) => boolean;
  parent?: () => GrapesComponent | null;
  getId?: () => string;
  remove?: () => void;
  getInnerHTML?: (opts?: Record<string, unknown>) => string;
  toHTML?: () => string;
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
  category: string;
  media: string;
  content: string;
}

function blockIcon(inner: string): string {
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}

const HTML_BLOCKS: HtmlBlockDefinition[] = [
  {
    id: 'email-heading',
    label: 'Heading',
    category: 'content',
    media: blockIcon('<path d="M5 5v14" /><path d="M15 5v14" /><path d="M5 12h10" />'),
    content: blockSection(
      'padding:24px 24px 8px;',
      `<p style="margin:0;${CONTENT_FONT}font-size:26px;line-height:1.3;font-weight:700;color:#111827;">Your heading goes here</p>`,
    ),
  },
  {
    id: 'email-text',
    label: 'Text',
    category: 'content',
    media: blockIcon('<path d="M4 6h16" /><path d="M4 11h16" /><path d="M4 16h10" />'),
    content: blockSection(
      'padding:8px 24px;',
      `<p style="margin:0;${CONTENT_FONT}font-size:15px;line-height:1.6;color:#374151;">Write your message here. Click to edit this text.</p>`,
    ),
  },
  {
    id: 'email-image',
    label: 'Image',
    category: 'content',
    media: blockIcon(
      '<rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.4" /><path d="M4.5 18l4.5-4.5 3.5 3.5 3-3 4 4" />',
    ),
    content: blockSection(
      'padding:16px 24px;',
      `<img src="${PLACEHOLDER_IMAGE_SRC}" alt="" style="display:block;width:100%;max-width:552px;height:auto;border:0;margin:0 auto;" />`,
    ),
  },
  {
    id: 'email-button',
    label: 'Button',
    category: 'content',
    media: blockIcon('<rect x="3" y="8" width="18" height="8" rx="2" /><path d="M8 12h8" />'),
    content: blockSection(
      'padding:16px 24px;text-align:center;',
      `<a href="https://example.com" target="_blank" style="display:inline-block;padding:12px 28px;background-color:#0b6886;border-radius:6px;${CONTENT_FONT}font-size:15px;font-weight:700;text-decoration:none;"><span style="${CONTENT_FONT}font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">Click here</span></a>`,
    ),
  },
  {
    id: 'email-divider',
    label: 'Divider',
    category: 'content',
    media: blockIcon('<path d="M4 12h16" /><path d="M4 7h16" opacity="0.35" /><path d="M4 17h16" opacity="0.35" />'),
    content: blockSection(
      'padding:12px 24px;',
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;"><tbody><tr><td style="border-top:1px solid #d1d5db;height:1px;font-size:1px;line-height:1px;">&nbsp;</td></tr></tbody></table>',
    ),
  },
  {
    id: 'email-spacer',
    label: 'Spacer',
    category: 'content',
    media: blockIcon('<path d="M12 4v16" /><path d="M8 8l4-4 4 4" /><path d="M8 16l4 4 4-4" />'),
    content:
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;"><tbody><tr><td style="height:32px;font-size:32px;line-height:32px;">&nbsp;</td></tr></tbody></table>',
  },
  {
    id: 'email-column',
    label: '1 Column',
    category: 'layout',
    media: blockIcon('<rect x="4" y="4" width="16" height="16" rx="2" />'),
    content: blockSection('padding:16px 24px;vertical-align:top;', '&nbsp;'),
  },
  {
    id: 'email-columns-2',
    label: '2 Columns',
    category: 'layout',
    media: blockIcon(
      '<rect x="3" y="4" width="8" height="16" rx="2" /><rect x="13" y="4" width="8" height="16" rx="2" />',
    ),
    content:
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;"><tbody><tr><td width="50%" style="padding:16px;vertical-align:top;">&nbsp;</td><td width="50%" style="padding:16px;vertical-align:top;">&nbsp;</td></tr></tbody></table>',
  },
  {
    id: 'email-columns-3',
    label: '3 Columns',
    category: 'layout',
    media: blockIcon(
      '<rect x="2" y="4" width="5.5" height="16" rx="1.5" /><rect x="9.25" y="4" width="5.5" height="16" rx="1.5" /><rect x="16.5" y="4" width="5.5" height="16" rx="1.5" />',
    ),
    content:
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;"><tbody><tr><td width="33.33%" style="padding:16px;vertical-align:top;">&nbsp;</td><td width="33.33%" style="padding:16px;vertical-align:top;">&nbsp;</td><td width="33.33%" style="padding:16px;vertical-align:top;">&nbsp;</td></tr></tbody></table>',
  },
];

const BLOCK_CATEGORIES = [
  { id: 'content', label: 'Content', open: true, order: '1' },
  { id: 'layout', label: 'Layout', open: true, order: '2' },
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

const RICH_TEXT_ACTIONS = [
  { name: 'bold', icon: '<b>B</b>', attributes: { title: 'Bold' } },
  { name: 'italic', icon: '<i>I</i>', attributes: { title: 'Italic' } },
  { name: 'underline', icon: '<u>U</u>', attributes: { title: 'Underline' } },
  { name: 'strikeThrough', icon: '<s>S</s>', attributes: { title: 'Strike-through' } },
  { name: 'justifyLeft', icon: '&#8676;', attributes: { title: 'Align left' } },
  { name: 'justifyCenter', icon: '&#8596;', attributes: { title: 'Align center' } },
  { name: 'justifyRight', icon: '&#8677;', attributes: { title: 'Align right' } },
  { name: 'insertUnorderedList', icon: '&#8226; List', attributes: { title: 'Bullet list' } },
  { name: 'insertOrderedList', icon: '1. List', attributes: { title: 'Numbered list' } },
  {
    name: 'insertVariable',
    icon: `<select class="gjs-rte-select"><option value="" selected>Insert variable</option>${RTE_VARIABLES.map(
      (variable) => `<option value="${variable}">${variable}</option>`,
    ).join('')}</select>`,
    event: 'change',
    attributes: { title: 'Insert variable' },
    result: (
      rte: { selection: () => Selection | null; insertHTML: (html: string) => void },
      action?: { btn?: Element | null },
    ) => {
      const selectEl = (action?.btn?.querySelector('select') as HTMLSelectElement | null) ?? null;
      const variable = selectEl?.value ?? '';
      if (!variable) {
        return;
      }
      const selectedText = rte.selection()?.toString() ?? '';
      rte.insertHTML(selectedText ? `${selectedText}${variable}` : variable);
    },
  },
];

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
    const category = BLOCK_CATEGORIES.find((entry) => entry.id === block.category);
    blockManager.add?.(block.id, {
      label: block.label,
      media: block.media,
      content: block.content,
      category: category
        ? { id: category.id, label: category.label, open: category.open, order: category.order }
        : block.category,
      select: true,
    });
  });
}

export function HtmlTemplateDesignEditor({
  value,
  onChange,
  onUserEdit,
  headerActions,
  onSwitchToCode,
  onTogglePreview,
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
  const [device, setDevice] = useState<'Desktop' | 'Mobile'>('Desktop');
  const [isImagePickerOpen, setIsImagePickerOpen] = useState(false);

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

  const handleDeviceChange = (nextDevice: 'Desktop' | 'Mobile') => {
    setDevice(nextDevice);
    editorRef.current?.setDevice?.(nextDevice);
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

  const renderImagePanel = () => (
    <div className="space-y-2 rounded-md border border-zinc-300 bg-white p-3">
      <div className="text-xs font-semibold text-zinc-800">Image</div>
      {selectedImageSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={selectedImageSrc}
          alt=""
          className="h-24 w-full rounded border border-zinc-200 bg-zinc-50 object-contain"
        />
      ) : null}
      <Button type="button" size="sm" className="h-8 w-full" onClick={openImagePicker}>
        <ImagePlus className="h-3.5 w-3.5" />
        Change image
      </Button>
      <p className="text-[11px] leading-relaxed text-zinc-500">
        Pick a picture from the Image Manager. Double-clicking an image in the design opens it too.
      </p>
    </div>
  );

  const editorPane = (
    <div
      className={cn(
        'grid min-h-0 flex-1 gap-0 overflow-hidden border-t border-zinc-300 bg-zinc-50',
        fullHeight
          ? 'grid-cols-[168px_minmax(0,1fr)_300px]'
          : 'grid-cols-[150px_minmax(0,1fr)_260px]',
      )}
    >
      <aside className="flex min-h-0 flex-col overflow-hidden border-r border-zinc-300 bg-zinc-50">
        <div className="border-b border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800">
          Blocks
        </div>
        <p className="border-b border-zinc-200 px-3 py-2 text-[11px] leading-relaxed text-zinc-500">
          Drag a block into the design.
        </p>
        <div id={targets.blocks} className="editor-pane-scroll min-h-0 flex-1 overflow-y-auto p-2" />
      </aside>

      <main className="relative min-h-0 min-w-0 overflow-hidden bg-[#e7ebee]">
        <div ref={containerRef} className="h-full w-full" />
      </main>

      <aside className="flex min-h-0 flex-col overflow-hidden border-l border-zinc-300 bg-zinc-50">
        <div className="flex border-b border-zinc-300 bg-white">
          {[
            { key: 'styles', label: 'Styles' },
            { key: 'traits', label: 'Settings' },
            { key: 'layers', label: 'Layers' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={cn(
                'flex-1 border-r border-zinc-300 px-2 py-2 text-xs font-semibold last:border-r-0',
                activeRightPanel === tab.key
                  ? 'bg-zinc-900 text-white'
                  : 'bg-white text-zinc-600 hover:bg-zinc-100',
              )}
              onClick={() => setActiveRightPanel(tab.key as 'styles' | 'traits' | 'layers')}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="editor-pane-scroll min-h-0 flex-1 overflow-y-auto p-2">
          <div className={cn(activeRightPanel === 'styles' ? 'block' : 'hidden')} id={targets.styles} />

          <div className={cn('space-y-2', activeRightPanel === 'traits' ? 'block' : 'hidden')}>
            {!selectedComponent ? (
              <div className="rounded-md border border-zinc-300 bg-white p-3 text-xs leading-relaxed text-zinc-600">
                Click any element in the design to see its settings. Double-click text to edit the
                wording.
              </div>
            ) : null}

            {isImageSelected ? renderImagePanel() : null}

            {selectedComponent && !isImageSelected ? (
              <div className="rounded-md border border-zinc-300 bg-white p-3 text-xs leading-relaxed text-zinc-600">
                {selectedType === 'text' || selectedType === 'textnode'
                  ? 'Double-click the text in the design to change the wording. Use the Styles tab to change the font, size and colour.'
                  : 'Change the link, spacing or colours of this element with the fields below and the Styles tab.'}
              </div>
            ) : null}

            <div id={targets.traits} />
          </div>

          <div className={cn(activeRightPanel === 'layers' ? 'block' : 'hidden')} id={targets.layers} />
        </div>
      </aside>
    </div>
  );

  return (
    <div
      className={cn(
        'html-design-shell flex w-full flex-col overflow-hidden bg-white text-black',
        fullHeight
          ? 'h-full min-h-0 flex-1 rounded-none border-0'
          : 'h-[620px] min-h-[520px] rounded-md border border-zinc-300',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-300 bg-white px-2 py-1.5">
        <div className="text-xs font-semibold text-zinc-800">Drag &amp; Drop Editor</div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
          {headerActions}
          <button
            type="button"
            title="Undo"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100"
            onClick={handleUndo}
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Redo"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100"
            onClick={handleRedo}
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <div className="inline-flex overflow-hidden rounded-md border border-zinc-300">
            <button
              type="button"
              className={cn(
                'inline-flex h-8 items-center gap-1 px-2.5 text-xs font-semibold',
                device === 'Desktop'
                  ? 'bg-black text-white'
                  : 'bg-white text-zinc-700 hover:bg-zinc-100',
              )}
              onClick={() => handleDeviceChange('Desktop')}
            >
              <Monitor className="h-3.5 w-3.5" />
              Desktop
            </button>
            <button
              type="button"
              className={cn(
                'inline-flex h-8 items-center gap-1 border-l border-zinc-300 px-2.5 text-xs font-semibold',
                device === 'Mobile'
                  ? 'bg-black text-white'
                  : 'bg-white text-zinc-700 hover:bg-zinc-100',
              )}
              onClick={() => handleDeviceChange('Mobile')}
            >
              <Smartphone className="h-3.5 w-3.5" />
              Mobile
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-8 border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100"
            onClick={openImagePicker}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            {isImageSelected ? 'Change Image' : 'Insert Image'}
          </Button>
          {selectedComponent ? (
            <button
              type="button"
              title="Delete selected element"
              className="inline-flex h-8 items-center rounded-md border border-rose-300 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              onClick={handleRemoveSelected}
            >
              Delete
            </button>
          ) : null}
          {onSwitchToCode ? (
            <button
              type="button"
              className="inline-flex h-8 items-center rounded-md border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
              onClick={onSwitchToCode}
            >
              Code
            </button>
          ) : null}
          {onTogglePreview ? (
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
              onClick={onTogglePreview}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview
            </button>
          ) : null}
        </div>
      </div>

      {editorPane}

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
        .html-design-shell .editor-pane-scroll {
          scrollbar-width: thin;
        }

        .html-design-shell .gjs-editor,
        .html-design-shell .gjs-editor-cont,
        .html-design-shell .gjs-frame-wrapper {
          top: 0 !important;
          height: 100% !important;
        }

        .html-design-shell .gjs-editor-cont,
        .html-design-shell .gjs-cv-canvas {
          background: transparent !important;
        }

        .html-design-shell .gjs-cv-canvas {
          width: 100% !important;
          height: 100% !important;
          top: 0 !important;
          left: 0 !important;
          right: 0 !important;
        }

        .html-design-shell .gjs-frame-wrapper,
        .html-design-shell .gjs-frame {
          width: 100% !important;
          max-width: 100% !important;
          background: transparent !important;
        }

        .html-design-shell .gjs-pn-panels,
        .html-design-shell .gjs-pn-views-container,
        .html-design-shell .gjs-pn-options,
        .html-design-shell .gjs-pn-devices-c,
        .html-design-shell .gjs-pn-views,
        .html-design-shell .gjs-pn-buttons {
          display: none !important;
        }

        .html-design-shell .gjs-block-category {
          margin-bottom: 6px !important;
        }

        .html-design-shell .gjs-block-category .gjs-title {
          background: transparent !important;
          border: none !important;
          color: #52525b !important;
          font-size: 10px !important;
          font-weight: 700 !important;
          letter-spacing: 0.06em !important;
          padding: 4px 2px !important;
          text-transform: uppercase !important;
        }

        .html-design-shell .gjs-block-category .gjs-title:hover {
          background: transparent !important;
        }

        .html-design-shell .gjs-blocks-c {
          display: grid !important;
          grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          gap: 6px !important;
          padding: 0 !important;
        }

        .html-design-shell .gjs-block {
          align-items: center !important;
          background: #ffffff !important;
          border: 1px solid #d4d4d8 !important;
          border-radius: 8px !important;
          box-shadow: none !important;
          color: #3f3f46 !important;
          cursor: grab !important;
          display: flex !important;
          flex-direction: column !important;
          gap: 2px !important;
          justify-content: center !important;
          margin: 0 !important;
          min-height: 64px !important;
          min-width: 0 !important;
          padding: 8px 4px !important;
          width: auto !important;
        }

        .html-design-shell .gjs-block:hover {
          background: #f0f9fc !important;
          border-color: #0b6886 !important;
        }

        .html-design-shell .gjs-block-label {
          color: #3f3f46 !important;
          font-size: 11px !important;
          font-weight: 600 !important;
          line-height: 1.2 !important;
        }

        .html-design-shell .gjs-block__media svg {
          height: 20px !important;
          width: 20px !important;
        }

        .html-design-shell .gjs-sm-sector-title,
        .html-design-shell .gjs-trt-trait__label,
        .html-design-shell .gjs-layer-title,
        .html-design-shell .gjs-sm-label,
        .html-design-shell .gjs-sm-property,
        .html-design-shell .gjs-label,
        .html-design-shell .gjs-trt-trait,
        .html-design-shell .gjs-layer,
        .html-design-shell .gjs-layer-name {
          color: #18181b !important;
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
          background: #fafafa !important;
        }

        .html-design-shell .gjs-field,
        .html-design-shell .gjs-field input,
        .html-design-shell .gjs-field select,
        .html-design-shell .gjs-field textarea {
          background: #ffffff !important;
          color: #18181b !important;
          -webkit-text-fill-color: #18181b !important;
          opacity: 1 !important;
        }

        .html-design-shell .gjs-field input::placeholder,
        .html-design-shell .gjs-field textarea::placeholder {
          color: #71717a !important;
          opacity: 1 !important;
        }

        .html-design-shell .gjs-toolbar {
          background: #18181b !important;
          border-radius: 6px !important;
        }

        .html-design-shell .gjs-rte-toolbar {
          background: #18181b !important;
          border-radius: 8px !important;
          border: 1px solid #3f3f46 !important;
          padding: 2px !important;
        }

        .html-design-shell .gjs-rte-action {
          color: #ffffff !important;
          border: none !important;
          padding: 4px 7px !important;
          border-radius: 4px !important;
          font-size: 12px !important;
        }

        .html-design-shell .gjs-rte-action:hover {
          background: #27272a !important;
        }

        .html-design-shell .gjs-rte-select {
          background: #ffffff !important;
          border: none !important;
          border-radius: 4px !important;
          color: #18181b !important;
          font-size: 11px !important;
          height: 26px !important;
          margin: 2px 2px !important;
        }
      `}</style>
    </div>
  );
}
