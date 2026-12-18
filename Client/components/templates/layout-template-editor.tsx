'use client';

import { Eye, Redo2, Undo2 } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import 'grapesjs/dist/css/grapes.min.css';
import { TemplateImagePickerDialog } from '@/components/templates/template-image-picker-dialog';
import { uploadTemplateImage } from '@/lib/api/template-images';
import { renderMjmlTemplate } from '@/lib/api/templates';
import { cn } from '@/lib/utils';

type GrapesAssetUploaderHost = {
  onUploadStart: () => void;
  onUploadResponse: (response: { data: unknown[] }, clb?: (json: unknown) => void) => void;
  onUploadError: (err: unknown) => void;
};

function grapesTemplateImageAssetUpload(
  this: GrapesAssetUploaderHost,
  e: { dataTransfer?: DataTransfer; target?: HTMLInputElement },
  clb?: (json: unknown) => void,
) {
  const files = e.dataTransfer?.files ?? e.target?.files;
  if (!files?.length) {
    return;
  }

  this.onUploadStart();

  return (async () => {
    try {
      const data: Array<{ src: string; name: string; type: string }> = [];
      for (let i = 0; i < files.length; i++) {
        const file = files.item(i);
        if (!file?.type.startsWith('image/')) {
          continue;
        }
        const uploaded = await uploadTemplateImage({ file });
        data.push({
          src: uploaded.publicUrl,
          name: uploaded.originalName,
          type: 'image',
        });
      }

      if (!data.length) {
        toast.error('Only image files can be uploaded to the Image Manager.');
        this.onUploadResponse({ data: [] }, clb);
        return;
      }

      this.onUploadResponse({ data }, clb);
      if (data.length === 1) {
        toast.success('Image saved to Image Manager.');
      } else if (data.length > 1) {
        toast.success(`${data.length} images saved to Image Manager.`);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Image upload failed.';
      toast.error(message);
      this.onUploadError(error);
    }
  })();
}

interface LayoutTemplateEditorProps {
  value: string;
  /** Use this editor shell for regular HTML email templates. */
  contentMode?: 'mjml' | 'html';
  onChange: (value: string) => void;
  designJson?: Record<string, unknown> | null;
  onDesignChange?: (design: Record<string, unknown> | null) => void;
  mjmlValue?: string | null;
  onMjmlChange?: (mjml: string | null) => void;
  onUserEdit?: () => void;
  headerActions?: ReactNode;
  previewHeaderActions?: ReactNode;
  fullHeight?: boolean;
  showHelpText?: boolean;
  previewBlocked?: boolean;
  onPreviewBlocked?: () => void;
}

interface GrapesEditorInstance {
  getHtml: () => string;
  getCss?: (options?: { avoidProtected?: boolean }) => string;
  getWrapper?: () => {
    toHTML?: () => string;
    getInnerHTML?: () => string;
    findType?: (type: string) => unknown[];
  };
  getSelected?: () => unknown;
  getHovered?: () => unknown;
  select?: (component: unknown) => void;
  setComponents: (input: string) => void;
  setStyle?: (input: string) => void;
  setDevice?: (name: string) => void;
  getIcon?: (key: string) => string;
  runCommand?: (id: string, options?: Record<string, unknown>) => unknown;
  on: (eventName: string, callback: (...args: unknown[]) => void) => void;
  off: (eventName: string, callback?: (...args: unknown[]) => void) => void;
  trigger: (eventName: string, ...args: unknown[]) => void;
  destroy: () => void;
  DomComponents?: {
    addType?: (type: string, definition: Record<string, unknown>) => unknown;
    getType?: (type: string) => unknown;
    getComponent?: (el: HTMLElement) => unknown;
  };
  Components?: {
    addType?: (type: string, definition: Record<string, unknown>) => unknown;
  };
  BlockManager?: {
    add?: (id: string, block: Record<string, unknown>) => unknown;
  };
  Commands?: {
    add?: (id: string, command: unknown) => unknown;
    get?: (id: string) => unknown;
  };
  UndoManager?: {
    undo: (all?: boolean) => void;
    redo: (all?: boolean) => void;
  };
  AssetManager?: {
    add?: (asset: string | { src: string }) => unknown;
    close?: () => void;
    /** GrapesJS stores the component passed to `open({ target })` here (e.g. mj-image). */
    assetsVis?: { target?: unknown };
  };
  Modal?: {
    close?: () => void;
  };
  Canvas?: {
    getBody?: () => HTMLBodyElement | null;
    getDocument?: () => Document | null;
    getWindow?: () => Window | null;
    getFrameEl?: () => HTMLIFrameElement | null;
    updateTools?: () => void;
    refresh?: () => void;
  };
}

interface GrapesComponentModel {
  get: (key: string) => unknown;
  set: (key: string, value: unknown, options?: { silent?: boolean }) => void;
  parent?: () => GrapesComponentModel | null;
  getStyle: () => Record<string, string>;
  setStyle: (style: Record<string, string>) => void;
  getAttributes: () => Record<string, string>;
  setAttributes: (attrs: Record<string, string>) => void;
  components?: (components?: unknown, opts?: unknown) => unknown;
  find?: (query: string) => unknown[];
  toHTML?: () => string;
  getEl?: () => HTMLElement | null;
  getId?: () => string;
  getTrait?: (id: string) => unknown;
  getTraits?: () => Array<{ get?: (key: string) => unknown }>;
  addTrait?: (trait: TraitDefinition | TraitDefinition[]) => unknown;
  clone?: () => GrapesComponentModel;
  move?: (destination: GrapesComponentModel, options?: Record<string, unknown>) => GrapesComponentModel;
  remove?: () => GrapesComponentModel;
  destroy?: () => void;
}

interface GrapesComponentCollection {
  indexOf: (component: GrapesComponentModel) => number;
  length?: number;
  forEach?: (callback: (component: GrapesComponentModel) => void) => void;
  add: (component: unknown, options?: { at?: number }) => GrapesComponentModel;
}

type TraitOption = { id: string; label: string };
type TraitDefinition = {
  type?: string;
  name: string;
  label?: string;
  placeholder?: string;
  options?: TraitOption[];
};
type GrapesToolbarItem = {
  label?: string;
  command?: string | ((editor?: GrapesEditorInstance, sender?: unknown) => unknown);
  attributes?: Record<string, string | boolean>;
};
type ImagePickerMode = 'image' | 'section-background';

const DEFAULT_LINK_TARGET = '_self';
const SECTION_LINK_HREF_ATTR = 'data-section-link-href';
const SECTION_LINK_TARGET_ATTR = 'data-section-link-target';
const INHERITED_SECTION_LINK_ATTR = 'data-inherited-section-link';
const IMAGE_TOOLBAR_ACTION_ATTR = 'data-template-image-toolbar-action';
const IMAGE_TOOLBAR_ICON_LINK =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7a5 5 0 0 1 0-10h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/></svg>';
const IMAGE_TOOLBAR_ICON_COPY =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
const IMAGE_TOOLBAR_ICON_DELETE =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
const TOOLBAR_ICON_MOVE_UP =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
const TOOLBAR_ICON_DRAG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/></svg>';

const SECTION_CONTAINER_TYPES = new Set(['mj-section', 'mj-wrapper', 'mj-column', 'mj-hero']);
const BACKGROUND_CAPABLE_TYPES = new Set([
  'mj-section',
  'mj-wrapper',
  'mj-column',
  'mj-hero',
  'mj-body',
]);
const HREF_ATTRIBUTE_TYPES = new Set(['mj-image', 'mj-button', 'mj-navbar-link', 'mj-social-element', 'image', 'link']);
const SECTION_LINK_CHILD_TYPES = new Set(['mj-text', 'mj-image', 'mj-button', 'mj-navbar-link', 'mj-social-element', 'image', 'link', 'text']);
const INLINE_TEXT_EDITABLE_TYPES = new Set([
  'mj-text',
  'mj-button',
  'mj-navbar-link',
  'mj-social-element',
  'text',
  'textnode',
  'link',
]);
const RTE_VARIABLES = [
  // Top-level contact fields
  '{{fullName}}',
  '{{firstName}}',
  '{{lastName}}',
  '{{email}}',
  '{{phone}}',            // "Mobile" field in Add Contact form
  '{{company}}',
  '{{category}}',
  '{{labels}}',
  // Custom fields from Add Contact form
  '{{country}}',
  '{{telephone}}',
  '{{additionalNumber}}',
  '{{designation}}',
  '{{department}}',
  '{{city}}',
  '{{leadSource}}',       // "Source" field in Add Contact form
  // Campaign
  '{{campaign.name}}',
];

type RteExec = {
  exec: (cmd: string, value?: string) => void;
  insertHTML: (html: string) => void;
  selection: () => Selection | null;
};

type LinkDialogSnapshot = {
  rte: RteExec;
  range: Range | null;
  currentHref: string;
  componentId?: string;
  component?: GrapesComponentModel | null;
  selectedText?: string;
  blockText?: string;
  hasSelectedText?: boolean;
};

type BuildRichTextActionsOptions = {
  onOpenLinkDialog: (snapshot: LinkDialogSnapshot) => void;
  prepareSelection: () => Selection | null;
  onCloseToolbar: () => void;
  syncActiveMjTextFromDom?: () => void;
};

function buildRichTextActions(options: BuildRichTextActionsOptions) {

  const getSelectElement = (action: { btn?: Element | null }): HTMLSelectElement | null =>
    (action.btn?.querySelector('select') as HTMLSelectElement | null) ?? null;

  const execAction = (name: string, icon: string, title: string, command = name) => ({
    name,
    icon,
    attributes: { title },
    result: (rte: RteExec) => {
      const selection = options.prepareSelection();
      if (!selection || selection.rangeCount === 0) {
        return;
      }
      rte.exec(command);
    },
  });

  const selectAction = (
    name: string,
    title: string,
    icon: string,
    onChange: (rte: RteExec, value: string) => void,
  ) => ({
    name,
    icon,
    event: 'change',
    attributes: { title },
    result: (rte: RteExec, action: { btn?: Element | null }) => {
      const selection = options.prepareSelection();
      if (!selection || selection.rangeCount === 0) {
        return;
      }
      const selectEl = getSelectElement(action);
      if (!selectEl) {
        return;
      }
      onChange(rte, selectEl.value);
    },
  });

  return [
    selectAction(
      'formatBlock',
      'Text style',
      `<select class="gjs-rte-select gjs-rte-select--format">
        <option value="p">Paragraph</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
        <option value="pre">Preformatted</option>
      </select>`,
      (rte, value) => {
        if (!value) {
          return;
        }
        rte.exec('formatBlock', `<${value}>`);
      },
    ),
    selectAction(
      'fontSize',
      'Font size',
      `<select class="gjs-rte-select gjs-rte-select--size">
        <option value="2">12px</option>
        <option value="3" selected>14px</option>
        <option value="4">16px</option>
        <option value="5">18px</option>
        <option value="6">24px</option>
      </select>`,
      (rte, value) => {
        if (!value) {
          return;
        }
        rte.exec('fontSize', value);
      },
    ),
    execAction('bold', '<b>B</b>', 'Bold'),
    execAction('italic', '<i>I</i>', 'Italic'),
    execAction('underline', '<u>U</u>', 'Underline'),
    execAction('strikeThrough', '<s>S</s>', 'Strike'),
    execAction('justifyLeft', '&#8676;', 'Align left'),
    execAction('justifyCenter', '&#8596;', 'Align center'),
    execAction('justifyRight', '&#8677;', 'Align right'),
    execAction('insertOrderedList', '1. List', 'Number list'),
    execAction('insertUnorderedList', '&#8226; List', 'Bullet list'),
    execAction('outdent', '&#8672;', 'Outdent'),
    execAction('indent', '&#8674;', 'Indent'),
    {
      name: 'createLink',
      icon: '&#128279;',
      attributes: { title: 'Insert link' },
      result: (rte: RteExec) => {
        const selection = options.prepareSelection();
        const range =
          selection && selection.rangeCount > 0
            ? selection.getRangeAt(0).cloneRange()
            : null;
        const currentHref = getAnchorHrefFromRange(range);
        options.onOpenLinkDialog({
          rte,
          range,
          currentHref,
        });
      },
    },
    {
      name: 'unlink',
      icon: '&#128683;',
      attributes: { title: 'Remove link' },
      result: (rte: RteExec) => {
        const selection = options.prepareSelection();
        if (!selection || selection.rangeCount === 0) {
          return;
        }
        rte.exec('unlink');
        options.syncActiveMjTextFromDom?.();
      },
    },
    selectAction(
      'fontName',
      'Font family',
      `<select class="gjs-rte-select gjs-rte-select--font">
        <option value="Arial" selected>Arial</option>
        <option value="Helvetica">Helvetica</option>
        <option value="'Times New Roman'">Times New Roman</option>
        <option value="Georgia">Georgia</option>
        <option value="Tahoma">Tahoma</option>
        <option value="Verdana">Verdana</option>
      </select>`,
      (rte, value) => {
        if (!value) {
          return;
        }
        rte.exec('fontName', value);
      },
    ),
    {
      name: 'closeRte',
      icon: '&#10005;',
      attributes: { title: 'Close' },
      result: () => {
        options.onCloseToolbar();
      },
    },
    selectAction(
      'insertVariable',
      'Insert variable',
      `<select class="gjs-rte-select gjs-rte-select--var">
        <option value="" selected>Variables</option>
        ${RTE_VARIABLES.map((item) => `<option value="${item}">${item}</option>`).join('')}
      </select>`,
      (rte, value) => {
        if (!value) {
          return;
        }
        const selectedText = rte.selection()?.toString() ?? '';
        rte.insertHTML(selectedText ? `${selectedText}${value}` : value);
      },
    ),
  ];
}

function getClosestAnchorElement(node: Node | null): HTMLAnchorElement | null {
  let current: Node | null = node;
  while (current) {
    if (
      current.nodeType === Node.ELEMENT_NODE &&
      (current as Element).tagName.toLowerCase() === 'a'
    ) {
      return current as HTMLAnchorElement;
    }
    current = current.parentNode;
  }
  return null;
}

function getAnchorElementFromRange(range: Range | null): HTMLAnchorElement | null {
  if (!range) {
    return null;
  }

  const startAnchor = getClosestAnchorElement(range.startContainer);
  if (startAnchor) {
    return startAnchor;
  }

  const endAnchor = getClosestAnchorElement(range.endContainer);
  if (endAnchor) {
    return endAnchor;
  }

  const ancestorNode = range.commonAncestorContainer;
  const ancestorElement =
    ancestorNode instanceof Element ? ancestorNode : ancestorNode.parentElement;
  if (!ancestorElement) {
    return null;
  }

  return (ancestorElement.closest('a[href]') as HTMLAnchorElement | null) ??
    (ancestorElement.querySelector('a[href]') as HTMLAnchorElement | null);
}

function getAnchorHrefFromRange(range: Range | null): string {
  const anchor = getAnchorElementFromRange(range);
  const href = anchor?.getAttribute('href')?.trim() ?? '';
  return href;
}

function applyNeutralAnchorStyle(anchor: HTMLAnchorElement): void {
  anchor.style.color = 'inherit';
  anchor.style.textDecoration = 'none';
}

function unwrapAnchorElement(anchor: HTMLAnchorElement): void {
  const parent = anchor.parentNode;
  if (!parent) {
    return;
  }

  while (anchor.firstChild) {
    parent.insertBefore(anchor.firstChild, anchor);
  }
  parent.removeChild(anchor);
}

function applyLinkToRange(range: Range, href: string): HTMLAnchorElement | null {
  const anchorFromRange = getAnchorElementFromRange(range);
  if (anchorFromRange) {
    anchorFromRange.setAttribute('href', href);
    applyNeutralAnchorStyle(anchorFromRange);
    return anchorFromRange;
  }

  if (range.collapsed || !range.toString().trim()) {
    return null;
  }

  const ownerDocument = range.commonAncestorContainer.ownerDocument ?? window.document;
  const anchor = ownerDocument.createElement('a');
  anchor.setAttribute('href', href);
  applyNeutralAnchorStyle(anchor);

  try {
    range.surroundContents(anchor);
  } catch {
    const fragment = range.extractContents();
    anchor.appendChild(fragment);
    range.insertNode(anchor);
  }

  return anchor;
}

function isSectionContainerType(type: string): boolean {
  return SECTION_CONTAINER_TYPES.has(type);
}

function isBackgroundCapableType(type: string): boolean {
  return BACKGROUND_CAPABLE_TYPES.has(type);
}

function supportsHrefAttribute(type: string): boolean {
  return HREF_ATTRIBUTE_TYPES.has(type);
}

function shouldReceiveSectionLink(type: string): boolean {
  return SECTION_LINK_CHILD_TYPES.has(type);
}

function supportsInlineTextEditing(type: string): boolean {
  return INLINE_TEXT_EDITABLE_TYPES.has(type);
}

function isStrictTextComponent(component: GrapesComponentModel | null): boolean {
  if (!component) return false;
  const type = String(component.get?.('type') ?? '');
  return supportsInlineTextEditing(type);
}

function normalizeLinkInput(input: string): string {
  const raw = input.trim().replace(/\s+/g, '');
  if (!raw) {
    return '';
  }

  if (
    raw.startsWith('#') ||
    /^https?:\/\//i.test(raw) ||
    /^mailto:/i.test(raw) ||
    /^tel:/i.test(raw) ||
    /^sms:/i.test(raw) ||
    /^ftp:\/\//i.test(raw)
  ) {
    return raw;
  }

  if (raw.startsWith('//')) {
    return `https:${raw}`;
  }

  if (/^[a-z][a-z0-9+\-.]*:/i.test(raw)) {
    return raw;
  }

  return `https://${raw}`;
}

function normalizeLinkTarget(input: string | null | undefined): string {
  const target = (input ?? '').trim();
  return target || DEFAULT_LINK_TARGET;
}


function collectionToComponents(collection: unknown): GrapesComponentModel[] {
  if (!collection) {
    return [];
  }

  if (Array.isArray(collection)) {
    return collection as GrapesComponentModel[];
  }

  if (
    typeof collection === 'object' &&
    collection !== null &&
    'models' in collection &&
    Array.isArray((collection as { models?: unknown[] }).models)
  ) {
    return (collection as { models: GrapesComponentModel[] }).models;
  }

  if (typeof (collection as { forEach?: unknown }).forEach === 'function') {
    const list: GrapesComponentModel[] = [];
    (collection as { forEach: (callback: (item: unknown) => void) => void }).forEach((item) => {
      list.push(item as GrapesComponentModel);
    });
    return list;
  }

  return [];
}

function getDescendantComponents(component: GrapesComponentModel): GrapesComponentModel[] {
  const children = collectionToComponents(
    component.components?.() ?? component.get?.('components') ?? null,
  );
  const descendants: GrapesComponentModel[] = [];

  for (const child of children) {
    descendants.push(child);
    descendants.push(...getDescendantComponents(child));
  }

  return descendants;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function stripSingleWrapperAnchor(content: string): string {
  const match = content.trim().match(/^<a\b[^>]*>([\s\S]*)<\/a>$/i);
  return match?.[1] ?? content;
}

function stripAllAnchors(content: string): string {
  const source = content.trim();
  if (!source) {
    return '';
  }

  if (typeof window !== 'undefined') {
    const host = window.document.createElement('div');
    host.innerHTML = source;
    host.querySelectorAll('a').forEach((anchor) => {
      const parent = anchor.parentNode;
      if (!parent) {
        return;
      }

      while (anchor.firstChild) {
        parent.insertBefore(anchor.firstChild, anchor);
      }
      parent.removeChild(anchor);
    });
    return host.innerHTML.trim();
  }

  return source.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1').trim();
}

function extractWrapperAnchorDetails(
  content: string,
): { href: string; target: string; inner: string } | null {
  const source = content.trim();
  if (!source) {
    return null;
  }

  const anchorMatch = source.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
  if (!anchorMatch) {
    return null;
  }

  const attrs = anchorMatch[1] ?? '';
  const hrefMatch = attrs.match(/\bhref=(["'])(.*?)\1/i);
  const href = hrefMatch?.[2]?.trim() ?? '';
  if (!href) {
    return null;
  }

  const targetMatch = attrs.match(/\btarget=(["'])(.*?)\1/i);
  return {
    href,
    target: targetMatch?.[2]?.trim() || '_self',
    inner: anchorMatch[2] ?? '',
  };
}

function extractInnerTextHtmlCandidate(content: string): string {
  const trimmed = content.trim();
  if (!trimmed) {
    return '';
  }

  // If already plain/inline html content, keep as-is.
  if (!/<(td|tr|tbody|table)\b/i.test(trimmed)) {
    return trimmed;
  }

  // For compiled email wrappers, parse and keep the full visible content inside the first table cell.
  if (typeof window !== 'undefined') {
    const host = window.document.createElement('div');
    host.innerHTML = trimmed;
    const td = host.querySelector('td');
    const tdInner = td?.innerHTML?.trim() ?? '';
    if (tdInner) {
      return tdInner;
    }
  }

  // Fallback regex extraction for environments where DOM is unavailable.
  const tdMatch = trimmed.match(/<td\b[^>]*>([\s\S]*?)<\/td>/i);
  if (tdMatch?.[1]?.trim()) {
    return tdMatch[1].trim();
  }

  // Fallback to plain text extraction from wrapper markup.
  return htmlToPlainText(trimmed);
}

function getComponentEditableContent(component: GrapesComponentModel | null): string {
  if (!component) {
    return '';
  }

  const el = component.getEl?.();
  if (el) {
    const elementContent = el.innerHTML?.trim() ?? '';
    if (elementContent) {
      return extractInnerTextHtmlCandidate(elementContent);
    }
  }

  const childComponents = collectionToComponents(
    component.components?.() ?? component.get?.('components') ?? null,
  );
  if (childComponents.length) {
    const childHtml = childComponents
      .map((child) => child.toHTML?.() ?? String(child.get?.('content') ?? ''))
      .join('')
      .trim();
    if (childHtml) {
      return extractInnerTextHtmlCandidate(childHtml);
    }
  }

  const rawContent = String(component.get?.('content') ?? '').trim();
  if (rawContent) {
    return extractInnerTextHtmlCandidate(rawContent);
  }

  const serialized = component.toHTML?.().trim() ?? '';
  if (serialized) {
    return extractInnerTextHtmlCandidate(serialized);
  }

  return '';
}

function setComponentHtmlContent(
  component: GrapesComponentModel | null,
  html: string,
  options?: { silent?: boolean },
): void {
  if (!component) {
    return;
  }

  try {
    component.components?.(html, options);
    component.set('content', '', options);
  } catch {
    try {
      component.set('content', html, options);
    } catch {
      // No-op: detached component views can throw during rapid edits.
    }
  }
}

function syncMjTextModelFromRenderedDom(
  component: GrapesComponentModel | null,
  options?: { silent?: boolean },
): void {
  if (!component) {
    return;
  }
  const type = String(component.get?.('type') ?? '');
  if (type !== 'mj-text' && !INLINE_TEXT_EDITABLE_TYPES.has(type)) {
    return;
  }

  const el = component.getEl?.();
  if (!el) {
    return;
  }

  const raw = el.innerHTML?.trim() ?? '';
  if (!raw) {
    return;
  }

  const next = type === 'mj-text' ? extractInnerTextHtmlCandidate(raw) : raw;
  if (!next.trim()) {
    return;
  }

  setComponentHtmlContent(component, next, options);
}

function areEquivalentLinks(
  first: { href: string; target: string },
  second: { href: string; target: string },
): boolean {
  return normalizeLinkInput(first.href) === normalizeLinkInput(second.href) &&
    normalizeLinkTarget(first.target) === normalizeLinkTarget(second.target);
}

function getTextLinkFromAnchor(component: GrapesComponentModel): { href: string; target: string } {
  const anchor = extractWrapperAnchorDetails(getComponentEditableContent(component));
  return {
    href: normalizeLinkInput(anchor?.href ?? ''),
    target: normalizeLinkTarget(anchor?.target),
  };
}

function setTextLinkDataAttributes(
  component: GrapesComponentModel | null,
  next: { href: string; target: string },
): void {
  if (!component) {
    return;
  }
  if (String(component.get?.('type') ?? '') !== 'mj-text') {
    return;
  }

  const nextHref = normalizeLinkInput(next.href);
  const nextTarget = normalizeLinkTarget(next.target);

  const attrs = component.getAttributes?.() ?? {};
  const updatedAttrs = {
    ...attrs,
    'data-text-link-href': nextHref,
    'data-text-link-target': nextTarget,
  };

  try {
    component.setAttributes(updatedAttrs);
  } catch {
    // No-op: detached component views can throw during rapid edits.
  }
}

function getTextLinkStateFromComponent(
  component: GrapesComponentModel | null,
): { href: string; target: string } {
  if (!component) {
    return { href: '', target: DEFAULT_LINK_TARGET };
  }

  const type = String(component.get('type') ?? '');
  if (type !== 'mj-text' && !INLINE_TEXT_EDITABLE_TYPES.has(type)) {
    return { href: '', target: DEFAULT_LINK_TARGET };
  }

  if (type !== 'mj-text') return getTextLinkFromAnchor(component);

  const attrs = component.getAttributes?.() ?? {};
  const hrefFromAttrs = normalizeLinkInput(attrs['data-text-link-href'] ?? '');
  const targetFromAttrs = normalizeLinkTarget(attrs['data-text-link-target']);
  if (hrefFromAttrs) {
    return {
      href: hrefFromAttrs,
      target: targetFromAttrs,
    };
  }

  return getTextLinkFromAnchor(component);
}

function applyTextLinkToComponent(
  component: GrapesComponentModel | null,
  input: { href: string; target?: string },
  options?: { sourceHtml?: string },
): void {
  if (!component) {
    return;
  }

  const href = normalizeLinkInput(input.href);
  const target = normalizeLinkTarget(input.target);
  const currentContent = (options?.sourceHtml ?? getComponentEditableContent(component)).trim();
  const cleanContent = stripAllAnchors(stripSingleWrapperAnchor(currentContent));
  const fallbackText = component.getEl?.()?.textContent?.trim() ?? '';
  const linkableContent = cleanContent.trim() ? cleanContent : plainTextToHtml(fallbackText);

  if (!href) {
    if (cleanContent !== currentContent) {
      setComponentHtmlContent(component, cleanContent);
    }
    try {
      const attrsWithoutLink = { ...(component.getAttributes?.() ?? {}) };
      delete attrsWithoutLink['data-text-link-href'];
      delete attrsWithoutLink['data-text-link-target'];
      component.setAttributes(attrsWithoutLink);
    } catch {
      // No-op: detached component views can throw during rapid edits.
    }
    return;
  }

  // Never overwrite content with an empty anchor.
  if (!linkableContent.trim()) {
    return;
  }

  const wrappedBlockMatch = linkableContent.match(/^<(div|p|span)\b([^>]*)>([\s\S]*)<\/\1>$/i);
  const anchorStyle = 'color:inherit;text-decoration:none;';
  const linkedContent = wrappedBlockMatch
    ? `<${wrappedBlockMatch[1]}${wrappedBlockMatch[2]}><a href="${escapeHtmlAttr(href)}" target="${escapeHtmlAttr(target)}" style="${anchorStyle}">${wrappedBlockMatch[3]}</a></${wrappedBlockMatch[1]}>`
    : `<a href="${escapeHtmlAttr(href)}" target="${escapeHtmlAttr(target)}" style="${anchorStyle}">${linkableContent}</a>`;
  if (linkedContent !== currentContent) {
    setComponentHtmlContent(component, linkedContent);
  }

  setTextLinkDataAttributes(component, { href, target });
}

function migrateLegacyTextLinkAttributes(component: GrapesComponentModel): void {
  if (String(component.get('type') ?? '') !== 'mj-text') {
    return;
  }

  const attrs = component.getAttributes?.() ?? {};
  const legacyHref = normalizeLinkInput(attrs['data-text-link-href'] ?? '');
  if (!legacyHref) {
    return;
  }

  const legacyTarget = normalizeLinkTarget(attrs['data-text-link-target']);
  const anchorLink = getTextLinkFromAnchor(component);
  if (areEquivalentLinks(anchorLink, { href: legacyHref, target: legacyTarget })) {
    return;
  }

  applyTextLinkToComponent(component, {
    href: legacyHref,
    target: legacyTarget,
  });
}

function decodeHtmlEntities(input: string): string {
  if (typeof window === 'undefined') {
    return input
      .replaceAll('&nbsp;', ' ')
      .replaceAll('&amp;', '&')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'");
  }

  const textarea = window.document.createElement('textarea');
  textarea.innerHTML = input;
  return textarea.value.replace(/\u00A0/g, ' ');
}

function htmlToPlainText(input: string): string {
  const withLineBreaks = input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h1|h2|h3|h4|h5|h6)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withLineBreaks).replace(/\n{3,}/g, '\n\n').trim();
}

function plainTextToHtml(input: string): string {
  const escaped = input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
  const withSpaces = escaped
    .replace(/  /g, ' &nbsp;')
    .replace(/^ /g, '&nbsp;')
    .replace(/ $/g, '&nbsp;');
  return withSpaces.replace(/\r?\n/g, '<br>');
}

function pxValue(input: string): string {
  const raw = input.trim();
  if (!raw) {
    return '';
  }
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    return `${raw}px`;
  }
  return raw;
}

function fromCssUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/^url\((['"]?)(.*?)\1\)$/i);
  return match?.[2] ?? trimmed;
}

function getAssetUrlFromElement(assetEl: Element): string {
  const imageEl = assetEl.querySelector('img');
  const imageSrc = imageEl?.getAttribute('src')?.trim();
  if (imageSrc) {
    return imageSrc;
  }

  const dataSrc =
    assetEl.getAttribute('data-src')?.trim() ||
    assetEl.querySelector('[data-src]')?.getAttribute('data-src')?.trim();
  if (dataSrc) {
    return dataSrc;
  }

  const previewEl = assetEl.querySelector('.gjs-am-preview') as HTMLElement | null;
  const backgroundImage =
    previewEl?.style.backgroundImage ||
    (previewEl ? window.getComputedStyle(previewEl).backgroundImage : '');
  return fromCssUrl(backgroundImage).trim();
}

function getMjImageTargetFromAssetManager(editor: GrapesEditorInstance | null): GrapesComponentModel | null {
  const raw = editor?.AssetManager?.assetsVis?.target;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const cmp = raw as GrapesComponentModel;
  if (String(cmp.get('type') ?? '') !== 'mj-image') {
    return null;
  }
  return cmp;
}

function toCssUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return '';
  }
  return `url("${trimmed.replaceAll('"', '\\"')}")`;
}

function normalizeHexColorForPicker(input: string): string | null {
  const raw = input.trim();
  if (!raw.startsWith('#')) {
    return null;
  }

  let hex = raw.slice(1);
  if (hex.length === 3 || hex.length === 4) {
    hex = hex
      .slice(0, 3)
      .split('')
      .map((part) => part + part)
      .join('');
  } else if (hex.length === 8) {
    hex = hex.slice(0, 6);
  }

  if (hex.length !== 6 || !/^[\da-f]+$/i.test(hex)) {
    return null;
  }

  return `#${hex.toLowerCase()}`;
}

function rgbColorToHex(input: string): string | null {
  const match = input.trim().match(/^rgba?\((.*)\)$/i);
  if (!match) {
    return null;
  }

  const values = match[1].split(',').map((value) => value.trim());
  if (values.length < 3) {
    return null;
  }

  const channels = values.slice(0, 3).map((value) => {
    if (value.endsWith('%')) {
      const percent = Number.parseFloat(value.slice(0, -1));
      if (!Number.isFinite(percent)) {
        return null;
      }
      return Math.round(Math.min(100, Math.max(0, percent)) * 2.55);
    }

    const numeric = Number.parseFloat(value);
    if (!Number.isFinite(numeric)) {
      return null;
    }

    return Math.round(Math.min(255, Math.max(0, numeric)));
  });

  if (channels.some((channel) => channel === null)) {
    return null;
  }

  return `#${channels
    .map((channel) => (channel as number).toString(16).padStart(2, '0'))
    .join('')}`;
}

function toColorPickerValue(input: string): string | null {
  const direct = normalizeHexColorForPicker(input) ?? rgbColorToHex(input);
  if (direct) {
    return direct;
  }

  if (typeof window === 'undefined') {
    return null;
  }

  const probe = window.document.createElement('span');
  probe.style.color = '';
  probe.style.color = input.trim();
  if (!probe.style.color) {
    return null;
  }

  return normalizeHexColorForPicker(probe.style.color) ?? rgbColorToHex(probe.style.color);
}

function extractBorderColor(input: string): string {
  const raw = input.trim();
  if (!raw) {
    return '';
  }

  if (typeof window !== 'undefined') {
    const probe = window.document.createElement('span');
    probe.style.border = '';
    probe.style.border = raw;
    if (probe.style.borderColor) {
      return probe.style.borderColor;
    }
  }

  const match = raw.match(/#(?:[\da-f]{3,8})\b|rgba?\([^)]*\)|hsla?\([^)]*\)/i);
  return match?.[0] ?? '';
}

function applyBorderColor(input: string, nextColor: string): string {
  const color = nextColor.trim();
  if (!color) {
    return input;
  }

  const raw = input.trim();
  if (typeof window !== 'undefined') {
    const probe = window.document.createElement('span');
    probe.style.border = '';
    probe.style.border = raw;
    const width = probe.style.borderWidth.trim();
    const style = probe.style.borderStyle.trim();

    if (width || style) {
      return `${width || '1px'} ${style || 'solid'} ${color}`.trim();
    }
  }

  if (!raw) {
    return `1px solid ${color}`;
  }

  const colorMatch = /#(?:[\da-f]{3,8})\b|rgba?\([^)]*\)|hsla?\([^)]*\)/i;
  if (colorMatch.test(raw)) {
    return raw.replace(colorMatch, color);
  }

  return `${raw} ${color}`.trim();
}

interface ColorFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

function ColorField({ label, value, onChange, placeholder = '#000000' }: ColorFieldProps) {
  const pickerValue = useMemo(() => toColorPickerValue(value) ?? '#000000', [value]);

  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-700">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="text"
          className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
        <input
          type="color"
          className="h-9 w-10 cursor-pointer rounded border border-slate-300 bg-white p-1 outline-none focus:border-[#0b6886]"
          value={pickerValue}
          onChange={(event) => onChange(event.target.value)}
          title={`Pick ${label.toLowerCase()}`}
          aria-label={`${label} color picker`}
        />
      </div>
    </label>
  );
}

const STARTER_MJML = `<mjml>
  <mj-body background-color="#f5f5f5">
    <mj-section background-color="#ffffff" padding="24px 20px">
      <mj-column>
        <mj-text font-size="28px" font-weight="700" color="#111827">Main Heading</mj-text>
        <mj-text color="#4b5563" line-height="1.7">
          Add your message here and customize this professional template using drag-and-drop blocks.
        </mj-text>
        <mj-button background-color="#0f766e" color="#ffffff" href="https://example.com">
          Call to Action
        </mj-button>
      </mj-column>
    </mj-section>
  </mj-body>
</mjml>`;

interface HtmlDocumentShell {
  isDocument: boolean;
  headHtml: string;
  htmlAttributes: Record<string, string>;
  bodyAttributes: Record<string, string>;
}

const EMPTY_HTML_SHELL: HtmlDocumentShell = {
  isDocument: false,
  headHtml: '',
  htmlAttributes: {},
  bodyAttributes: {},
};

function getElementAttributes(element: Element | null): Record<string, string> {
  if (!element) return {};
  return Object.fromEntries(Array.from(element.attributes, (attribute) => [attribute.name, attribute.value]));
}

function parseHtmlTemplate(input: string): { shell: HtmlDocumentShell; body: string; css: string } {
  const source = input.trim();
  if (!source) return { shell: EMPTY_HTML_SHELL, body: '', css: '' };
  const isDocument = /<(?:html|body)[\s>]|<!doctype\s+html/i.test(source);

  const doc = new DOMParser().parseFromString(source, 'text/html');
  const styles: string[] = [];
  doc.querySelectorAll('style').forEach((style) => {
    if (style.textContent?.trim()) styles.push(style.textContent.trim());
    style.remove();
  });
  const scripts = isDocument
    ? Array.from(doc.body.querySelectorAll('script'), (script) => script.outerHTML)
    : [];
  if (isDocument) {
    doc.body.querySelectorAll('script').forEach((script) => script.remove());
  }

  // Pasted email fragments can contain styles in their body instead of a full
  // document head. Preserve linked stylesheets too, so the canvas and preview
  // use the same CSS regardless of the input format.
  const stylesheetLinks = Array.from(
    doc.querySelectorAll('link[rel~="stylesheet"][href]'),
    (link) => link.outerHTML,
  );
  const headHtml = isDocument
    ? [doc.head.innerHTML.trim(), ...scripts].filter(Boolean).join('\n')
    : stylesheetLinks.join('\n');

  return {
    shell: {
      isDocument,
      headHtml,
      htmlAttributes: isDocument ? getElementAttributes(doc.documentElement) : {},
      bodyAttributes: isDocument ? getElementAttributes(doc.body) : {},
    },
    body: doc.body.innerHTML.trim(),
    css: styles.join('\n'),
  };
}

function getHtmlStylesheetResources(headHtml: string): Array<Record<string, string>> {
  if (!headHtml.trim()) {
    return [];
  }

  const headDocument = new DOMParser().parseFromString(
    '<!doctype html><html><head>' + headHtml + '</head><body></body></html>',
    'text/html',
  );

  return Array.from(headDocument.head.querySelectorAll('link[rel~="stylesheet"][href]'), (link) =>
    Object.fromEntries(Array.from(link.attributes, (attribute) => [attribute.name, attribute.value])),
  );
}

function applyHtmlCanvasAttributes(element: HTMLElement, attributes: Record<string, string>): void {
  Object.entries(attributes).forEach(([name, value]) => {
    if (/^on/i.test(name)) {
      return;
    }

    if (name.toLowerCase() === 'class') {
      element.classList.add(...value.split(/\s+/).filter(Boolean));
      return;
    }

    element.setAttribute(name, value);
  });
}

function escapeHtmlAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function formatHtmlAttributes(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .map(([name, value]) => ' ' + name + '="' + escapeHtmlAttribute(value) + '"')
    .join('');
}

function serializeHtmlTemplate(shell: HtmlDocumentShell, body: string, css: string): string {
  const styleTag = css.trim() ? '<style>\n' + css.trim() + '\n</style>' : '';
  if (!shell.isDocument) return [shell.headHtml.trim(), body.trim(), styleTag].filter(Boolean).join('\n');

  const head = [
    /<meta[^>]+charset/i.test(shell.headHtml) ? '' : '<meta charset="utf-8" />',
    shell.headHtml.trim(),
    styleTag,
  ].filter(Boolean).join('\n  ');

  return [
    '<!doctype html>',
    '<html' + formatHtmlAttributes(shell.htmlAttributes) + '>',
    '<head>',
    '  ' + head,
    '</head>',
    '<body' + formatHtmlAttributes(shell.bodyAttributes) + '>',
    body.trim(),
    '</body>',
    '</html>',
  ].join('\n');
}

// Use the same SVG artwork as the MJML preset so both modes share the block sidebar.
const EMAIL_BLOCK_ICONS = {
  oneColumn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2 20h20V4H2v16Zm-1 0V4a1 1 0 0 1 1-1h20a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1Z"/></svg>',
  twoColumns: '<svg viewBox="0 0 23 24" aria-hidden="true"><path fill="currentColor" d="M2 20h8V4H2v16Zm-1 0V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1ZM13 20h8V4h-8v16Zm-1 0V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1Z"/></svg>',
  threeColumns: '<svg viewBox="0 0 23 24" aria-hidden="true"><path fill="currentColor" d="M2 20h4V4H2v16Zm-1 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1ZM17 20h4V4h-4v16Zm-1 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1ZM9.5 20h4V4h-4v16Zm-1 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1Z"/></svg>',
  heading: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 4h2v7h10V4h2v16h-2v-7H7v7H5V4Z"/></svg>',
  text: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.5,4L19.66,8.35L18.7,8.61C18.25,7.74 17.79,6.87 17.26,6.43C16.73,6 16.11,6 15.5,6H13V16.5C13,17 13,17.5 13.33,17.75C13.67,18 14.33,18 15,18V19H9V18C9.67,18 10.33,18 10.67,17.75C11,17.5 11,17 11,16.5V6H8.5C7.89,6 7.27,6 6.74,6.43C6.21,6.87 5.75,7.74 5.3,8.61L4.34,8.35L5.5,4H18.5Z"/></svg>',
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21,3H3C2,3 1,4 1,5V19A2,2 0 0,0 3,21H21C22,21 23,20 23,19V5C23,4 22,3 21,3M5,17L8.5,12.5L11,15.5L14.5,11L19,17H5Z"/></svg>',
  button: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 20.5C20 21.3 19.3 22 18.5 22H13C12.6 22 12.3 21.9 12 21.6L8 17.4L8.7 16.6C8.9 16.4 9.2 16.3 9.5 16.3H9.7L12 18V9C12 8.4 12.4 8 13 8S14 8.4 14 9V13.5L15.2 13.6L19.1 15.8C19.6 16 20 16.6 20 17.1V20.5M20 2H4C2.9 2 2 2.9 2 4V12C2 13.1 2.9 14 4 14H8V12H4V4H20V12H18V14H20C21.1 14 22 13.1 22 12V4C22 2.9 21.1 2 20 2Z"/></svg>',
  divider: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21 18H2V20H21V18M19 10V14H4V10H19M20 8H3C2.45 8 2 8.45 2 9V15C2 15.55 2.45 16 3 16H20C20.55 16 21 15.55 21 15V9C21 8.45 20.55 8 20 8M21 4H2V6H21V4Z"/></svg>',
};

function createHtmlEmailColumns(count: 1 | 2 | 3): string {
  const width = count === 3 ? '33.33%' : `${100 / count}%`;
  const columns = Array.from({ length: count }, (_, index) =>
    `<td width="${width}" style="width:${width};padding:16px;vertical-align:top;height:60px;"><p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#374151;">Content ${index + 1}</p></td>`,
  ).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;"><tbody><tr>${columns}</tr></tbody></table>`;
}

const HTML_EMAIL_BLOCKS = [
  {
    id: 'html-section',
    label: 'Section',
    category: 'Layout',
    media: EMAIL_BLOCK_ICONS.oneColumn,
    content: '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;"><tbody><tr><td style="padding:24px;vertical-align:top;min-height:60px;"></td></tr></tbody></table>',
  },
  {
    id: 'html-one-column',
    label: '1 Column',
    category: 'Layout',
    media: EMAIL_BLOCK_ICONS.oneColumn,
    content: createHtmlEmailColumns(1),
  },
  {
    id: 'html-two-columns',
    label: '2 Columns',
    category: 'Layout',
    media: EMAIL_BLOCK_ICONS.twoColumns,
    content: createHtmlEmailColumns(2),
  },
  {
    id: 'html-three-columns',
    label: '3 Columns',
    category: 'Layout',
    media: EMAIL_BLOCK_ICONS.threeColumns,
    content: createHtmlEmailColumns(3),
  },
  {
    id: 'html-heading',
    label: 'Heading',
    category: 'Content',
    media: EMAIL_BLOCK_ICONS.heading,
    content: '<h2 style="margin:0;padding:16px 24px 8px;font-family:Arial,Helvetica,sans-serif;font-size:26px;line-height:1.3;font-weight:700;color:#111827;">Your heading goes here</h2>',
  },
  {
    id: 'html-text',
    label: 'Text',
    category: 'Content',
    media: EMAIL_BLOCK_ICONS.text,
    content: '<p style="margin:0;padding:8px 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#374151;">Write your message here. Double-click to edit the text.</p>',
  },
  {
    id: 'html-image',
    label: 'Image',
    category: 'Content',
    media: EMAIL_BLOCK_ICONS.image,
    content: '<img src="https://placehold.co/600x240?text=Your+image" alt="Your image" style="display:block;width:100%;max-width:552px;height:auto;border:0;margin:0 auto;padding:16px 24px;" />',
  },
  {
    id: 'html-button',
    label: 'Button',
    category: 'Content',
    media: EMAIL_BLOCK_ICONS.button,
    content: '<a href="https://example.com" target="_blank" style="display:inline-block;margin:16px 24px;padding:12px 28px;background-color:#0b6886;border-radius:6px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">Click here</a>',
  },
  {
    id: 'html-divider',
    label: 'Divider',
    category: 'Content',
    media: EMAIL_BLOCK_ICONS.divider,
    content: '<hr style="margin:16px 24px;border:0;border-top:1px solid #d1d5db;" />',
  },
];

function registerHtmlEmailBlocks(editor: GrapesEditorInstance): void {
  HTML_EMAIL_BLOCKS.forEach((block) => {
    editor.BlockManager?.add?.(block.id, {
      label: block.label,
      category: { id: block.category, label: block.category, open: true },
      media: block.media,
      content: block.content,
      select: true,
    });
  });
}

function enableHtmlEmailDropTargets(editor: unknown): void {
  const instance = editor as {
    Components?: { addType?: (type: string, definition: Record<string, unknown>) => unknown };
    DomComponents?: { addType?: (type: string, definition: Record<string, unknown>) => unknown };
  };
  const manager = instance.Components ?? instance.DomComponents;
  ['div', 'cell', 'section', 'article'].forEach((type) => {
    try {
      manager?.addType?.(type, {
        extend: type,
        model: { defaults: { droppable: true, sortable: true } },
      });
    } catch {
      // Keep the editor usable if a GrapesJS preset already registered this type.
    }
  });
}

function ensureMjmlDocument(input: string | null | undefined): string {
  const source = (input ?? '').trim();
  if (!source) {
    return STARTER_MJML;
  }

  if (source.includes('<mjml')) {
    return source;
  }

  return STARTER_MJML;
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

function toMjmlFromEditor(editor: GrapesEditorInstance): string {
  const wrapper = editor.getWrapper?.();
  const raw = wrapper?.toHTML?.() ?? wrapper?.getInnerHTML?.() ?? editor.getHtml();
  const trimmed = raw.trim();

  if (trimmed.includes('<mjml')) {
    return trimmed;
  }

  return `<mjml><mj-body>${trimmed}</mj-body></mjml>`;
}

function getHtmlFromEditor(editor: GrapesEditorInstance): { body: string; css: string } {
  const wrapper = editor.getWrapper?.();
  const raw = wrapper?.getInnerHTML?.() ?? editor.getHtml();
  const body = raw
    .trim()
    .replace(/^<body[^>]*>/i, '')
    .replace(/<\/body>$/i, '')
    .trim();
  return { body, css: editor.getCss?.({ avoidProtected: true }) ?? '' };
}


export function LayoutTemplateEditor({
  value,
  contentMode = 'mjml',
  onChange,
  designJson = null,
  onDesignChange,
  mjmlValue = null,
  onMjmlChange,
  onUserEdit,
  headerActions,
  previewHeaderActions,
  fullHeight = false,
  showHelpText = true,
  previewBlocked = false,
  onPreviewBlocked,
}: LayoutTemplateEditorProps) {
  const isHtmlMode = contentMode === 'html';
  const isHtmlImageComponent = (component: GrapesComponentModel | null): boolean =>
    isHtmlMode && String(component?.getEl?.()?.tagName ?? '').toLowerCase() === 'img';
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<GrapesEditorInstance | null>(null);
  const selectedComponentRef = useRef<GrapesComponentModel | null>(null);
  const hoveredBlockDropTargetRef = useRef<GrapesComponentModel | null>(null);
  const isHtmlBlockDraggingRef = useRef(false);
  const sectionBackgroundTargetRef = useRef<GrapesComponentModel | null>(null);
  const imageReplaceTargetRef = useRef<GrapesComponentModel | null>(null);
  const applyImageManagerSelectionRef = useRef<(imageUrl: string) => void>(() => {});
  const onChangeRef = useRef(onChange);
  const onDesignChangeRef = useRef(onDesignChange);
  const onMjmlChangeRef = useRef(onMjmlChange);
  const onUserEditRef = useRef(onUserEdit);
  const lastForwardedDesignJsonRef = useRef<string | null>(null);
  const lastRteRangeRef = useRef<Range | null>(null);
  const updateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshCanvasRef = useRef<(() => void) | null>(null);
  const lastAppliedCanvasHeightRef = useRef(0);
  const suppressUserUpdateRef = useRef(true);
  const isDraggingRef = useRef(false);
  const isNormalizingRef = useRef(false);
  const syncVersionRef = useRef(0);
  const lastHtmlRef = useRef(value);
  const initialHtmlRef = useRef(value);
  const htmlShellRef = useRef<HtmlDocumentShell>(EMPTY_HTML_SHELL);
  const flushHtmlChangesRef = useRef<() => void>(() => {});
  const initialMjmlRef = useRef(ensureMjmlDocument(mjmlValue));
  const lastEmittedMjmlRef = useRef(initialMjmlRef.current);
  const lastAppliedExternalMjmlRef = useRef(initialMjmlRef.current);
  const [activeRightPanel, setActiveRightPanel] = useState<'styles' | 'traits' | 'layers'>(
    'styles',
  );
  const [previewMode, setPreviewMode] = useState(false);
  const [selectedComponent, setSelectedComponent] = useState<GrapesComponentModel | null>(null);
  const [isImagePickerOpen, setIsImagePickerOpen] = useState(false);
  const [imagePickerMode, setImagePickerMode] = useState<ImagePickerMode>('image');
  const [isTextLinkDialogOpen, setIsTextLinkDialogOpen] = useState(false);
  const isTextLinkDialogOpenRef = useRef(false);
  const [linkDialogUrl, setLinkDialogUrl] = useState('');
  const [linkDialogError, setLinkDialogError] = useState('');
  const [linkDialogMode, setLinkDialogMode] = useState<'text' | 'block'>('text');
  const linkDialogContextRef = useRef<LinkDialogSnapshot | null>(null);
  const linkDialogInputRef = useRef<HTMLInputElement | null>(null);
  const [isImageLinkDialogOpen, setIsImageLinkDialogOpen] = useState(false);
  const [imageLinkDialogUrl, setImageLinkDialogUrl] = useState('');
  const [imageLinkDialogTarget, setImageLinkDialogTarget] = useState(DEFAULT_LINK_TARGET);
  const [imageLinkDialogError, setImageLinkDialogError] = useState('');
  const [imageLinkDialogDetails, setImageLinkDialogDetails] = useState('');
  const imageLinkDialogComponentRef = useRef<GrapesComponentModel | null>(null);
  const imageLinkDialogInputRef = useRef<HTMLInputElement | null>(null);
  const [, forceSelectedComponentRefresh] = useState(0);
  const [activeTextEditValue, setActiveTextEditValue] = useState<string | null>(null);
  const [customRteToolbarPos, setCustomRteToolbarPos] = useState<{ top: number; left: number } | null>(null);
  const [isCustomRteToolbarVisible, setIsCustomRteToolbarVisible] = useState(false);
  const customToolbarRafRef = useRef<number | null>(null);
  const [anyModalActive, setAnyModalActive] = useState(false);
  const isGjsModalOpenRef = useRef(false);

  const shellId = useMemo(() => `mjml-shell-${Math.random().toString(36).slice(2, 10)}`, []);
  const layoutTargets = useMemo(
    () => ({
      blocks: `${shellId}-blocks`,
      styles: `${shellId}-styles`,
      traits: `${shellId}-traits`,
      layers: `${shellId}-layers`,
    }),
    [shellId],
  );

  // ── Custom floating RTE toolbar inline styles ──
  const btnStyle: CSSProperties = {
    minWidth: 0,
    minHeight: 30,
    border: '1px solid #d1d5db',
    borderRadius: 6,
    background: '#ffffff',
    color: '#0f172a',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0 7px',
    cursor: 'pointer',
    fontSize: 13,
    lineHeight: 1,
    whiteSpace: 'nowrap',
    transition: 'border-color 0.15s, background 0.15s',
  };
  const selectStyle: CSSProperties = {
    height: 30,
    minWidth: 0,
    width: 'auto',
    border: '1px solid #d1d5db',
    borderRadius: 6,
    outline: 'none',
    background: '#ffffff',
    color: '#0f172a',
    fontSize: 12,
    padding: '0 4px',
    cursor: 'pointer',
  };
  const separatorStyle: CSSProperties = {
    display: 'inline-block',
    width: 1,
    height: 22,
    background: '#cbd5e1',
    margin: '4px 2px',
    flexShrink: 0,
  };

  const runPreviewToggle = () => {
    if (!previewMode && previewBlocked) {
      onPreviewBlocked?.();
      return;
    }
    // Hide the RTE toolbar when switching to/from preview
    if (!previewMode) {
      setIsCustomRteToolbarVisible(false);
      setCustomRteToolbarPos(null);
      closeTextLinkDialog();
      closeImageLinkDialog();
    }
    setPreviewMode((prev) => !prev);
  };

  const bumpSelectedComponent = () => {
    forceSelectedComponentRefresh((prev) => prev + 1);
  };

  const openImageLinkDialog = (component: GrapesComponentModel | null) => {
    const imageComponent = component;
    if (
      !imageComponent ||
      (String(imageComponent.get?.('type') ?? '') !== 'mj-image' && !isHtmlImageComponent(imageComponent))
    ) {
      setImageLinkDialogError('Select an image first.');
      return;
    }

    const attrs = imageComponent.getAttributes?.() ?? {};
    const parent = imageComponent.parent?.() ?? null;
    const parentIsAnchor = String(parent?.get?.('tagName') ?? parent?.getEl?.()?.tagName ?? '').toLowerCase() === 'a';
    const linkAttrs = parentIsAnchor ? parent?.getAttributes?.() ?? {} : attrs;
    const imageHref = normalizeLinkInput(linkAttrs.href ?? '');
    const imageTarget = normalizeLinkTarget(linkAttrs.target);
    const imageDetails = (attrs.alt ?? '').trim() || (attrs.src ?? '').trim() || 'Selected image';

    closeTextLinkDialog();
    imageLinkDialogComponentRef.current = imageComponent;
    setImageLinkDialogError('');
    setImageLinkDialogUrl(imageHref);
    setImageLinkDialogTarget(imageTarget);
    setImageLinkDialogDetails(imageDetails);
    setIsImageLinkDialogOpen(true);
  };

  const closeImageLinkDialog = () => {
    setIsImageLinkDialogOpen(false);
    setImageLinkDialogUrl('');
    setImageLinkDialogTarget(DEFAULT_LINK_TARGET);
    setImageLinkDialogError('');
    setImageLinkDialogDetails('');
    imageLinkDialogComponentRef.current = null;
  };

  const getComponentToolbar = (component: GrapesComponentModel): GrapesToolbarItem[] => {
    const type = String(component.get?.('type') ?? '');
    const icon = (name: string, fallback: string): string => {
      const fromEditor = editorRef.current?.getIcon?.(name);
      return typeof fromEditor === 'string' && fromEditor.trim() ? fromEditor : fallback;
    };

    const toolbarItems: GrapesToolbarItem[] = [];

    const copyable = component.get('copyable') !== false;
    const removable = component.get('removable') !== false;
    const draggable = component.get('draggable') !== false;

    // 1. Move Up
    if (draggable && component.parent?.()) {
      toolbarItems.push({
        label: icon('move-up', TOOLBAR_ICON_MOVE_UP),
        command: 'move-up',
        attributes: {
          title: 'Move up',
        },
      });
    }

    // 2. Drag & Drop
    if (draggable) {
      toolbarItems.push({
        label: icon('move', TOOLBAR_ICON_DRAG),
        command: 'tlb-move',
        attributes: {
          title: 'Drag element',
        },
      });
    }

    // 3. Link (where applicable)
    if (type === 'mj-image' || type === 'mj-text' || type === 'mj-button' || type === 'mj-navbar-link' || type === 'mj-social-element' || isHtmlImageComponent(component)) {
      toolbarItems.push({
        label: IMAGE_TOOLBAR_ICON_LINK,
        command: () => {
          const selectedNow =
            (editorRef.current?.getSelected?.() as GrapesComponentModel | null) ?? component;
          const currentType = String(selectedNow?.get?.('type') ?? '');
          if (currentType === 'mj-image' || isHtmlImageComponent(selectedNow)) {
            openImageLinkDialog(selectedNow);
          } else {
            openLinkDialog({
              range: null,
              currentHref: '',
              rte: {
                exec: () => {},
                insertHTML: () => {},
                selection: () => null,
              },
            });
          }
        },
        attributes: {
          title: 'Edit link',
          [IMAGE_TOOLBAR_ACTION_ATTR]: 'link',
        },
      });
    }

    // 4. Copy
    if (copyable) {
      toolbarItems.push({
        label: icon('copy', IMAGE_TOOLBAR_ICON_COPY),
        command: 'tlb-clone',
        attributes: {
          title: 'Copy element',
          [IMAGE_TOOLBAR_ACTION_ATTR]: 'copy',
        },
      });
    }

    // 5. Delete
    if (removable) {
      toolbarItems.push({
        label: icon('delete', IMAGE_TOOLBAR_ICON_DELETE),
        command: 'tlb-delete',
        attributes: {
          title: 'Delete element',
          [IMAGE_TOOLBAR_ACTION_ATTR]: 'delete',
        },
      });
    }

    return toolbarItems;
  };

  const isNormalizedComponentToolbar = (toolbar: unknown, component: GrapesComponentModel): boolean => {
    if (!Array.isArray(toolbar)) {
      return false;
    }
    const type = String(component.get?.('type') ?? '');
    const supportsLink = type === 'mj-image' || type === 'mj-text' || type === 'mj-button' || type === 'mj-navbar-link' || type === 'mj-social-element' || isHtmlImageComponent(component);
    const hasLinkButton = toolbar.some(
      (item) => (item as GrapesToolbarItem)?.attributes?.[IMAGE_TOOLBAR_ACTION_ATTR] === 'link',
    );
    
    if (supportsLink && !hasLinkButton) {
      return false;
    }
    
    return toolbar.length >= 3;
  };

  const normalizeComponentInteraction = (component: GrapesComponentModel | null) => {
    if (!component) {
      return;
    }

    const type = String(component.get?.('type') ?? '');
    if (type === 'mj-image') {
      if (component.get('editable') !== false) {
        component.set('editable', false, { silent: true });
      }
    }

    const toolbar = component.get('toolbar');
    if (!isNormalizedComponentToolbar(toolbar, component)) {
      component.set('toolbar', getComponentToolbar(component));
    }
  };

  const normalizeLayoutStructure = (child: GrapesComponentModel) => {
    if (isNormalizingRef.current) {
      return;
    }

    const editor = editorRef.current;
    if (!editor) return;

    // Defer the normalization so GrapesJS completes its synchronous event cycle
    window.setTimeout(() => {
      if (!editorRef.current || isNormalizingRef.current) {
        return;
      }

      isNormalizingRef.current = true;
      try {
        const childType = String(child.get('type') ?? '');
        const parent = child.parent?.() ?? null;
        if (!parent) return;

        const parentType = String(parent.get('type') ?? '');

        // Case 1: Content element dropped directly inside a section/wrapper/hero
        const isContentElement = !['mj-column', 'mj-section', 'mj-wrapper', 'mj-hero', 'mj-body'].includes(childType);
        if (isContentElement && parentType === 'mj-body') {
          const bodyComponents = parent.components?.() as GrapesComponentCollection | null;
          const index = bodyComponents?.indexOf(child) ?? -1;
          if (bodyComponents && index !== -1) {
            const section = bodyComponents.add(
              { type: 'mj-section', components: [{ type: 'mj-column' }] },
              { at: index },
            );
            const column = collectionToComponents(section.components?.()).find(
              (item) => String(item.get?.('type') ?? '') === 'mj-column',
            );
            if (column) {
              if (typeof child.move === 'function') child.move(column, { at: 0 });
              else {
                (column.components?.() as GrapesComponentCollection | null)?.add(child);
              }
              editor.select?.(child);
              editor.Canvas?.refresh?.();
              editor.trigger?.('change:canvasOffset');
            }
          }
          return;
        }

        const requiresColumnParent = ['mj-section', 'mj-wrapper', 'mj-hero'].includes(parentType);

        if (isContentElement && requiresColumnParent) {
          const parentComponents = parent.components?.() as GrapesComponentCollection | null;
          if (parentComponents) {
            const index = parentComponents.indexOf(child);
            if (index !== -1) {
              const newColumn = parentComponents.add({
                type: 'mj-column',
                draggable: true,
                droppable: true,
              }, { at: index });

              if (typeof child.move === 'function') {
                child.move(newColumn, { at: 0 });
                editor.select?.(child);
                editor.Canvas?.refresh?.();
                editor.trigger?.('change:canvasOffset');
              } else {
                const newColComponents = newColumn.components?.() as GrapesComponentCollection | null;
                newColComponents?.add(child);
                editor.select?.(child);
                editor.Canvas?.refresh?.();
                editor.trigger?.('change:canvasOffset');
              }
            }
          }
          return;
        }

        // Case 2: Column dropped inside another column
        if (childType === 'mj-column' && parentType === 'mj-column') {
          const grandparent = parent.parent?.();
          if (grandparent) {
            const gpComponents = grandparent.components?.() as GrapesComponentCollection | null;
            if (gpComponents) {
              const parentIndex = gpComponents.indexOf(parent);
              if (parentIndex !== -1) {
                child.move?.(grandparent, { at: parentIndex + 1 });
                editor.select?.(child);
                editor.Canvas?.refresh?.();
                editor.trigger?.('change:canvasOffset');
              }
            }
          }
          return;
        }

        // Case 3: Section/Hero dropped inside a column
        if ((childType === 'mj-section' || childType === 'mj-hero') && parentType === 'mj-column') {
          const grandparent = parent.parent?.();
          if (grandparent) {
            const greatgrandparent = grandparent.parent?.();
            if (greatgrandparent) {
              const ggComponents = greatgrandparent.components?.() as GrapesComponentCollection | null;
              if (ggComponents) {
                const gpIndex = ggComponents.indexOf(grandparent);
                if (gpIndex !== -1) {
                  child.move?.(greatgrandparent, { at: gpIndex + 1 });
                  editor.select?.(child);
                  editor.Canvas?.refresh?.();
                  editor.trigger?.('change:canvasOffset');
                }
              }
            }
          }
          return;
        }

        // Case 4: Section/Hero dropped inside another Section/Hero
        if ((childType === 'mj-section' || childType === 'mj-hero') && (parentType === 'mj-section' || parentType === 'mj-hero')) {
          const grandparent = parent.parent?.();
          if (grandparent) {
            const gpComponents = grandparent.components?.() as GrapesComponentCollection | null;
            if (gpComponents) {
              const parentIndex = gpComponents.indexOf(parent);
              if (parentIndex !== -1) {
                child.move?.(grandparent, { at: parentIndex + 1 });
                editor.select?.(child);
                editor.Canvas?.refresh?.();
                editor.trigger?.('change:canvasOffset');
              }
            }
          }
          return;
        }
      } finally {
        isNormalizingRef.current = false;
      }
    }, 0);
  };

  const openImageManagerForSelectedImage = () => {
    const editor = editorRef.current;
    const current =
      (editor?.getSelected?.() as GrapesComponentModel | null) ?? selectedComponentRef.current;
    if (!current) {
      return;
    }

    const type = String(current.get?.('type') ?? '');
    if (type !== 'mj-image' && type !== 'mj-social-element' && !isHtmlImageComponent(current)) {
      return;
    }

    normalizeComponentInteraction(current);
    sectionBackgroundTargetRef.current = null;
    setImagePickerMode('image');
    imageReplaceTargetRef.current = current;
    setIsImagePickerOpen(true);
  };

  const openLinkDialog = (snapshot: LinkDialogSnapshot) => {
    const selectedComponent = selectedComponentRef.current;
    const selectedType = String(selectedComponent?.get?.('type') ?? '');
    if (selectedType === 'mj-image') {
      openImageLinkDialog(selectedComponent);
      return;
    }

    const wholeBlockHref =
      selectedComponent &&
      (selectedType === 'mj-text' || (isHtmlMode && INLINE_TEXT_EDITABLE_TYPES.has(selectedType)))
        ? getTextLinkStateFromComponent(selectedComponent).href
        : '';
    const blockText = htmlToPlainText(getComponentEditableContent(selectedComponent));
    const selectedText = snapshot.range?.toString().trim() ?? '';
    const hasSelectedText = Boolean(selectedText);
    const initialHref = snapshot.currentHref || wholeBlockHref;
    const rangeSnapshot = snapshot.range?.cloneRange() ?? lastRteRangeRef.current?.cloneRange() ?? null;

    linkDialogContextRef.current = {
      ...snapshot,
      range: rangeSnapshot,
      currentHref: initialHref,
      component: selectedComponent,
      componentId:
        selectedComponent?.getId?.() ??
        String(selectedComponent?.get?.('id') ?? ''),
      selectedText,
      blockText,
      hasSelectedText,
    };
    setLinkDialogError('');
    setLinkDialogMode(hasSelectedText ? 'text' : 'block');
    setLinkDialogUrl(initialHref);
    closeImageLinkDialog();
    setIsTextLinkDialogOpen(true);
  };

  const closeTextLinkDialog = () => {
    setIsTextLinkDialogOpen(false);
    setLinkDialogUrl('');
    setLinkDialogError('');
    setLinkDialogMode('text');
    linkDialogContextRef.current = null;
  };

  const closeRteToolbar = () => {
    const editor = editorRef.current;
    const frameDoc = editor?.Canvas?.getDocument?.();
    const selection = frameDoc?.getSelection?.();
    if (selection) {
      try {
        selection.removeAllRanges();
      } catch {
        // Ignore cross-document selection issues.
      }
    }

    try {
      editor?.runCommand?.('core:component-exit');
    } catch {
      // Command availability can vary by GrapesJS version.
    }

    // Hide the custom React RTE toolbar
    setIsCustomRteToolbarVisible(false);
    setCustomRteToolbarPos(null);

    // Also force-hide native GrapesJS RTE toolbar as a safety net
    const nativeToolbarEl = document.querySelector('.gjs-rte-toolbar') as HTMLElement | null;
    if (nativeToolbarEl) {
      nativeToolbarEl.style.setProperty('display', 'none', 'important');
    }

    // Deselect the current GrapesJS component so canvas outlines are cleared
    try {
      const currentSelected = editor?.getSelected?.();
      if (currentSelected) {
        editor?.select?.(null);
      }
    } catch {
      // Ignore deselection errors.
    }

    // Reset canvas active tools to clear any lingering overlays
    try {
      editor?.Canvas?.updateTools?.();
    } catch {
      // Ignore canvas update issues.
    }
  };

  const exitRteModeAndHideToolbar = () => {
    const editor = editorRef.current;

    // Hide the custom React RTE toolbar
    setIsCustomRteToolbarVisible(false);
    setCustomRteToolbarPos(null);

    // Also force-hide native GrapesJS RTE toolbar as a safety net
    const nativeToolbarEl = document.querySelector('.gjs-rte-toolbar') as HTMLElement | null;
    if (nativeToolbarEl) {
      nativeToolbarEl.style.setProperty('display', 'none', 'important');
    }

    try {
      editor?.runCommand?.('core:component-exit');
    } catch {
      // Command availability can vary by GrapesJS version.
    }

    const frameDoc = editor?.Canvas?.getDocument?.();
    const selection = frameDoc?.getSelection?.();
    if (selection) {
      try {
        selection.removeAllRanges();
      } catch {
        // Ignore cross-document selection issues.
      }
    }
  };

  const computeCustomToolbarPosition = (): { top: number; left: number } | null => {
    const editor = editorRef.current;
    const selected = selectedComponentRef.current;
    if (!editor || !isStrictTextComponent(selected)) return null;

    const frameEl = editor.Canvas?.getFrameEl?.();
    const el = selected?.getEl?.();
    if (!frameEl || !el) return null;

    const frameRect = frameEl.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();

    const toolbarHeight = 44;
    const gap = 6;
    const minPadY = 8;
    const maxY = window.innerHeight - toolbarHeight - minPadY;

    // Position above the element; if not enough space, position below
    const aboveTop = frameRect.top + elRect.top - toolbarHeight - gap;
    const belowTop = frameRect.top + elRect.top + elRect.height + gap;
    const rawTop = aboveTop >= minPadY ? aboveTop : belowTop;
    const clampedTop = Math.min(Math.max(minPadY, rawTop), maxY);

    // Center horizontally on the element
    const centerX = frameRect.left + elRect.left + elRect.width / 2;
    return { top: clampedTop, left: centerX };
  };

  const updateSelectionCoordinates = () => {
    const editor = editorRef.current;
    if (!editor) return;

    const selected = editor.getSelected?.() as GrapesComponentModel | null;
    const container = containerRef.current;
    if (!container) return;

    if (!selected) {
      container.style.removeProperty('--selected-comp-top');
      container.style.removeProperty('--selected-comp-left');
      container.style.removeProperty('--selected-comp-width');
      container.style.removeProperty('--selected-comp-height');
      return;
    }

    const el = selected.getEl?.();
    if (!el) {
      container.style.removeProperty('--selected-comp-top');
      container.style.removeProperty('--selected-comp-left');
      container.style.removeProperty('--selected-comp-width');
      container.style.removeProperty('--selected-comp-height');
      return;
    }

    const frameEl = editor.Canvas?.getFrameEl?.();
    if (!frameEl) return;

    const rect = el.getBoundingClientRect();
    const iframeRect = frameEl.getBoundingClientRect();

    const toolbarEl = container.querySelector('.gjs-toolbar') as HTMLElement | null;
    const offsetParent = (toolbarEl?.offsetParent as HTMLElement | null)
      ?? (container.querySelector('.gjs-cv-canvas') as HTMLElement | null)
      ?? container;

    const parentRect = offsetParent.getBoundingClientRect();

    const relativeTop = iframeRect.top + rect.top - parentRect.top;
    const relativeLeft = iframeRect.left + rect.left - parentRect.left;

    container.style.setProperty('--selected-comp-top', `${relativeTop}px`);
    container.style.setProperty('--selected-comp-left', `${relativeLeft}px`);
    container.style.setProperty('--selected-comp-width', `${rect.width}px`);
    container.style.setProperty('--selected-comp-height', `${rect.height}px`);
  };

  const updateCustomToolbarPosition = () => {
    if (customToolbarRafRef.current !== null) {
      window.cancelAnimationFrame(customToolbarRafRef.current);
    }
    // Use double-RAF to ensure the browser has fully painted/laid out the iframe content
    // before we read getBoundingClientRect(). A single RAF can read stale geometry
    // immediately after component selection, causing the initial offset bug.
    customToolbarRafRef.current = window.requestAnimationFrame(() => {
      customToolbarRafRef.current = window.requestAnimationFrame(() => {
        customToolbarRafRef.current = null;



        updateSelectionCoordinates();

        const selected = selectedComponentRef.current;
        if (isTextLinkDialogOpenRef.current || !isStrictTextComponent(selected)) {
          setIsCustomRteToolbarVisible(false);
          setCustomRteToolbarPos(null);
          return;
        }
        const pos = computeCustomToolbarPosition();
        if (pos) {
          setCustomRteToolbarPos(pos);
          setIsCustomRteToolbarVisible(true);
        } else {
          setIsCustomRteToolbarVisible(false);
          setCustomRteToolbarPos(null);
        }
      });
    });
  };

  const execRteCommand = (command: string, value?: string) => {
    prepareRteSelection();
    const frameDoc = editorRef.current?.Canvas?.getDocument?.();
    if (frameDoc) {
      frameDoc.execCommand(command, false, value ?? '');
    }
    captureCurrentRteRange();
    syncMjTextModelFromRenderedDom(selectedComponentRef.current, { silent: true });
    bumpSelectedComponent();
  };

  const insertRteHtml = (html: string) => {
    prepareRteSelection();
    const frameDoc = editorRef.current?.Canvas?.getDocument?.();
    if (frameDoc) {
      frameDoc.execCommand('insertHTML', false, html);
    }
    captureCurrentRteRange();
    syncMjTextModelFromRenderedDom(selectedComponentRef.current, { silent: true });
    bumpSelectedComponent();
  };

  const captureCurrentRteRange = () => {
    const frameDoc = editorRef.current?.Canvas?.getDocument?.();
    const frameSelection = frameDoc?.getSelection?.();
    if (!frameSelection || frameSelection.rangeCount === 0) {
      return;
    }
    lastRteRangeRef.current = frameSelection.getRangeAt(0).cloneRange();
  };

  const prepareRteSelection = (): Selection | null => {
    const frameDoc = editorRef.current?.Canvas?.getDocument?.();
    const frameSelection = frameDoc?.getSelection?.();
    const cachedRange = lastRteRangeRef.current;
    if (!frameSelection || !cachedRange) {
      return frameSelection ?? null;
    }

    if (frameSelection.rangeCount === 0 || frameSelection.toString().trim() === '') {
      frameSelection.removeAllRanges();
      frameSelection.addRange(cachedRange.cloneRange());
    }

    return frameSelection;
  };

  const restoreLinkSelection = (): { selection: Selection | null; range: Range } | null => {
    const context = linkDialogContextRef.current;
    if (!context) {
      return null;
    }

    const rangeSnapshot = context.range;
    if (!rangeSnapshot) {
      return null;
    }

    const safeRange = rangeSnapshot.cloneRange();
    const ownerDoc = safeRange.commonAncestorContainer.ownerDocument;
    if (!ownerDoc) {
      return null;
    }

    // Focus can move out of iframe when popup is open.
    // Restore when possible, but still continue with saved range.
    const frameDoc = editorRef.current?.Canvas?.getDocument?.();
    const selection =
      frameDoc?.getSelection?.() ??
      ownerDoc.getSelection?.() ??
      context.rte.selection();

    if (selection) {
      try {
        selection.removeAllRanges();
        selection.addRange(safeRange.cloneRange());
      } catch {
        // Keep going with saved range fallback.
      }
    }

    return {
      selection,
      range:
        selection && selection.rangeCount > 0
          ? selection.getRangeAt(0).cloneRange()
          : safeRange,
    };
  };

  const handleLinkDialogSave = () => {
    const context = linkDialogContextRef.current;
    if (!context) {
      closeTextLinkDialog();
      return;
    }

    const selectedComponent = context.component ?? selectedComponentRef.current;
    const selectedType = String(selectedComponent?.get?.('type') ?? '');
    const normalizedHref = normalizeLinkInput(linkDialogUrl);
    if (!normalizedHref) {
      setLinkDialogError('Enter a valid URL first.');
      return;
    }

    if (linkDialogMode === 'block') {
      if (!selectedComponent || selectedType !== 'mj-text') {
        setLinkDialogError('Whole-block link is available for text blocks only.');
        return;
      }

      applyTextLinkToComponent(selectedComponent, {
        href: normalizedHref,
        target: getTextLinkStateFromComponent(selectedComponent).target,
      });
      keepComponentSelected(selectedComponent);
      refreshCanvasRef.current?.();
      closeTextLinkDialog();
      return;
    }

    const restored = restoreLinkSelection();
    if (!restored) {
      setLinkDialogError('Select text first, or switch to Whole block mode.');
      return;
    }

    const selectedText = restored.range.toString().trim();
    if (!selectedText || restored.range.collapsed) {
      setLinkDialogError('Select text first, or switch to Whole block mode.');
      return;
    }

    const linkedAnchor = applyLinkToRange(restored.range, normalizedHref);
    if (!linkedAnchor) {
      setLinkDialogError('Could not apply link to the current selection.');
      return;
    }

    if (selectedType === 'mj-text' && selectedComponent) {
      syncMjTextModelFromRenderedDom(selectedComponent);
    }

    setLinkDialogError('');
    if (selectedComponent) {
      keepComponentSelected(selectedComponent);
    }
    refreshCanvasRef.current?.();
    closeTextLinkDialog();
  };

  const handleLinkDialogRemove = () => {
    const context = linkDialogContextRef.current;
    if (!context) {
      closeTextLinkDialog();
      return;
    }

    const selectedComponent = context.component ?? selectedComponentRef.current;
    const selectedType = String(selectedComponent?.get?.('type') ?? '');
    if (linkDialogMode === 'block') {
      if (!selectedComponent || selectedType !== 'mj-text') {
        setLinkDialogError('Whole-block link removal is available for text blocks only.');
        return;
      }

      applyTextLinkToComponent(selectedComponent, {
        href: '',
        target: getTextLinkStateFromComponent(selectedComponent).target,
      });
      keepComponentSelected(selectedComponent);
      refreshCanvasRef.current?.();
      closeTextLinkDialog();
      return;
    }

    const restored = restoreLinkSelection();
    if (!restored) {
      setLinkDialogError('Select linked text first, or switch to Whole block mode.');
      return;
    }

    const anchor = getAnchorElementFromRange(restored.range);
    if (anchor) {
      unwrapAnchorElement(anchor);
    } else {
      setLinkDialogError('No link found in the selected text.');
      return;
    }

    if (selectedType === 'mj-text' && selectedComponent) {
      syncMjTextModelFromRenderedDom(selectedComponent);
    }

    setLinkDialogError('');
    if (selectedComponent) {
      keepComponentSelected(selectedComponent);
    }
    refreshCanvasRef.current?.();
    closeTextLinkDialog();
  };

  const handleImageLinkDialogSave = () => {
    const selectedComponent = imageLinkDialogComponentRef.current ?? selectedComponentRef.current;
    if (
      !selectedComponent ||
      (String(selectedComponent.get?.('type') ?? '') !== 'mj-image' && !isHtmlImageComponent(selectedComponent))
    ) {
      setImageLinkDialogError('Select an image first.');
      return;
    }

    const normalizedHref = normalizeLinkInput(imageLinkDialogUrl);
    if (!normalizedHref) {
      setImageLinkDialogError('Enter a valid URL first.');
      return;
    }

    if (isHtmlImageComponent(selectedComponent)) {
      const parent = selectedComponent.parent?.() ?? null;
      const parentIsAnchor = String(parent?.get?.('tagName') ?? parent?.getEl?.()?.tagName ?? '').toLowerCase() === 'a';
      const linkAttributes = { href: normalizedHref, target: normalizeLinkTarget(imageLinkDialogTarget) };
      if (parentIsAnchor && parent) {
        patchComponentAttributes(parent, linkAttributes, [INHERITED_SECTION_LINK_ATTR]);
      } else if (parent) {
        const siblings = parent.components?.() as GrapesComponentCollection | null;
        const index = siblings?.indexOf(selectedComponent) ?? -1;
        if (siblings && index !== -1) {
          const anchor = siblings.add({ tagName: 'a', attributes: linkAttributes }, { at: index });
          selectedComponent.move?.(anchor, { at: 0 });
        }
      }
    } else {
      patchComponentAttributes(
        selectedComponent,
        {
          href: normalizedHref,
          target: normalizeLinkTarget(imageLinkDialogTarget),
        },
        [INHERITED_SECTION_LINK_ATTR],
      );
    }
    keepComponentSelected(selectedComponent);
    refreshCanvasRef.current?.();
    closeImageLinkDialog();
  };

  const handleImageLinkDialogRemove = () => {
    const selectedComponent = imageLinkDialogComponentRef.current ?? selectedComponentRef.current;
    if (
      !selectedComponent ||
      (String(selectedComponent.get?.('type') ?? '') !== 'mj-image' && !isHtmlImageComponent(selectedComponent))
    ) {
      setImageLinkDialogError('Select an image first.');
      return;
    }

    if (isHtmlImageComponent(selectedComponent)) {
      const linkParent = selectedComponent.parent?.() ?? null;
      const parentIsAnchor = String(linkParent?.get?.('tagName') ?? linkParent?.getEl?.()?.tagName ?? '').toLowerCase() === 'a';
      const grandparent = linkParent?.parent?.() ?? null;
      if (parentIsAnchor && linkParent && grandparent) {
        const siblings = grandparent.components?.() as GrapesComponentCollection | null;
        const index = siblings?.indexOf(linkParent) ?? -1;
        if (siblings && index !== -1) {
          selectedComponent.move?.(grandparent, { at: index });
          linkParent.remove?.();
        }
      }
    } else {
      removeHrefFromComponent(selectedComponent);
    }
    keepComponentSelected(selectedComponent);
    refreshCanvasRef.current?.();
    closeImageLinkDialog();
  };

  const emitMjmlChangeSafely = (mjml: string) => {
    try {
      onMjmlChangeRef.current?.(mjml);
    } catch (error) {
      console.error('[LayoutTemplateEditor] onMjmlChange callback failed', error);
    }
  };

  const emitHtmlChangeSafely = (html: string) => {
    try {
      onChangeRef.current(html);
    } catch (error) {
      console.error('[LayoutTemplateEditor] onChange callback failed', error);
    }
  };

  const keepComponentSelected = (component: GrapesComponentModel | null) => {
    setTimeout(() => {
      const editor = editorRef.current;
      if (!editor) {
        return;
      }

      const currentlySelected = editor.getSelected?.() as GrapesComponentModel | null;
      if (currentlySelected) {
        setSelectedComponent(currentlySelected);
        bumpSelectedComponent();
        return;
      }

      if (!component) {
        return;
      }

      editor.select?.(component);
      const selectedAfterRestore = editor.getSelected?.() as GrapesComponentModel | null;
      setSelectedComponent(selectedAfterRestore ?? component);
      bumpSelectedComponent();
    }, 0);
  };

  useEffect(() => {
    selectedComponentRef.current = selectedComponent;
    setActiveTextEditValue(null);
  }, [selectedComponent]);

  const patchComponentAttributes = (
    component: GrapesComponentModel | null,
    updates: Record<string, string>,
    removeKeys: string[] = [],
  ) => {
    if (!component) {
      return;
    }

    const attrs = component.getAttributes?.() ?? {};
    const nextAttrs: Record<string, string> = {
      ...attrs,
      ...updates,
    };

    for (const key of removeKeys) {
      delete nextAttrs[key];
    }

    try {
      component.setAttributes(nextAttrs);
    } catch {
      // No-op: component may be detached while editing quickly.
    }
  };

  const applyHtmlStyles = (component: GrapesComponentModel, updates: Record<string, string>) => {
    const currentStyle = { ...(component.getStyle?.() ?? {}) };
    Object.entries(updates).forEach(([property, value]) => {
      if (!value.trim()) {
        delete currentStyle[property];
      } else {
        currentStyle[property] = value;
      }
    });

    try {
      component.setStyle(currentStyle);
    } catch {
      // The selected component can be detached while editing quickly.
    }

    // Keep the iframe canvas in sync while GrapesJS refreshes its generated CSS.
    const element = component.getEl?.();
    if (element?.style) {
      Object.entries(updates).forEach(([property, value]) => {
        if (value.trim()) {
          element.style.setProperty(property, value);
        } else {
          element.style.removeProperty(property);
        }
      });
    }
  };

  const updateSelectedAttributes = (updates: Record<string, string>, removeKeys: string[] = []) => {
    if (!selectedComponent || !isHtmlMode) {
      patchComponentAttributes(selectedComponent, updates, removeKeys);
      return;
    }

    const styleUpdates: Record<string, string> = {};
    const attributeUpdates: Record<string, string> = {};
    const styleProperties = new Set([
      'color',
      'font-size',
      'font-family',
      'font-weight',
      'line-height',
      'text-align',
      'background-color',
      'padding-top',
      'padding-right',
      'padding-bottom',
      'padding-left',
      'height',
      'width',
      'border-radius',
      'border-color',
      'border',
    ]);

    Object.entries(updates).forEach(([key, value]) => {
      if (key === 'align') {
        if (String(selectedComponent.getEl?.()?.tagName ?? '').toLowerCase() === 'a') {
          // Keep the anchor at its natural size and align it through the
          // containing cell, which is how HTML email layouts position buttons.
          const parent = selectedComponent.parent?.();
          if (parent) applyHtmlStyles(parent, { 'text-align': value });
          styleUpdates.display = 'inline-block';
          styleUpdates.width = String(selectedComponent.getStyle?.().width ?? selectedComponent.getAttributes?.().width ?? '');
          styleUpdates['margin-left'] = '';
          styleUpdates['margin-right'] = '';
        } else {
          styleUpdates['text-align'] = value;
        }
      } else if (key === 'background-url') {
        styleUpdates['background-image'] = value ? 'url("' + value.replaceAll('"', '%22') + '")' : '';
      } else if (styleProperties.has(key)) {
        styleUpdates[key] = value;
      } else {
        attributeUpdates[key] = value;
      }
    });

    applyHtmlStyles(selectedComponent, styleUpdates);
    const styleAttributeNames = Object.keys(updates).filter(
      (key) => key === 'align' || key === 'background-url' || styleProperties.has(key),
    );
    patchComponentAttributes(selectedComponent, attributeUpdates, [...removeKeys, ...styleAttributeNames]);
  };

  const updateSelectedImageAlignment = (alignment: string) => {
    if (!selectedComponent) {
      return;
    }

    if (!isHtmlMode) {
      updateSelectedAttributes({ align: alignment });
      return;
    }

    const horizontalMargins =
      alignment === 'left'
        ? { 'margin-left': '0', 'margin-right': 'auto' }
        : alignment === 'right'
          ? { 'margin-left': 'auto', 'margin-right': '0' }
          : { 'margin-left': 'auto', 'margin-right': 'auto' };

    // Image alignment is controlled by its margins; text-align on an img has no effect.
    patchComponentAttributes(selectedComponent, { align: alignment });
    applyHtmlStyles(selectedComponent, { display: 'block', ...horizontalMargins });
  };

  const updateSelectedLinkAttribute = (
    key: 'href' | 'target',
    value: string,
    component: GrapesComponentModel | null = selectedComponent,
  ) => {
    if (!component) {
      return;
    }

    const nextValue = key === 'href' ? normalizeLinkInput(value) : value.trim();

    patchComponentAttributes(component, { [key]: nextValue }, [INHERITED_SECTION_LINK_ATTR]);
  };

  const applyHrefToComponent = (
    component: GrapesComponentModel,
    input: { href: string; target?: string },
    inherited: boolean,
  ) => {
    const type = String(component.get('type') ?? '');
    const href = normalizeLinkInput(input.href);
    const target = normalizeLinkTarget(input.target);
    const attrs = component.getAttributes?.() ?? {};

    if (type === 'mj-text') {
      applyTextLinkToComponent(component, { href, target });
      patchComponentAttributes(
        component,
        inherited ? { [INHERITED_SECTION_LINK_ATTR]: 'true' } : {},
        inherited ? [] : [INHERITED_SECTION_LINK_ATTR],
      );
      return;
    }

    if (!supportsHrefAttribute(type)) {
      return;
    }

    const resolvedTarget = inherited ? target : attrs.target?.trim() || target;

    patchComponentAttributes(
      component,
      {
        href,
        target: resolvedTarget,
        ...(inherited ? { [INHERITED_SECTION_LINK_ATTR]: 'true' } : {}),
      },
      inherited ? [] : [INHERITED_SECTION_LINK_ATTR],
    );
  };

  const removeHrefFromComponent = (component: GrapesComponentModel) => {
    const type = String(component.get('type') ?? '');
    if (type === 'mj-text') {
      applyTextLinkToComponent(component, { href: '', target: DEFAULT_LINK_TARGET });
      patchComponentAttributes(component, {}, [INHERITED_SECTION_LINK_ATTR]);
      return;
    }

    if (!supportsHrefAttribute(type)) {
      patchComponentAttributes(component, {}, [INHERITED_SECTION_LINK_ATTR]);
      return;
    }

    patchComponentAttributes(component, {}, ['href', 'target', INHERITED_SECTION_LINK_ATTR]);
  };

  const componentHasExplicitLink = (component: GrapesComponentModel): boolean => {
    const type = String(component.get('type') ?? '');
    const attrs = component.getAttributes?.() ?? {};
    if (type === 'mj-text') {
      const attrLink = normalizeLinkInput(attrs['data-text-link-href'] ?? '');
      if (attrLink) {
        return true;
      }
      return Boolean(extractWrapperAnchorDetails(getComponentEditableContent(component))?.href);
    }

    if (!supportsHrefAttribute(type)) {
      return false;
    }

    return Boolean(attrs.href?.trim());
  };

  const applySectionLinkToComponent = (
    component: GrapesComponentModel,
    input: { href: string; target?: string },
  ) => {
    const sectionHref = normalizeLinkInput(input.href);
    const sectionTarget = normalizeLinkTarget(input.target);

    patchComponentAttributes(
      component,
      sectionHref
        ? {
            [SECTION_LINK_HREF_ATTR]: sectionHref,
            [SECTION_LINK_TARGET_ATTR]: sectionTarget,
          }
        : {},
      sectionHref ? [] : [SECTION_LINK_HREF_ATTR, SECTION_LINK_TARGET_ATTR],
    );

    const descendants = getDescendantComponents(component);
    for (const child of descendants) {
      const childType = String(child.get('type') ?? '');
      if (!shouldReceiveSectionLink(childType)) {
        continue;
      }

      const childAttrs = child.getAttributes?.() ?? {};
      const inherited = childAttrs[INHERITED_SECTION_LINK_ATTR] === 'true';

      if (!sectionHref) {
        if (inherited) {
          removeHrefFromComponent(child);
        }
        continue;
      }

      if (inherited || !componentHasExplicitLink(child)) {
        applyHrefToComponent(
          child,
          {
            href: sectionHref,
            target: sectionTarget,
          },
          true,
        );
      }
    }
  };

  const applyImageManagerSelection = (imageUrl: string) => {
    const editor = editorRef.current;
    if (!editor) return;

    const fallbackSelected =
      (editor.getSelected?.() as GrapesComponentModel | null) ?? selectedComponentRef.current;
    const assetModalMjImage = getMjImageTargetFromAssetManager(editor);
    const resolvedForImage =
      imagePickerMode !== 'section-background'
        ? imageReplaceTargetRef.current ?? assetModalMjImage ?? fallbackSelected
        : fallbackSelected;

    editor.AssetManager?.add?.({ src: imageUrl });

    if (imagePickerMode === 'section-background') {
      const sectionComponent = sectionBackgroundTargetRef.current ?? fallbackSelected;
      if (sectionComponent) {
        patchComponentAttributes(sectionComponent, {
          'background-url': imageUrl,
        });
        // Also set on model for reactivity
        sectionComponent.set('background-url', imageUrl);
        
        editor.select?.(sectionComponent);
        setSelectedComponent(sectionComponent);
        bumpSelectedComponent();
        keepComponentSelected(sectionComponent);
      }
      sectionBackgroundTargetRef.current = null;
      setImagePickerMode('image');
    } else {
      const type = String(resolvedForImage?.get?.('type') ?? '');
      const imageComponent =
        resolvedForImage && (type === 'mj-image' || type === 'mj-social-element' || isHtmlImageComponent(resolvedForImage))
          ? resolvedForImage
          : null;
          
      if (imageComponent) {
        patchComponentAttributes(imageComponent, {
          src: imageUrl,
        });
        // Ensure GrapesJS model reflects the change immediately
        imageComponent.set('src', imageUrl);
        
        editor.select?.(imageComponent);
        setSelectedComponent(imageComponent);
        bumpSelectedComponent();
        keepComponentSelected(imageComponent);
      }
    }

    imageReplaceTargetRef.current = null;

    editor.AssetManager?.close?.();
    editor.Modal?.close?.();
    setIsImagePickerOpen(false);
    
    // Force a full refresh of the editor state and canvas
    setTimeout(() => {
      refreshCanvasRef.current?.();
      editor.trigger('change:canvasOffset');
    }, 0);
  };
  applyImageManagerSelectionRef.current = applyImageManagerSelection;

  const updateSelectedStyle = (updates: Record<string, string>) => {
    if (!selectedComponent) {
      return;
    }
    if (isHtmlMode) {
      applyHtmlStyles(selectedComponent, updates);
      return;
    }
    const current = selectedComponent.getStyle?.() ?? {};
    try {
      selectedComponent.setStyle({
        ...current,
        ...updates,
      });
    } catch {
      // No-op: component may be detached while editing quickly.
    }
  };

  const openSectionBackgroundImagePicker = () => {
    if (!selectedComponent) {
      return;
    }
    imageReplaceTargetRef.current = null;
    sectionBackgroundTargetRef.current = selectedComponent;
    setImagePickerMode('section-background');
    setIsImagePickerOpen(true);
  };

  const ensureComponentTraits = (component: unknown) => {
    const cmp = component as {
      get?: (key: string) => unknown;
      getTraits?: () => Array<{ get?: (key: string) => unknown }>;
      addTrait?: (trait: TraitDefinition | TraitDefinition[]) => unknown;
      getAttributes?: () => Record<string, string>;
      setAttributes?: (attrs: Record<string, string>) => void;
      getTrait?: (name: string) => unknown;
    } | null;
    if (!cmp) {
      return;
    }

    const existingNames = new Set(
      (cmp.getTraits?.() ?? [])
        .map((trait) => String(trait?.get?.('name') ?? '').trim())
        .filter(Boolean),
    );
    const addTraits = (traits: TraitDefinition[]) => {
      const missing = traits.filter((trait) => !existingNames.has(trait.name));
      if (missing.length > 0) {
        cmp.addTrait?.(missing);
      }
    };

    const type = String(cmp.get?.('type') ?? '');
    if (type === 'mj-image') {
      normalizeComponentInteraction(cmp as unknown as GrapesComponentModel);
      addTraits([
        { type: 'text', name: 'href', label: 'Image Link', placeholder: 'https://example.com' },
        {
          type: 'select',
          name: 'target',
          label: 'Link Target',
          options: [
            { id: DEFAULT_LINK_TARGET, label: 'Same tab' },
            { id: '_blank', label: 'New tab' },
          ],
        },
        { type: 'text', name: 'alt', label: 'Alt Text', placeholder: 'Describe image' },
        { type: 'text', name: 'title', label: 'Image Title', placeholder: 'Optional title' },
      ]);
      return;
    }

    if (type === 'mj-button') {
      addTraits([
        { type: 'text', name: 'href', label: 'Button Link', placeholder: 'https://example.com' },
        {
          type: 'select',
          name: 'target',
          label: 'Link Target',
          options: [
            { id: DEFAULT_LINK_TARGET, label: 'Same tab' },
            { id: '_blank', label: 'New tab' },
          ],
        },
        { type: 'text', name: 'title', label: 'Button Title', placeholder: 'Optional title' },
      ]);
      return;
    }

    if (type === 'mj-text') {
      migrateLegacyTextLinkAttributes(cmp as unknown as GrapesComponentModel);
      return;
    }

    if (type === 'mj-navbar-link' || type === 'mj-social-element') {
      addTraits([
        { type: 'text', name: 'href', label: 'Link URL', placeholder: 'https://example.com' },
        {
          type: 'select',
          name: 'target',
          label: 'Link Target',
          options: [
            { id: DEFAULT_LINK_TARGET, label: 'Same tab' },
            { id: '_blank', label: 'New tab' },
          ],
        },
      ]);
    }
  };

  // Close all toolbars and dialogs when the user navigates to a different page
  useEffect(() => {
    setIsCustomRteToolbarVisible(false);
    setCustomRteToolbarPos(null);
    setIsTextLinkDialogOpen(false);
    setIsImageLinkDialogOpen(false);
    linkDialogContextRef.current = null;
    imageLinkDialogComponentRef.current = null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onDesignChangeRef.current = onDesignChange;
  }, [onDesignChange]);

  useEffect(() => {
    onMjmlChangeRef.current = onMjmlChange;
  }, [onMjmlChange]);

  useEffect(() => {
    onUserEditRef.current = onUserEdit;
  }, [onUserEdit]);

  useEffect(() => {
    isTextLinkDialogOpenRef.current = isTextLinkDialogOpen;
    if (!isTextLinkDialogOpen) {
      updateCustomToolbarPosition();
      return;
    }

    setIsCustomRteToolbarVisible(false);
    setCustomRteToolbarPos(null);

    const timer = window.setTimeout(() => {
      linkDialogInputRef.current?.focus();
      linkDialogInputRef.current?.select();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isTextLinkDialogOpen]);

  useEffect(() => {
    if (!isImageLinkDialogOpen) {
      return;
    }

    const timer = window.setTimeout(() => {
      imageLinkDialogInputRef.current?.focus();
      imageLinkDialogInputRef.current?.select();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isImageLinkDialogOpen]);

  useEffect(() => {
    if (!designJson) {
      lastForwardedDesignJsonRef.current = null;
      return;
    }

    let serialized: string;
    try {
      serialized = JSON.stringify(designJson);
    } catch {
      // Fallback for non-serializable values: avoid infinite loops by skipping re-emit.
      return;
    }

    if (lastForwardedDesignJsonRef.current === serialized) {
      return;
    }

    lastForwardedDesignJsonRef.current = serialized;
    onDesignChangeRef.current?.(designJson);
  }, [designJson]);

  // Monitor any modal activity to automatically hide toolbars and outlines.
  useEffect(() => {
    const checkIfModalIsActive = (): boolean => {
      // 1. Local React states
      if (isImagePickerOpen || isTextLinkDialogOpen || isImageLinkDialogOpen) {
        return true;
      }

      // 2. Radix Dialog portals, Shadcn Dialogs, standard ARIA dialogs
      const radixDialog = document.querySelector('[role="dialog"], [data-radix-portal]');
      if (radixDialog) {
        return true;
      }

      // 3. GrapesJS native modal container
      const gjsModal = document.querySelector('.gjs-mdl-container');
      if (gjsModal) {
        const display = window.getComputedStyle(gjsModal).display;
        if (display !== 'none') {
          return true;
        }
      }

      // 4. GrapesJS modal dialog element
      const gjsDialog = document.querySelector('.gjs-mdl-dialog');
      if (gjsDialog) {
        return true;
      }

      // 5. GrapesJS editor internal modal state
      if (isGjsModalOpenRef.current) {
        return true;
      }

      return false;
    };

    // Run initial check
    const isActive = checkIfModalIsActive();
    setAnyModalActive(isActive);

    // Set up MutationObserver to react to DOM changes
    const observer = new MutationObserver(() => {
      const active = checkIfModalIsActive();
      setAnyModalActive(active);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'data-state'],
    });

    // Setup an interval as a fallback for transitions/animations
    const interval = setInterval(() => {
      const active = checkIfModalIsActive();
      setAnyModalActive((prev) => (prev !== active ? active : prev));
    }, 250);

    return () => {
      observer.disconnect();
      clearInterval(interval);
    };
  }, [isImagePickerOpen, isTextLinkDialogOpen, isImageLinkDialogOpen]);

  useEffect(() => {
    if (anyModalActive) {
      closeRteToolbar();
    }
  }, [anyModalActive]);

  // The editor instance is initialized only once per layout shell/fullHeight context.
  useEffect(() => {
    let disposed = false;
    let firstHtmlSync = isHtmlMode;
    let assetModalObserver: MutationObserver | null = null;
    let frameToolbarListenersCleanup: (() => void) | null = null;
    let handleResize: (() => void) | null = null;
    let handleHostMouseDown: ((event: MouseEvent) => void) | null = null;

    async function init() {
      if (!containerRef.current || editorRef.current) {
        return;
      }

      try {
        const grapesjsModule = await import('grapesjs');
        const grapesMjmlModule = isHtmlMode ? null : await import('grapesjs-mjml');
        if (disposed || !containerRef.current) {
          return;
        }

        const grapesjsLib = (grapesjsModule.default ?? grapesjsModule) as {
          init?: (config: Record<string, unknown>) => unknown;
        };
        const grapesMjmlPlugin = grapesMjmlModule
          ? ((grapesMjmlModule.default ?? grapesMjmlModule) as unknown)
          : null;
        const initialHtml = isHtmlMode ? parseHtmlTemplate(initialHtmlRef.current) : null;
        const htmlStylesheetResources = initialHtml
          ? getHtmlStylesheetResources(initialHtml.shell.headHtml)
          : [];
        if (initialHtml) {
          htmlShellRef.current = initialHtml.shell;
        }
        if (typeof grapesjsLib.init !== 'function') {
          throw new Error('GrapesJS init function is unavailable');
        }
        if (!isHtmlMode && typeof grapesMjmlPlugin !== 'function') {
          throw new Error('grapesjs-mjml plugin is unavailable');
        }

        const editor = grapesjsLib.init({
          container: containerRef.current,
          fromElement: false,
          // HTML email designs rely on inline styles for their visible colors
          // and spacing; keep those styles on the canvas components instead of
          // moving them into generated GrapesJS classes and CSS rules.
          avoidInlineStyle: isHtmlMode ? false : true,
          forceClass: isHtmlMode ? false : true,
          storageManager: false,
          noticeOnUnload: false,
          sortable: true,
          draggableComponents: true,
          height: fullHeight ? '100%' : '78vh',
          panels: fullHeight ? { defaults: [] } : undefined,
          blockManager: fullHeight ? { appendTo: `#${layoutTargets.blocks}` } : undefined,
          styleManager: fullHeight ? { appendTo: `#${layoutTargets.styles}` } : undefined,
          traitManager: fullHeight ? { appendTo: `#${layoutTargets.traits}` } : undefined,
          layerManager: fullHeight ? { appendTo: `#${layoutTargets.layers}` } : undefined,
          deviceManager: fullHeight
            ? {
                devices: [
                  { id: 'Desktop', name: 'Desktop', width: '100%' },
                  { id: 'Mobile', name: 'Mobile', width: '375px', widthMedia: '480px' },
                ],
              }
            : undefined,
          assetManager: {
            autoAdd: true,
            uploadFile: grapesTemplateImageAssetUpload,
          },
          canvas: isHtmlMode
            ? {
                frameStyle: initialHtml?.css ?? '',
                styles: htmlStylesheetResources,
              }
            : undefined,
          style: isHtmlMode ? initialHtml?.css ?? '' : undefined,
          plugins: isHtmlMode ? [enableHtmlEmailDropTargets] : [
            (instance: unknown) =>
              (grapesMjmlPlugin as (editorInstance: never, options: Record<string, unknown>) => unknown)(
                instance as never,
                {
                  resetBlocks: true,
                  resetDevices: !fullHeight,
                  resetStyleManager: true,
                  hideSelector: false,
                  useCustomTheme: false,
                },
              ),
          ],
          richTextEditor: {
            actions: buildRichTextActions({
              onOpenLinkDialog: openLinkDialog,
              prepareSelection: prepareRteSelection,
              onCloseToolbar: closeRteToolbar,
              syncActiveMjTextFromDom: () => {
                syncMjTextModelFromRenderedDom(selectedComponentRef.current);
              },
            }),
          },
          components: isHtmlMode
            ? initialHtml?.body || '<p style="font-family:Arial,sans-serif;padding:24px;color:#475569;">Drag a block here to start building your email.</p>'
            : initialMjmlRef.current,
        }) as GrapesEditorInstance;

      editorRef.current = editor;

      // GrapesJS does not provide the `move-up` command used by our custom
      // component toolbar. Register it so the visible toolbar action reorders
      // the selected component within its current parent.
      editor.Commands?.add?.('move-up', {
        run: (commandEditor: unknown) => {
          const commandInstance = commandEditor as GrapesEditorInstance;
          const selected = commandInstance.getSelected?.() as GrapesComponentModel | null;
          const parent = selected?.parent?.() ?? null;
          const siblings = parent?.components?.() as GrapesComponentCollection | null;
          if (!selected || !parent || !siblings || selected.get?.('draggable') === false) {
            return;
          }

          const index = siblings.indexOf(selected);
          if (index > 0) {
            selected.move?.(parent, { at: index - 1 });
            commandInstance.select?.(selected);
          }
        },
      });

      if (isHtmlMode) {
        if (initialHtml?.css) {
          editor.setStyle?.(initialHtml.css);
        }
        registerHtmlEmailBlocks(editor);

        // HTML emails usually use ordinary table elements (whose GrapesJS type
        // is `default`), so findType('cell') misses their actual <td> nodes.
        // Walk the component tree and enable the elements users expect to drop
        // into, or GrapesJS falls back to appending new blocks at the canvas root.
        const enableHtmlDropTargets = (component: GrapesComponentModel) => {
          const tagName = String(component.get('tagName') ?? component.getEl?.()?.tagName ?? '').toLowerCase();
          if (['td', 'th', 'div', 'section', 'article', 'main'].includes(tagName)) {
            component.set('droppable', true);
            component.set('sortable', true);
          }

          const children = component.components?.() as { forEach?: (callback: (child: GrapesComponentModel) => void) => void } | undefined;
          children?.forEach?.(enableHtmlDropTargets);
        };
        const htmlWrapper = editor.getWrapper?.() as unknown as GrapesComponentModel | undefined;
        if (htmlWrapper) enableHtmlDropTargets(htmlWrapper);
      }

      // Override component definitions to enforce GrapesJS native sorting best practices
      const componentManager = editor.Components ?? editor.DomComponents;
      if (!isHtmlMode && componentManager) {
        // Container components
        const containerTypes = ['mj-section', 'mj-wrapper', 'mj-body', 'mj-column', 'mj-hero', 'mj-group', 'mj-social', 'mj-navbar', 'wrapper'];
        for (const type of containerTypes) {
          try {
            componentManager.addType?.(type, {
              extend: type,
              model: {
                defaults: {
                  draggable: type !== 'wrapper' && type !== 'mj-body', // Keep root components non-draggable
                  droppable: true,
                  sortable: true,
                },
              },
            });
          } catch (e) {
            console.warn(`Failed to override container component type: ${type}`, e);
          }
        }

        // Leaf components
        const leafTypes = ['mj-text', 'mj-image', 'mj-button', 'mj-divider', 'mj-spacer', 'mj-social-element', 'mj-navbar-link'];
        for (const type of leafTypes) {
          try {
            componentManager.addType?.(type, {
              extend: type,
              model: {
                defaults: {
                  draggable: true,
                  droppable: false,
                },
              },
            });
          } catch (e) {
            console.warn(`Failed to override leaf component type: ${type}`, e);
          }
        }

        // The MJML plugin marks existing sections as droppable only for columns.
        // Enable content drops as well; normalizeLayoutStructure wraps direct
        // text/image drops in a column so the exported MJML remains valid.
        const wrapper = editor.getWrapper?.();
        for (const type of containerTypes) {
          wrapper?.findType?.(type).forEach((item) => {
            (item as GrapesComponentModel).set('droppable', true);
          });
        }
      }



      if (fullHeight) {
        editor.setDevice?.('Desktop');
      }

      // queueRteToolbarPosition is replaced by updateCustomToolbarPosition.
      // We keep a local alias so that startInlineTextEdit can call it.
      const queueRteToolbarPosition = () => {
        updateCustomToolbarPosition();
      };

      const attachFrameToolbarListeners = () => {
        frameToolbarListenersCleanup?.();

        const frameDoc = editor.Canvas?.getDocument?.();
        const frameWin = editor.Canvas?.getWindow?.();
        if (!frameDoc || !frameWin) {
          return;
        }

        const onSelectionUpdate = () => {
          captureCurrentRteRange();
          // Reposition custom toolbar if text component is selected
          const currentComp = editor.getSelected?.() as GrapesComponentModel | null;
          if (isStrictTextComponent(currentComp)) {
            updateCustomToolbarPosition();
          }
        };

        const onContentInput = () => {
          onSelectionUpdate();
          syncMjTextModelFromRenderedDom(selectedComponentRef.current, { silent: true });
          bumpSelectedComponent();

          // Trigger preview sync manually instead of editor update to avoid vibration
          if (updateTimerRef.current) {
            clearTimeout(updateTimerRef.current);
          }
          updateTimerRef.current = setTimeout(() => {
            void syncCompiledHtml();
          }, 650);
        };

        const onCanvasMouseDown = (event: MouseEvent) => {
          frameWin.focus();

          if (event.ctrlKey || event.shiftKey || event.altKey) {
            const target = event.target as HTMLElement | null;
            if (target) {
              const selected = editor.getSelected?.() as GrapesComponentModel | null;
              const selectedEl = selected?.getEl?.();
              
              let compToMove: GrapesComponentModel | null = null;
              
              if (selected && selectedEl && (selectedEl === target || selectedEl.contains(target))) {
                compToMove = selected;
              } else {
                compToMove = editor.DomComponents?.getComponent?.(target) as GrapesComponentModel | null;
              }

              if (compToMove && compToMove.get?.('draggable') !== false) {
                editor.select?.(compToMove);
                editor.runCommand?.('tlb-move', { event });
                event.preventDefault();
              }
            }
          }
        };

        frameDoc.addEventListener('selectionchange', onSelectionUpdate, true);
        frameDoc.addEventListener('mouseup', onSelectionUpdate, true);
        frameDoc.addEventListener('keyup', onSelectionUpdate, true);
        frameDoc.addEventListener('input', onContentInput, true);
        frameDoc.addEventListener('mousedown', onCanvasMouseDown, true);
        frameWin.addEventListener('scroll', updateCustomToolbarPosition, true);
        window.addEventListener('scroll', updateCustomToolbarPosition, true);
        window.addEventListener('resize', updateCustomToolbarPosition);

        frameToolbarListenersCleanup = () => {
          frameDoc.removeEventListener('selectionchange', onSelectionUpdate, true);
          frameDoc.removeEventListener('mouseup', onSelectionUpdate, true);
          frameDoc.removeEventListener('keyup', onSelectionUpdate, true);
          frameDoc.removeEventListener('input', onContentInput, true);
          frameDoc.removeEventListener('mousedown', onCanvasMouseDown, true);
          frameWin.removeEventListener('scroll', updateCustomToolbarPosition, true);
          window.removeEventListener('scroll', updateCustomToolbarPosition, true);
          window.removeEventListener('resize', updateCustomToolbarPosition);
        };
      };

      // Native GrapesJS RTE toolbar is completely hidden via CSS.
      // No ensureRteToolbarInteraction needed — custom React toolbar handles all interactions.

      const ensureCanvasScroll = () => {
        const frameDoc = editor.Canvas?.getDocument?.();

        if (frameDoc && !frameDoc.getElementById('mjml-frame-ux-fixes')) {
          const styleEl = frameDoc.createElement('style');
          styleEl.id = 'mjml-frame-ux-fixes';
          styleEl.textContent = `
            body {
              margin: 0 !important;
              padding: 16px 24px 48px !important;
              box-sizing: border-box !important;
            }

            .gjs-selected,
            .gjs-hovered,
            .gjs-selected-parent,
            .gjs-comp-selected {
              opacity: 1 !important;
              filter: none !important;
            }

            .gjs-dashed * {
              opacity: 1 !important;
            }
          `;
          frameDoc.head.appendChild(styleEl);
        }

        // Recalculate selection coordinates to keep toolbar/borders aligned
        updateSelectionCoordinates();
      };

      refreshCanvasRef.current = ensureCanvasScroll;

      const injectImageManagerButton = () => {
        const root = containerRef.current?.ownerDocument ?? document;
        const uploader = root.querySelector('.gjs-am-file-uploader');
        if (uploader && !uploader.querySelector('[data-template-image-manager-button="true"]')) {
          const button = root.createElement('button');
          button.type = 'button';
          button.dataset.templateImageManagerButton = 'true';
          button.className = 'gjs-template-image-manager-button';
          button.textContent = 'Image Manager';
          button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            editor.AssetManager?.close?.();
            editor.Modal?.close?.();
            setImagePickerMode('image');
            sectionBackgroundTargetRef.current = null;
            const selectedNow =
              (editor.getSelected?.() as GrapesComponentModel | null) ?? selectedComponentRef.current;
            imageReplaceTargetRef.current =
              selectedNow && String(selectedNow.get?.('type') ?? '') === 'mj-image'
                ? selectedNow
                : null;
            setIsImagePickerOpen(true);
          });

          uploader.insertBefore(button, uploader.firstChild);
        }

        const assetsList = root.querySelector('.gjs-am-assets') as HTMLElement | null;
        if (
          assetsList &&
          assetsList.dataset.templateAssetClickApply !== 'true'
        ) {
          assetsList.dataset.templateAssetClickApply = 'true';
          assetsList.addEventListener('click', (event) => {
            const target = event.target as Element | null;
            const assetEl = target?.closest('.gjs-am-asset');
            if (!assetEl) {
              return;
            }

            const assetUrl = getAssetUrlFromElement(assetEl);
            if (!assetUrl) {
              return;
            }

            event.preventDefault();
            event.stopPropagation();
            applyImageManagerSelectionRef.current(assetUrl);
          });
        }
      };

      assetModalObserver = new MutationObserver(() => injectImageManagerButton());
      assetModalObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });

      let canvasUpdateTimer: ReturnType<typeof setTimeout> | null = null;
      const debouncedEnsureCanvasScroll = () => {
        if (canvasUpdateTimer) clearTimeout(canvasUpdateTimer);
        canvasUpdateTimer = setTimeout(ensureCanvasScroll, 250);
      };

      handleResize = debouncedEnsureCanvasScroll;
      window.addEventListener('resize', handleResize);

      editor.on('load', ensureCanvasScroll);
      editor.on('load', attachFrameToolbarListeners);
      editor.on('load', injectImageManagerButton);
      editor.on('modal:open', injectImageManagerButton);
      editor.on('modal:open', () => {
        isGjsModalOpenRef.current = true;
        setAnyModalActive(true);
      });
      editor.on('modal:close', () => {
        isGjsModalOpenRef.current = false;
      });
      // Show custom toolbar when GrapesJS activates the RTE
      editor.on('rte:enable', () => {
        const selected = selectedComponentRef.current;
        if (isStrictTextComponent(selected)) {
          updateCustomToolbarPosition();
        }
      });
      // Hide custom toolbar when GrapesJS deactivates the RTE
      editor.on('rte:disable', () => {
        setIsCustomRteToolbarVisible(false);
        setCustomRteToolbarPos(null);
      });
      // Close text editor toolbar when repositioning or moving components
      editor.on('run:tlb-move:start', () => {
        isDraggingRef.current = true;
        exitRteModeAndHideToolbar();
        editor.trigger?.('change:canvasOffset');
      });
      editor.on('sorter:drag:start', () => {
        isDraggingRef.current = true;
        exitRteModeAndHideToolbar();
        editor.trigger?.('change:canvasOffset');
      });
      editor.on('component:drag:start', () => {
        isDraggingRef.current = true;
        exitRteModeAndHideToolbar();
        editor.trigger?.('change:canvasOffset');
      });
      editor.on('update', () => {
        if (isDraggingRef.current) {
          return;
        }
        debouncedEnsureCanvasScroll();
        updateCustomToolbarPosition();
      });
      editor.on('canvasScroll', updateCustomToolbarPosition);
      editor.on('sorter:drag:end', () => {
        isDraggingRef.current = false;
        updateCustomToolbarPosition();
        const selected = editor.getSelected?.() as GrapesComponentModel | null;
        if (selected) {
          normalizeLayoutStructure(selected);
        }
      });
      editor.on('component:drag:end', () => {
        isDraggingRef.current = false;
        updateCustomToolbarPosition();
        const selected = editor.getSelected?.() as GrapesComponentModel | null;
        if (selected) {
          normalizeLayoutStructure(selected);
        }
      });
      const startInlineTextEdit = (component: GrapesComponentModel) => {
        const type = String(component.get('type') ?? '');
        if (!supportsInlineTextEditing(type)) {
          return;
        }

        if (component.get('editable') === false) {
          component.set('editable', true, { silent: true });
        }

        window.setTimeout(() => {
          const selectedNow = editor.getSelected?.() as GrapesComponentModel | null;
          if (selectedNow !== component) {
            return;
          }

          const selectedEl = component.getEl?.();
          if (selectedEl) {
            selectedEl.setAttribute('contenteditable', 'true');
            selectedEl.focus();
          }
          queueRteToolbarPosition();
        }, 0);
      };

      editor.on('component:selected', (component) => {
        const selected = component as GrapesComponentModel;
        normalizeComponentInteraction(selected);
        setSelectedComponent(selected);
        bumpSelectedComponent();

        try {
          editor.Canvas?.refresh?.();
        } catch (err) {
          console.warn('Failed to refresh canvas:', err);
        }

        // ── Custom toolbar: text-only rule ──
        if (isStrictTextComponent(selected)) {
          // Show custom toolbar for text components
          if (!fullHeight) {
            startInlineTextEdit(selected);
            captureCurrentRteRange();
            updateCustomToolbarPosition();
            return;
          }
          ensureComponentTraits(selected);
          setActiveRightPanel('traits');
          startInlineTextEdit(selected);
          captureCurrentRteRange();
          updateCustomToolbarPosition();
        } else {
          // Hide custom toolbar for non-text components
          setIsCustomRteToolbarVisible(false);
          setCustomRteToolbarPos(null);
          updateCustomToolbarPosition();
          if (!fullHeight) return;
          ensureComponentTraits(selected);
          setActiveRightPanel('traits');
        }
      });
      editor.on('component:deselected', () => {
        const currentSelected = editor.getSelected?.() as GrapesComponentModel | null;

        try {
          editor.Canvas?.refresh?.();
        } catch (err) {
          console.warn('Failed to refresh canvas:', err);
        }

        if (currentSelected) {
          normalizeComponentInteraction(currentSelected);
          setSelectedComponent(currentSelected);
          bumpSelectedComponent();

          if (isStrictTextComponent(currentSelected)) {
            startInlineTextEdit(currentSelected);
            captureCurrentRteRange();
            updateCustomToolbarPosition();
          } else {
            setIsCustomRteToolbarVisible(false);
            setCustomRteToolbarPos(null);
            updateCustomToolbarPosition();
          }
          return;
        }
        setSelectedComponent(null);
        bumpSelectedComponent();
        setIsCustomRteToolbarVisible(false);
        setCustomRteToolbarPos(null);
        updateCustomToolbarPosition();
      });
      editor.on('component:update:attributes', (component) => {
        const cmp = component as GrapesComponentModel;
        migrateLegacyTextLinkAttributes(cmp);
        if (selectedComponentRef.current && cmp === selectedComponentRef.current) {
          bumpSelectedComponent();
        }
      });
      editor.on('component:styleUpdate', (component) => {
        const cmp = component as GrapesComponentModel;
        if (selectedComponentRef.current && cmp === selectedComponentRef.current) {
          bumpSelectedComponent();
        }
      });
      if (isHtmlMode) {
        editor.on('block:drag:start', () => {
          isHtmlBlockDraggingRef.current = true;
          hoveredBlockDropTargetRef.current = null;
        });
        editor.on('component:hover', (component) => {
          if (isHtmlBlockDraggingRef.current) {
            hoveredBlockDropTargetRef.current = component as GrapesComponentModel;
          }
        });
        editor.on('block:drag:stop', (component) => {
          isHtmlBlockDraggingRef.current = false;
          const dropped = component as GrapesComponentModel | null;
          const hovered = (editor.getHovered?.() as GrapesComponentModel | null) ?? hoveredBlockDropTargetRef.current;
          hoveredBlockDropTargetRef.current = null;
          if (!dropped || !hovered || !dropped.parent) return;

          const containerTags = new Set(['td', 'th', 'div', 'section', 'article', 'main']);
          const getTagName = (item: GrapesComponentModel) =>
            String(item.get('tagName') ?? item.getEl?.()?.tagName ?? '').toLowerCase();

          let container: GrapesComponentModel | null = hovered;
          while (container && !containerTags.has(getTagName(container))) {
            container = container.parent?.() ?? null;
          }
          if (!container) return;

          // Resolve the hovered item to its direct child in the nearest valid
          // container, then place the new block immediately after that item.
          let insertionAnchor = hovered;
          while (insertionAnchor.parent?.() && insertionAnchor.parent?.() !== container) {
            insertionAnchor = insertionAnchor.parent() as GrapesComponentModel;
          }

          const siblings = container.components?.() as GrapesComponentCollection | null;
          if (!siblings) return;
          let insertionIndex = siblings.length ?? 0;
          if (insertionAnchor !== container) {
            const anchorIndex = siblings.indexOf(insertionAnchor);
            if (anchorIndex < 0) return;
            insertionIndex = anchorIndex + 1;
          }

          const currentParent = dropped.parent();
          const currentSiblings = currentParent?.components?.() as GrapesComponentCollection | null;
          if (currentParent === container && currentSiblings?.indexOf(dropped) === insertionIndex) {
            return;
          }

          dropped.move?.(container, { at: insertionIndex });
          editor.select?.(dropped);
          editor.Canvas?.refresh?.();
        });
      }
      editor.on('component:add', (component) => {
        const child = component as GrapesComponentModel;
        const childType = String(child.get?.('type') ?? '');

        if (isHtmlMode) {
          const tagName = String(child.get?.('tagName') ?? child.getEl?.()?.tagName ?? '').toLowerCase();
          if (['cell', 'div', 'section', 'article'].includes(childType) || ['td', 'div', 'section', 'article'].includes(tagName)) {
            child.set('droppable', true);
            child.set('sortable', true);
          }
        }

        normalizeComponentInteraction(child);
        normalizeLayoutStructure(child);

        if (!shouldReceiveSectionLink(childType)) {
          return;
        }

        if (componentHasExplicitLink(child)) {
          return;
        }

        let parent = child.parent?.() ?? null;
        while (parent) {
          const parentType = String(parent.get('type') ?? '');
          if (!isSectionContainerType(parentType)) {
            parent = parent.parent?.() ?? null;
            continue;
          }

          const parentAttrs = parent.getAttributes?.() ?? {};
          const inheritedHref = normalizeLinkInput(parentAttrs[SECTION_LINK_HREF_ATTR] ?? '');
          if (!inheritedHref) {
            parent = parent.parent?.() ?? null;
            continue;
          }

          const inheritedTarget = normalizeLinkTarget(parentAttrs[SECTION_LINK_TARGET_ATTR]);
          if (childType === 'mj-text') {
            applyTextLinkToComponent(child, {
              href: inheritedHref,
              target: inheritedTarget,
            });
            patchComponentAttributes(child, { [INHERITED_SECTION_LINK_ATTR]: 'true' });
          } else if (supportsHrefAttribute(childType)) {
            patchComponentAttributes(child, {
              href: inheritedHref,
              target: inheritedTarget,
              [INHERITED_SECTION_LINK_ATTR]: 'true',
            });
          }
          break;
        }
      });
      editor.on('component:update', (component) => {
        const cmp = component as GrapesComponentModel;
        if (selectedComponentRef.current && cmp === selectedComponentRef.current) {
          bumpSelectedComponent();
          updateCustomToolbarPosition();
        }
      });
      editor.on('component:update:content', (component) => {
        const cmp = component as GrapesComponentModel;
        if (selectedComponentRef.current && cmp === selectedComponentRef.current) {
          bumpSelectedComponent();
          updateCustomToolbarPosition();
        }
      });
      editor.on('load', () => {
        // Inject empty space dropzone placeholders
        const frameDoc = editor.Canvas?.getDocument?.();
        if (frameDoc) {
          if (isHtmlMode && initialHtml) {
            applyHtmlCanvasAttributes(frameDoc.documentElement, initialHtml.shell.htmlAttributes);
            applyHtmlCanvasAttributes(frameDoc.body, initialHtml.shell.bodyAttributes);
          }

          const style = frameDoc.createElement('style');
          style.innerHTML = `
            /* Show placeholder min-height for empty sections/columns during drag and drop */
            .gjs-dashed :empty,
            .gjs-dashed *:empty {
              min-height: 50px !important;
              outline: 1px dotted rgba(0, 0, 0, 0.2) !important;
              outline-offset: -2px !important;
              background-color: rgba(0, 0, 0, 0.02) !important;
            }
            .gjs-dashed mj-section:empty, .gjs-dashed [data-gjs-type="mj-section"]:empty {
              min-height: 80px !important;
              background-color: rgba(0, 0, 0, 0.01) !important;
              outline: 1px dashed rgba(0, 0, 0, 0.15) !important;
            }
            .gjs-dashed mj-column:empty, .gjs-dashed [data-gjs-type="mj-column"]:empty {
              min-height: 60px !important;
              outline: 1px dashed rgba(0, 0, 0, 0.15) !important;
              background-color: rgba(0, 0, 0, 0.02) !important;
            }
          `;
          frameDoc.head.appendChild(style);
        }
      });
      ensureCanvasScroll();
      captureCurrentRteRange();

      handleHostMouseDown = (event: MouseEvent) => {
        const target = event.target as HTMLElement | null;
        if (target && target.closest('.gjs-toolbar')) {
          setIsCustomRteToolbarVisible(false);
          setCustomRteToolbarPos(null);
        }
      };
      document.addEventListener('mousedown', handleHostMouseDown, true);

      const syncCompiledHtml = async () => {
        if (isHtmlMode) {
          const { body, css } = getHtmlFromEditor(editor);
          const html = serializeHtmlTemplate(htmlShellRef.current, body, css);
          if (firstHtmlSync) {
            firstHtmlSync = false;
            lastHtmlRef.current = html;
            return;
          }
          if (!disposed && html && html !== lastHtmlRef.current) {
            lastHtmlRef.current = html;
            emitHtmlChangeSafely(html);
          }
          return;
        }

        const mjml = toMjmlFromEditor(editor);
        lastEmittedMjmlRef.current = mjml;
        emitMjmlChangeSafely(mjml);

        const currentVersion = ++syncVersionRef.current;
        try {
          const rendered = await renderMjmlTemplate(mjml);
          if (disposed || currentVersion !== syncVersionRef.current) {
            return;
          }

          if (rendered.html) {
            lastHtmlRef.current = rendered.html;
            emitHtmlChangeSafely(rendered.html);
            return;
          }
        } catch {
          // Fallback to current editor output if remote render fails.
        }

        const fallbackHtml = editor.getHtml();
        if (!disposed && currentVersion === syncVersionRef.current) {
          lastHtmlRef.current = fallbackHtml;
          emitHtmlChangeSafely(fallbackHtml);
        }
      };

      flushHtmlChangesRef.current = () => {
        if (!isHtmlMode) return;
        firstHtmlSync = false;
        if (updateTimerRef.current) {
          clearTimeout(updateTimerRef.current);
          updateTimerRef.current = null;
        }
        const { body, css } = getHtmlFromEditor(editor);
        const html = serializeHtmlTemplate(htmlShellRef.current, body, css);
        if (!html || html === lastHtmlRef.current) return;
        lastHtmlRef.current = html;
        onUserEditRef.current?.();
        emitHtmlChangeSafely(html);
      };

      editor.on('update', () => {
        if (updateTimerRef.current) {
          clearTimeout(updateTimerRef.current);
        }

        updateTimerRef.current = setTimeout(() => {
          if (!suppressUserUpdateRef.current) {
            onUserEditRef.current?.();
          }
          void syncCompiledHtml();
        }, 650);
      });

      void syncCompiledHtml().finally(() => {
        if (disposed) {
          return;
        }
        window.setTimeout(() => {
          suppressUserUpdateRef.current = false;
        }, 0);
      });
      } catch (error) {
        console.error('[LayoutTemplateEditor] Failed to initialize editor', error);
      }
    }

    void init();

    return () => {
      flushHtmlChangesRef.current();
      flushHtmlChangesRef.current = () => {};
      disposed = true;
      assetModalObserver?.disconnect();
      frameToolbarListenersCleanup?.();
      if (handleResize) {
        window.removeEventListener('resize', handleResize);
      }
      if (handleHostMouseDown) {
        document.removeEventListener('mousedown', handleHostMouseDown, true);
      }
      if (customToolbarRafRef.current !== null) {
        window.cancelAnimationFrame(customToolbarRafRef.current);
      }
      if (updateTimerRef.current) {
        clearTimeout(updateTimerRef.current);
      }
        if (editorRef.current) {
        editorRef.current.destroy();
        editorRef.current = null;
      }
      refreshCanvasRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullHeight, layoutTargets.blocks, layoutTargets.layers, layoutTargets.styles, layoutTargets.traits]);

  useEffect(() => {
    if (previewMode) {
      return;
    }

    const timer = window.setTimeout(() => {
      refreshCanvasRef.current?.();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [previewMode]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || isHtmlMode) {
      return;
    }

    if (!mjmlValue) {
      return;
    }

    const normalized = ensureMjmlDocument(mjmlValue);
    if (
      normalized === initialMjmlRef.current ||
      normalized === lastEmittedMjmlRef.current ||
      normalized === lastAppliedExternalMjmlRef.current
    ) {
      return;
    }

    const currentInEditor = toMjmlFromEditor(editor);
    if (normalized === currentInEditor) {
      lastAppliedExternalMjmlRef.current = normalized;
      return;
    }

    editor.setComponents(normalized);
    lastAppliedExternalMjmlRef.current = normalized;
    initialMjmlRef.current = normalized;
    suppressUserUpdateRef.current = true;
    window.setTimeout(() => {
      suppressUserUpdateRef.current = false;
    }, 0);
  }, [isHtmlMode, mjmlValue]);

  useEffect(() => {
    if (!editorRef.current) {
      return;
    }

    if (!value || value === lastHtmlRef.current) {
      return;
    }

    lastHtmlRef.current = value;
  }, [value]);

  const selectedType = String(selectedComponent?.get?.('type') ?? '');
  const selectedAttributes = selectedComponent?.getAttributes?.() ?? {};
  const selectedStyles = selectedComponent?.getStyle?.() ?? {};
  const selectedTextContent = htmlToPlainText(getComponentEditableContent(selectedComponent));
  const isSectionContainerComponent = isSectionContainerType(selectedType);
  const isBackgroundCapableComponent = isBackgroundCapableType(selectedType);
  const selectedImageSrc = selectedAttributes.src ?? '';
  const selectedImageAlt = selectedAttributes.alt ?? '';
  const selectedImageTitle = selectedAttributes.title ?? '';
  const selectedImageHref = selectedAttributes.href ?? '';
  const selectedImageTarget = normalizeLinkTarget(selectedAttributes.target);
  const selectedImageMaxWidth = selectedAttributes.width ?? selectedStyles.width ?? '';
  const selectedImageAlign = selectedAttributes.align ?? selectedStyles['text-align'] ?? 'center';
  const selectedHoverImage = selectedAttributes['data-hover-src'] ?? '';
  const selectedBackgroundColor =
    selectedAttributes['background-color'] ?? selectedStyles['background-color'] ?? '';
  const selectedBackgroundImage =
    selectedAttributes['background-url'] ?? fromCssUrl(selectedStyles['background-image'] ?? '');
  const selectedPaddingTop =
    selectedAttributes['padding-top'] ?? selectedStyles['padding-top'] ?? '';
  const selectedPaddingRight =
    selectedAttributes['padding-right'] ?? selectedStyles['padding-right'] ?? '';
  const selectedPaddingBottom =
    selectedAttributes['padding-bottom'] ?? selectedStyles['padding-bottom'] ?? '';
  const selectedPaddingLeft =
    selectedAttributes['padding-left'] ?? selectedStyles['padding-left'] ?? '';
  const selectedHeight = selectedAttributes.height ?? selectedStyles.height ?? '';
  const selectedBorderRadius =
    selectedAttributes['border-radius'] ?? selectedStyles['border-radius'] ?? '';
  const selectedBorder = selectedAttributes.border ?? selectedStyles.border ?? '';
  const selectedBorderColor = extractBorderColor(selectedBorder);
  const selectedSectionAlign = selectedAttributes['text-align'] ?? selectedStyles['text-align'] ?? 'center';
  const selectedTextColor = selectedAttributes.color ?? selectedStyles.color ?? '';
  const selectedTextFontSize = selectedAttributes['font-size'] ?? selectedStyles['font-size'] ?? '';
  const selectedFontFamily = selectedAttributes['font-family'] ?? selectedStyles['font-family'] ?? '';
  const selectedLineHeight = selectedAttributes['line-height'] ?? selectedStyles['line-height'] ?? '';
  const selectedTextAlign = selectedAttributes.align ?? selectedStyles['text-align'] ?? 'left';
  const selectedButtonText = selectedTextContent;
  const selectedButtonHref = selectedAttributes.href ?? '';
  const selectedButtonTarget = normalizeLinkTarget(selectedAttributes.target);
  const selectedButtonTitle = selectedAttributes.title ?? '';
  const selectedButtonAlign = selectedAttributes.align ?? selectedStyles['text-align'] ?? 'center';
  const selectedButtonBackgroundColor =
    selectedAttributes['background-color'] ?? selectedStyles['background-color'] ?? '';
  const selectedButtonTextColor = selectedAttributes.color ?? selectedStyles.color ?? '';
  const selectedButtonWidth = selectedAttributes.width ?? selectedStyles.width ?? '';
  const selectedDividerColor =
    selectedAttributes['border-color'] ?? selectedStyles['border-color'] ?? '';
  const selectedGenericHref = selectedAttributes.href ?? '';
  const selectedGenericTarget = normalizeLinkTarget(selectedAttributes.target);
  const selectedSectionLink = selectedAttributes[SECTION_LINK_HREF_ATTR] ?? '';
  const selectedSectionLinkTarget = normalizeLinkTarget(selectedAttributes[SECTION_LINK_TARGET_ATTR]);

  const selectedTagName = String(selectedComponent?.getEl?.()?.tagName ?? '').toLowerCase();
  const isTextComponent = selectedType === 'mj-text' || (isHtmlMode && ['text', 'textnode', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'a'].includes(selectedType || selectedTagName));
  const isImageComponent = selectedType === 'mj-image' || isHtmlImageComponent(selectedComponent);
  const isButtonComponent = selectedType === 'mj-button' || (isHtmlMode && selectedTagName === 'a');
  const isDividerComponent = selectedType === 'mj-divider';
  const isSocialElement = selectedType === 'mj-social-element';
  const selectedTextLinkState = isTextComponent
    ? getTextLinkStateFromComponent(selectedComponent)
    : { href: '', target: DEFAULT_LINK_TARGET };
  const selectedTextLink = selectedTextLinkState.href;
  const selectedTextLinkTarget = selectedTextLinkState.target;
  const isTextLinkEnabled = Boolean(selectedTextLink.trim());
  const isSectionLinkEnabled = Boolean(selectedSectionLink.trim());
  const isLinkableComponent =
    isImageComponent ||
    isButtonComponent ||
    isTextComponent ||
    selectedType === 'mj-navbar-link' ||
    selectedType === 'mj-social-element';
  const selectedComponentLabel = isImageComponent
    ? 'Picture'
    : isButtonComponent
      ? 'Button'
      : isTextComponent
        ? 'Text block'
        : 'Component';
  const linkDialogContext = linkDialogContextRef.current;
  const linkDialogSelectedText = (linkDialogContext?.selectedText ?? '').trim();
  const linkDialogBlockText = (linkDialogContext?.blockText ?? '').trim();
  const linkDialogCanUseBlockMode =
    String(linkDialogContext?.component?.get?.('type') ?? '') === 'mj-text' ||
    (isHtmlMode && INLINE_TEXT_EDITABLE_TYPES.has(String(linkDialogContext?.component?.get?.('type') ?? '')));

  const imageFileName = selectedImageSrc.split('/').pop() ?? 'image';
  const imageSize = `${selectedAttributes.width ?? selectedStyles.width ?? '-'} x ${
    selectedAttributes.height ?? selectedStyles.height ?? '-'
  }`;

  if (fullHeight) {
    return (
      <div className="mjml-editor-theme mjml-shell flex h-full min-h-0 w-full flex-col overflow-hidden rounded-none border-0 bg-slate-100">
        <div className="mjml-shell__topbar flex items-center justify-between gap-3 border-b border-[#0c5f79] bg-[#064a63] px-4 py-2 text-white">
          <div className="text-sm font-semibold">Drag&Drop Editor</div>
          <div className="flex items-center gap-2">
            {previewMode ? (
              previewHeaderActions ? <div className="mr-2 flex items-center gap-2">{previewHeaderActions}</div> : null
            ) : (
              <>
                {headerActions ? (
                  <div
                    className="mr-2 flex items-center gap-2"
                    onClickCapture={() => flushHtmlChangesRef.current()}
                  >
                    {headerActions}
                  </div>
                ) : null}
                <button
                  type="button"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1d718d] bg-[#0f5b76] hover:bg-[#0c6784]"
                  onClick={() => editorRef.current?.UndoManager?.undo()}
                  title="Undo"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1d718d] bg-[#0f5b76] hover:bg-[#0c6784]"
                  onClick={() => editorRef.current?.UndoManager?.redo()}
                  title="Redo"
                >
                  <Redo2 className="h-4 w-4" />
                </button>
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
                <div className="border-b px-4 py-3 text-sm font-semibold text-slate-700">Desktop preview</div>
                <iframe
                  className="h-full w-full border-0"
                  srcDoc={buildPreviewSrcDoc(value)}
                  title="Desktop preview"
                />
              </div>
              <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-300 bg-white">
                <div className="border-b px-4 py-3 text-sm font-semibold text-slate-700">Mobile preview</div>
                <div className="flex h-full min-h-0 items-center justify-center bg-slate-100 p-3">
                  <iframe
                    className="h-full w-full max-w-[375px] border border-slate-200"
                    srcDoc={buildPreviewSrcDoc(value)}
                    title="Mobile preview"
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
              <div id={layoutTargets.blocks} className="editor-pane-scroll mt-2 min-h-0 flex-1 overflow-y-auto" />
            </aside>

          <main className="relative min-h-0 min-w-0 overflow-hidden bg-[#dfe3e7]">
            <div className="h-full w-full" ref={containerRef} />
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
              <div className={cn(activeRightPanel === 'styles' ? 'block' : 'hidden')} id={layoutTargets.styles} />
              <div className={cn(activeRightPanel === 'traits' ? 'block' : 'hidden')}>
                {selectedComponent ? (
                  <div className="space-y-4 rounded-md border border-slate-300 bg-white p-3">
                    <div className="text-sm font-semibold text-[#0b6886]">{selectedComponentLabel}</div>

                    {isTextComponent ? (
                      <div className="space-y-3">
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Text block</span>
                          <textarea
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            rows={4}
                            value={activeTextEditValue !== null ? activeTextEditValue : selectedTextContent}
                            onChange={(event) => {
                              const val = event.target.value;
                              setActiveTextEditValue(val);
                              const nextTextHtml = plainTextToHtml(val);
                              setComponentHtmlContent(selectedComponent, nextTextHtml);
                              const currentTextLinkState = getTextLinkStateFromComponent(selectedComponent);
                              if (!currentTextLinkState.href) {
                                patchComponentAttributes(selectedComponent, {}, [
                                  'data-text-link-href',
                                  'data-text-link-target',
                                ]);
                              } else {
                                applyTextLinkToComponent(selectedComponent, {
                                  href: currentTextLinkState.href,
                                  target: currentTextLinkState.target,
                                }, { sourceHtml: nextTextHtml });
                              }
                              bumpSelectedComponent();
                            }}
                            onBlur={() => setActiveTextEditValue(null)}
                          />
                        </label>
                        <ColorField
                          label="Text color"
                          value={selectedTextColor}
                          onChange={(nextValue) => updateSelectedAttributes({ color: nextValue.trim() })}
                          placeholder="#111827"
                        />
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Text size</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedTextFontSize}
                            placeholder="14px"
                            onChange={(event) =>
                              updateSelectedAttributes({
                                'font-size': event.target.value.trim() ? pxValue(event.target.value) : '',
                              })
                            }
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Font</span>
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedFontFamily}
                            onChange={(event) =>
                              updateSelectedAttributes({ 'font-family': event.target.value })
                            }
                          >
                            <option value="">Default</option>
                            <option value="Arial, sans-serif">Arial</option>
                            <option value="Helvetica, Arial, sans-serif">Helvetica</option>
                            <option value="Tahoma, sans-serif">Tahoma</option>
                            <option value="'Trebuchet MS', sans-serif">Trebuchet MS</option>
                            <option value="Georgia, serif">Georgia</option>
                            <option value="'Times New Roman', serif">Times New Roman</option>
                            <option value="'Courier New', monospace">Courier New</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Line height</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedLineHeight}
                            onChange={(event) =>
                              updateSelectedAttributes({
                                'line-height': event.target.value.trim() ? pxValue(event.target.value) : '',
                              })
                            }
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Alignment</span>
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedTextAlign}
                            onChange={(event) => updateSelectedAttributes({ align: event.target.value })}
                          >
                            <option value="left">Left</option>
                            <option value="center">Center</option>
                            <option value="right">Right</option>
                          </select>
                        </label>
                        <div className="space-y-2">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={isTextLinkEnabled}
                              onChange={(event) => {
                                if (!selectedComponent) {
                                  return;
                                }
                                const currentTextLinkState = getTextLinkStateFromComponent(selectedComponent);
                                if (!event.target.checked) {
                                  applyTextLinkToComponent(selectedComponent, {
                                    href: '',
                                    target: currentTextLinkState.target,
                                  });
                                } else {
                                  applyTextLinkToComponent(selectedComponent, {
                                    href: currentTextLinkState.href || 'https://example.com',
                                    target: currentTextLinkState.target,
                                  });
                                }
                                patchComponentAttributes(selectedComponent, {}, [INHERITED_SECTION_LINK_ATTR]);
                                keepComponentSelected(selectedComponent);
                              }}
                            />
                            Add a link
                          </label>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedTextLink}
                            placeholder="https://example.com"
                            onChange={(event) => {
                              if (!selectedComponent) {
                                return;
                              }
                              const currentTextLinkState = getTextLinkStateFromComponent(selectedComponent);
                              applyTextLinkToComponent(selectedComponent, {
                                href: event.target.value,
                                target: currentTextLinkState.target,
                              });
                              patchComponentAttributes(selectedComponent, {}, [INHERITED_SECTION_LINK_ATTR]);
                              keepComponentSelected(selectedComponent);
                            }}
                          />
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedTextLinkTarget}
                            onChange={(event) => {
                              if (!selectedComponent) {
                                return;
                              }
                              const currentTextLinkState = getTextLinkStateFromComponent(selectedComponent);
                              if (!currentTextLinkState.href) {
                                return;
                              }
                              applyTextLinkToComponent(selectedComponent, {
                                href: currentTextLinkState.href,
                                target: event.target.value,
                              });
                              patchComponentAttributes(selectedComponent, {}, [INHERITED_SECTION_LINK_ATTR]);
                              keepComponentSelected(selectedComponent);
                            }}
                          >
                            <option value={DEFAULT_LINK_TARGET}>Same tab</option>
                            <option value="_blank">New tab</option>
                          </select>
                        </div>
                      </div>
                    ) : null}

                    {isImageComponent ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            className="inline-flex h-9 items-center justify-center rounded border border-slate-300 bg-white px-2 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50"
                            onClick={openImageManagerForSelectedImage}
                          >
                            Change image
                          </button>
                          <button
                            type="button"
                            className="inline-flex h-9 items-center justify-center rounded border border-slate-300 bg-white px-2 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50"
                            onClick={() => openImageLinkDialog(selectedComponent)}
                          >
                            Link
                          </button>
                        </div>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Picture URL</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedImageSrc}
                            onChange={(event) => updateSelectedAttributes({ src: event.target.value.trim() })}
                          />
                        </label>
                        <div className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700">
                          <div>Image Name: {imageFileName}</div>
                          <div>Image Size: {imageSize}</div>
                        </div>
                        <div className="space-y-2">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedHoverImage)}
                              onChange={(event) =>
                                updateSelectedAttributes({
                                  'data-hover-src': event.target.checked ? selectedImageSrc : '',
                                })
                              }
                            />
                            Change image on hover
                          </label>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedHoverImage}
                            placeholder="https://example.com/hover-image.jpg"
                            onChange={(event) =>
                              updateSelectedAttributes({ 'data-hover-src': event.target.value.trim() })
                            }
                          />
                        </div>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Alternative text</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedImageAlt}
                            onChange={(event) => updateSelectedAttributes({ alt: event.target.value })}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Image Title</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedImageTitle}
                            onChange={(event) => updateSelectedAttributes({ title: event.target.value })}
                          />
                        </label>
                        <div className="space-y-2">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedImageHref)}
                              onChange={(event) =>
                                updateSelectedAttributes({
                                  href: event.target.checked
                                    ? normalizeLinkInput(selectedImageHref || 'https://example.com')
                                    : '',
                                }, [INHERITED_SECTION_LINK_ATTR])
                              }
                            />
                            Add a link
                          </label>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedImageHref}
                            placeholder="https://example.com"
                            onChange={(event) => updateSelectedLinkAttribute('href', event.target.value)}
                          />
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedImageTarget}
                            onChange={(event) => updateSelectedLinkAttribute('target', event.target.value)}
                          >
                            <option value={DEFAULT_LINK_TARGET}>Same tab</option>
                            <option value="_blank">New tab</option>
                          </select>
                        </div>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">
                            Maximum picture width
                          </span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedImageMaxWidth}
                            placeholder="100% or 600px"
                            onChange={(event) =>
                              updateSelectedAttributes({
                                width: event.target.value.trim() ? pxValue(event.target.value) : '',
                              })
                            }
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Alignment</span>
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedImageAlign}
                            onChange={(event) => updateSelectedImageAlignment(event.target.value)}
                          >
                            <option value="left">Left</option>
                            <option value="center">Center</option>
                            <option value="right">Right</option>
                          </select>
                        </label>
                      </div>
                    ) : null}

                    {isButtonComponent ? (
                      <div className="space-y-3">
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Button text</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={activeTextEditValue !== null ? activeTextEditValue : selectedButtonText}
                            onChange={(event) => {
                              const val = event.target.value;
                              setActiveTextEditValue(val);
                              setComponentHtmlContent(selectedComponent, plainTextToHtml(val));
                              bumpSelectedComponent();
                            }}
                            onBlur={() => setActiveTextEditValue(null)}
                          />
                        </label>
                        <ColorField
                          label="Button color"
                          value={selectedButtonBackgroundColor}
                          placeholder="#0f766e"
                          onChange={(nextValue) =>
                            updateSelectedAttributes({ 'background-color': nextValue.trim() })
                          }
                        />
                        <ColorField
                          label="Button text color"
                          value={selectedButtonTextColor}
                          placeholder="#ffffff"
                          onChange={(nextValue) => updateSelectedAttributes({ color: nextValue.trim() })}
                        />
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Button size</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedButtonWidth}
                            placeholder="160px"
                            onChange={(event) =>
                              updateSelectedAttributes({
                                width: event.target.value.trim() ? pxValue(event.target.value) : '',
                              })
                            }
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Alignment</span>
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedButtonAlign}
                            onChange={(event) => updateSelectedAttributes({ align: event.target.value })}
                          >
                            <option value="left">Left</option>
                            <option value="center">Center</option>
                            <option value="right">Right</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Add a link</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedButtonHref}
                            placeholder="https://example.com"
                            onChange={(event) => updateSelectedLinkAttribute('href', event.target.value)}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Link target</span>
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedButtonTarget}
                            onChange={(event) => updateSelectedLinkAttribute('target', event.target.value)}
                          >
                            <option value={DEFAULT_LINK_TARGET}>Same tab</option>
                            <option value="_blank">New tab</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Title</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedButtonTitle}
                            onChange={(event) => updateSelectedAttributes({ title: event.target.value })}
                          />
                        </label>
                      </div>
                    ) : null}

                    {isSocialElement ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            className="inline-flex h-9 items-center justify-center rounded border border-slate-300 bg-white px-2 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50"
                            onClick={openImageManagerForSelectedImage}
                          >
                            Change icon
                          </button>
                        </div>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Icon URL</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedImageSrc}
                            onChange={(event) => updateSelectedAttributes({ src: event.target.value.trim() })}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Add a link</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedGenericHref}
                            placeholder="https://example.com"
                            onChange={(event) => updateSelectedLinkAttribute('href', event.target.value)}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Link target</span>
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedGenericTarget}
                            onChange={(event) => updateSelectedLinkAttribute('target', event.target.value)}
                          >
                            <option value={DEFAULT_LINK_TARGET}>Same tab</option>
                            <option value="_blank">New tab</option>
                          </select>
                        </label>
                      </div>
                    ) : null}

                    {isLinkableComponent &&
                    !isTextComponent &&
                    !isImageComponent &&
                    !isButtonComponent &&
                    !isSocialElement ? (
                      <div className="space-y-3">
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Add a link</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedGenericHref}
                            placeholder="https://example.com"
                            onChange={(event) => updateSelectedLinkAttribute('href', event.target.value)}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Link target</span>
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedGenericTarget}
                            onChange={(event) => updateSelectedLinkAttribute('target', event.target.value)}
                          >
                            <option value={DEFAULT_LINK_TARGET}>Same tab</option>
                            <option value="_blank">New tab</option>
                          </select>
                        </label>
                      </div>
                    ) : null}

                    {isSectionContainerComponent ? (
                      <div className="space-y-3 border-t border-slate-200 pt-3">
                        <div className="text-xs font-semibold text-[#0b6886]">Section link</div>
                        <div className="space-y-2">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={isSectionLinkEnabled}
                              onChange={(event) => {
                                if (!selectedComponent) {
                                  return;
                                }
                                applySectionLinkToComponent(selectedComponent, {
                                  href: event.target.checked
                                    ? selectedSectionLink || 'https://example.com'
                                    : '',
                                  target: selectedSectionLinkTarget,
                                });
                                keepComponentSelected(selectedComponent);
                              }}
                            />
                            Add a link
                          </label>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedSectionLink}
                            placeholder="https://example.com"
                            onChange={(event) => {
                              if (!selectedComponent) {
                                return;
                              }
                              applySectionLinkToComponent(selectedComponent, {
                                href: event.target.value,
                                target: selectedSectionLinkTarget,
                              });
                              keepComponentSelected(selectedComponent);
                            }}
                          />
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Link target</span>
                          <select
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedSectionLinkTarget}
                            onChange={(event) => {
                              if (!selectedComponent) {
                                return;
                              }
                              applySectionLinkToComponent(selectedComponent, {
                                href: selectedSectionLink,
                                target: event.target.value,
                              });
                              keepComponentSelected(selectedComponent);
                            }}
                          >
                            <option value={DEFAULT_LINK_TARGET}>Same tab</option>
                            <option value="_blank">New tab</option>
                          </select>
                        </div>
                      </div>
                    ) : null}

                    <div className="border-t border-slate-200 pt-3">
                      <div className="mb-2 text-xs font-semibold text-[#0b6886]">Component settings</div>
                      <div className="grid grid-cols-1 gap-3">
                        <ColorField
                          label="Background color"
                          value={selectedBackgroundColor}
                          placeholder="#ffffff"
                          onChange={(nextValue) => {
                            const normalizedValue = nextValue.trim();
                            if (isBackgroundCapableComponent) {
                              updateSelectedAttributes({ 'background-color': normalizedValue });
                            } else {
                              updateSelectedStyle({ 'background-color': normalizedValue });
                            }
                          }}
                        />
                        <div className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Background image</span>
                          {isSectionContainerComponent ? (
                            <div className="space-y-2">
                              <button
                                type="button"
                                className="inline-flex h-9 w-full items-center justify-center rounded border border-slate-300 bg-white px-2 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50"
                                onClick={openSectionBackgroundImagePicker}
                              >
                                {selectedBackgroundImage ? 'Change background image' : 'Select background image'}
                              </button>
                              {selectedBackgroundImage ? (
                                <div className="flex items-center gap-2">
                                  <div className="min-w-0 flex-1 truncate rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-600">
                                    {selectedBackgroundImage}
                                  </div>
                                  <button
                                    type="button"
                                    className="inline-flex h-8 items-center justify-center rounded border border-slate-300 px-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                    onClick={() => updateSelectedAttributes({ 'background-url': '' })}
                                  >
                                    Remove
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            <input
                              type="text"
                              className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                              value={selectedBackgroundImage}
                              placeholder="https://example.com/bg.png"
                              onChange={(event) => {
                                const nextUrl = event.target.value.trim();
                                if (isBackgroundCapableComponent) {
                                  updateSelectedAttributes({ 'background-url': nextUrl });
                                } else {
                                  updateSelectedStyle({
                                    'background-image': nextUrl ? toCssUrl(nextUrl) : '',
                                  });
                                }
                              }}
                            />
                          )}
                        </div>
                        {isSectionContainerComponent ? (
                          <label className="block">
                            <span className="mb-1 block text-xs font-semibold text-slate-700">Alignment</span>
                            <select
                              className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                              value={selectedSectionAlign}
                              onChange={(event) =>
                                updateSelectedAttributes({ 'text-align': event.target.value })
                              }
                            >
                              <option value="left">Left</option>
                              <option value="center">Center</option>
                              <option value="right">Right</option>
                            </select>
                          </label>
                        ) : null}
                        <div>
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Inner Padding</span>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                              value={selectedPaddingTop}
                              placeholder="Top"
                              onChange={(event) =>
                                updateSelectedAttributes({ 'padding-top': pxValue(event.target.value) })
                              }
                            />
                            <input
                              type="text"
                              className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                              value={selectedPaddingBottom}
                              placeholder="Bottom"
                              onChange={(event) =>
                                updateSelectedAttributes({ 'padding-bottom': pxValue(event.target.value) })
                              }
                            />
                            <input
                              type="text"
                              className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                              value={selectedPaddingLeft}
                              placeholder="Left"
                              onChange={(event) =>
                                updateSelectedAttributes({ 'padding-left': pxValue(event.target.value) })
                              }
                            />
                            <input
                              type="text"
                              className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                              value={selectedPaddingRight}
                              placeholder="Right"
                              onChange={(event) =>
                                updateSelectedAttributes({ 'padding-right': pxValue(event.target.value) })
                              }
                            />
                          </div>
                        </div>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Height</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedHeight}
                            onChange={(event) =>
                              updateSelectedAttributes({ height: pxValue(event.target.value) })
                            }
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Round corners</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedBorderRadius}
                            onChange={(event) =>
                              updateSelectedAttributes({ 'border-radius': pxValue(event.target.value) })
                            }
                          />
                        </label>
                        {isDividerComponent ? (
                          <ColorField
                            label="Divider color"
                            value={selectedDividerColor}
                            placeholder="#d1d5db"
                            onChange={(nextValue) =>
                              updateSelectedAttributes({ 'border-color': nextValue.trim() })
                            }
                          />
                        ) : null}
                        <ColorField
                          label="Border color"
                          value={selectedBorderColor}
                          placeholder="#000000"
                          onChange={(nextValue) =>
                            updateSelectedAttributes({
                              border: applyBorderColor(selectedBorder, nextValue),
                            })
                          }
                        />
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-slate-700">Contour</span>
                          <input
                            type="text"
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                            value={selectedBorder}
                            placeholder="1px solid #000000"
                            onChange={(event) => updateSelectedAttributes({ border: event.target.value.trim() })}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-md border border-slate-300 bg-white p-3 text-xs text-slate-600">
                    Select an element to see its settings.
                  </div>
                )}
                <div id={layoutTargets.traits} className="mt-3" />
              </div>
              <div className={cn(activeRightPanel === 'layers' ? 'block' : 'hidden')} id={layoutTargets.layers} />
            </div>
          </aside>
        </div>

        <style jsx global>{`
          .mjml-shell .gjs-editor,
          .mjml-shell .gjs-editor-cont,
          .mjml-shell .gjs-frame-wrapper {
            top: 0 !important;
            height: 100% !important;
          }

          .mjml-shell .gjs-toolbar {
            position: absolute !important;
            top: calc(var(--selected-comp-top, 0px) + var(--selected-comp-height, 0px) + 2px) !important;
            left: calc(var(--selected-comp-left, 0px) + var(--selected-comp-width, 0px)) !important;
            transform: translateX(-100%) !important;
            pointer-events: auto !important;
            z-index: 1000 !important;
          }
          .mjml-shell .gjs-highlighter {
            pointer-events: none !important;
          }
          .mjml-shell .gjs-badge {
            pointer-events: none !important;
          }
          .mjml-shell .gjs-placeholder {
            pointer-events: none !important;
          }

          .mjml-shell .gjs-editor-cont {
            background: transparent !important;
          }

          .mjml-shell .gjs-cv-canvas {
            background: transparent !important;
            width: 100% !important;
            height: 100% !important;
            top: 0 !important;
            left: 0 !important;
            right: 0 !important;
          }

          /* ── Native GrapesJS RTE toolbar is completely disabled ── */
          .mjml-shell .gjs-rte-toolbar,
          .mjml-shell .gjs-rte-actionbar {
            display: none !important;
            visibility: hidden !important;
            pointer-events: none !important;
            width: 0 !important;
            height: 0 !important;
            overflow: hidden !important;
          }

          .mjml-shell .gjs-frame-wrapper {
            width: 100% !important;
            max-width: 100% !important;
            background: transparent !important;
          }
          .mjml-shell .gjs-frame {
            width: 100% !important;
            height: 100% !important;
            background: transparent !important;
          }

          .mjml-shell .editor-pane-scroll {
            scrollbar-width: none;
            -ms-overflow-style: none;
          }

          .mjml-shell .editor-pane-scroll::-webkit-scrollbar {
            width: 0;
            height: 0;
            display: none;
          }

          .mjml-shell .gjs-pn-panels,
          .mjml-shell .gjs-pn-views-container,
          .mjml-shell .gjs-pn-options,
          .mjml-shell .gjs-pn-devices-c,
          .mjml-shell .gjs-pn-views,
          .mjml-shell .gjs-pn-buttons {
            display: none !important;
          }

          .mjml-shell .gjs-blocks-c {
            padding: 0 !important;
          }

          .mjml-shell .gjs-block {
            width: 100% !important;
            min-height: 74px !important;
            margin: 0 0 8px !important;
            border: 1px solid #cdd7df !important;
            border-radius: 8px !important;
            background: #ffffff !important;
            box-shadow: none !important;
          }

          .mjml-shell .gjs-block:hover {
            border-color: #56b7da !important;
            background: #f4fbfe !important;
          }

          .mjml-shell .gjs-block-label {
            color: #31556a !important;
            font-size: 12px !important;
            font-weight: 600 !important;
          }

          .mjml-shell .gjs-sm-sector-title,
          .mjml-shell .gjs-trt-trait__label,
          .mjml-shell .gjs-layer-title {
            color: #334155 !important;
          }

          .mjml-shell .gjs-sm-sector-title,
          .mjml-shell .gjs-sm-label,
          .mjml-shell .gjs-sm-property,
          .mjml-shell .gjs-sm-clear,
          .mjml-shell .gjs-trt-trait,
          .mjml-shell .gjs-trt-trait__label,
          .mjml-shell .gjs-label,
          .mjml-shell .gjs-field,
          .mjml-shell .gjs-field input,
          .mjml-shell .gjs-field select,
          .mjml-shell .gjs-field textarea,
          .mjml-shell .gjs-layer,
          .mjml-shell .gjs-layer-title,
          .mjml-shell .gjs-layer-name {
            color: #111827 !important;
          }

          .mjml-shell .gjs-field input,
          .mjml-shell .gjs-field select,
          .mjml-shell .gjs-field textarea {
            background: #ffffff !important;
            color: #111827 !important;
            -webkit-text-fill-color: #111827 !important;
            opacity: 1 !important;
          }

          .mjml-shell .gjs-field input::placeholder,
          .mjml-shell .gjs-field textarea::placeholder {
            color: #374151 !important;
            opacity: 1 !important;
          }

          .mjml-shell .gjs-field input:disabled,
          .mjml-shell .gjs-field select:disabled,
          .mjml-shell .gjs-field textarea:disabled,
          .mjml-shell .gjs-field input[readonly],
          .mjml-shell .gjs-field textarea[readonly] {
            color: #111827 !important;
            -webkit-text-fill-color: #111827 !important;
            opacity: 1 !important;
          }

          .mjml-shell .gjs-one-bg,
          .mjml-shell .gjs-two-color,
          .mjml-shell .gjs-three-bg,
          .mjml-shell .gjs-four-color {
            background: transparent !important;
            color: inherit !important;
          }

          .mjml-shell .gjs-sm-properties,
          .mjml-shell .gjs-traits-c,
          .mjml-shell .gjs-layers {
            background: #f3f6f8 !important;
          }

          .mjml-shell .gjs-mdl-container {
            background: rgb(15 23 42 / 0.32) !important;
          }

          .mjml-shell .gjs-mdl-dialog {
            width: min(850px, calc(100vw - 48px)) !important;
            border: 1px solid #e2e8f0 !important;
            border-radius: 10px !important;
            background: #ffffff !important;
            color: #111827 !important;
            box-shadow: 0 24px 60px rgb(15 23 42 / 0.24) !important;
            overflow: hidden !important;
          }

          .mjml-shell .gjs-mdl-header {
            display: flex !important;
            align-items: center !important;
            min-height: 48px !important;
            border-bottom: 1px solid #e2e8f0 !important;
            padding: 12px 16px !important;
            background: #ffffff !important;
          }

          .mjml-shell .gjs-mdl-title {
            color: #0f172a !important;
            font-size: 16px !important;
            font-weight: 700 !important;
          }

          .mjml-shell .gjs-mdl-btn-close {
            top: 10px !important;
            right: 14px !important;
            color: #94a3b8 !important;
            opacity: 1 !important;
          }

          .mjml-shell .gjs-mdl-content {
            padding: 16px !important;
          }

          .mjml-shell .gjs-am-assets-cont,
          .mjml-shell .gjs-am-file-uploader,
          .mjml-shell .gjs-am-assets {
            background: #ffffff !important;
            color: #111827 !important;
          }

          .mjml-shell .gjs-am-add-asset {
            display: none !important;
          }

          .mjml-shell .gjs-am-file-uploader {
            width: 56% !important;
            padding-right: 16px !important;
          }

          .mjml-shell .gjs-am-file-uploader > form {
            min-height: 328px !important;
            border: 2px dashed #0f172a !important;
            border-radius: 8px !important;
            background: #f8fafc !important;
            color: #0f172a !important;
            overflow: hidden !important;
          }

          .mjml-shell .gjs-am-file-uploader #gjs-am-title {
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
            height: 100% !important;
            padding: 0 !important;
            color: #0f172a !important;
            font-size: 14px !important;
            font-weight: 500 !important;
          }

          .mjml-shell .gjs-am-file-uploader > form #gjs-am-uploadFile {
            min-height: 328px !important;
            padding: 0 !important;
            cursor: pointer !important;
          }

          .mjml-shell .gjs-am-assets-cont {
            width: 44% !important;
            height: 368px !important;
            border: 1px solid #e2e8f0 !important;
            border-radius: 8px !important;
            padding: 10px !important;
            overflow: hidden !important;
          }

          .mjml-shell .gjs-am-assets-header {
            padding: 0 0 8px !important;
            color: #475569 !important;
            font-size: 12px !important;
            font-weight: 700 !important;
            text-transform: uppercase !important;
          }

          .mjml-shell .gjs-am-assets {
            height: 318px !important;
            display: block !important;
            overflow-y: auto !important;
          }

          .mjml-shell .gjs-am-asset {
            display: flex !important;
            align-items: center !important;
            gap: 10px !important;
            width: 100% !important;
            margin: 0 0 8px !important;
            padding: 8px !important;
            border: 1px solid #e2e8f0 !important;
            border-radius: 8px !important;
            background: #ffffff !important;
            transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease !important;
          }

          .mjml-shell .gjs-am-asset:hover {
            border-color: #0b6886 !important;
            box-shadow: 0 8px 20px rgb(15 23 42 / 0.12) !important;
            transform: translateY(-1px) !important;
          }

          .mjml-shell .gjs-am-preview-cont {
            width: 86px !important;
            height: 70px !important;
            flex: 0 0 86px !important;
            border-radius: 6px !important;
            background: #f1f5f9 !important;
          }

          .mjml-shell .gjs-am-meta {
            width: auto !important;
            min-width: 0 !important;
            padding: 0 !important;
            color: #0f172a !important;
            font-size: 12px !important;
            font-weight: 600 !important;
            line-height: 1.35 !important;
          }

          .mjml-shell .gjs-am-meta > div {
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            word-break: break-word !important;
          }

          .mjml-shell .gjs-am-add-asset input,
          .mjml-shell .gjs-am-add-asset button,
          .mjml-shell .gjs-am-file-uploader {
            color: #111827 !important;
            background: #ffffff !important;
            border-color: #cbd5e1 !important;
            opacity: 1 !important;
          }

          .mjml-shell .gjs-template-image-manager-button {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            min-height: 36px !important;
            margin: 0 0 12px !important;
            padding: 0 14px !important;
            border: 1px solid #0b6886 !important;
            border-radius: 6px !important;
            background: #0b6886 !important;
            color: #ffffff !important;
            font-size: 13px !important;
            font-weight: 700 !important;
            line-height: 1 !important;
            cursor: pointer !important;
            opacity: 1 !important;
          }

          .mjml-shell .gjs-template-image-manager-button:hover {
            background: #07516a !important;
          }
        `}</style>

        {/* ── Custom React-based floating RTE toolbar ── */}
        {isCustomRteToolbarVisible && customRteToolbarPos && !isTextLinkDialogOpen && !previewMode && (
          <div
            id="custom-rte-floating-toolbar"
            onMouseDown={(e) => {
              // Prevent stealing focus from iframe contenteditable
              const target = e.target as HTMLElement;
              if (target.closest('select')) {
                e.stopPropagation();
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              prepareRteSelection();
            }}
            style={{
              position: 'fixed',
              top: customRteToolbarPos.top,
              left: customRteToolbarPos.left,
              transform: 'translateX(-50%)',
              zIndex: 99999,
              display: 'flex',
              flexWrap: 'nowrap',
              gap: '3px',
              padding: '4px 6px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              background: '#f1f5f9',
              boxShadow: '0 4px 24px rgba(0,0,0,0.13), 0 1.5px 6px rgba(0,0,0,0.08)',
              maxWidth: 'calc(100vw - 16px)',
              overflowX: 'auto',
              overflowY: 'hidden',
              pointerEvents: 'auto',
            }}
          >
            {/* Text Style Select */}
            <select
              className="custom-rte-select"
              defaultValue="p"
              onChange={(e) => {
                execRteCommand('formatBlock', `<${e.target.value}>`);
              }}
              style={selectStyle}
            >
              <option value="p">Paragraph</option>
              <option value="h1">Heading 1</option>
              <option value="h2">Heading 2</option>
              <option value="h3">Heading 3</option>
              <option value="pre">Preformatted</option>
            </select>

            {/* Font Size Select */}
            <select
              className="custom-rte-select"
              defaultValue="3"
              onChange={(e) => {
                execRteCommand('fontSize', e.target.value);
              }}
              style={selectStyle}
            >
              <option value="2">12px</option>
              <option value="3">14px</option>
              <option value="4">16px</option>
              <option value="5">18px</option>
              <option value="6">24px</option>
            </select>

            {/* Font Family Select */}
            <select
              className="custom-rte-select"
              defaultValue="Arial"
              onChange={(e) => {
                execRteCommand('fontName', e.target.value);
              }}
              style={selectStyle}
            >
              <option value="Arial">Arial</option>
              <option value="Helvetica">Helvetica</option>
              <option value="'Times New Roman'">Times New Roman</option>
              <option value="Georgia">Georgia</option>
              <option value="Tahoma">Tahoma</option>
              <option value="Verdana">Verdana</option>
            </select>

            <span style={separatorStyle} />

            {/* Bold */}
            <button type="button" title="Bold" style={btnStyle} onClick={() => execRteCommand('bold')}>
              <b>B</b>
            </button>
            {/* Italic */}
            <button type="button" title="Italic" style={btnStyle} onClick={() => execRteCommand('italic')}>
              <i>I</i>
            </button>
            {/* Underline */}
            <button type="button" title="Underline" style={btnStyle} onClick={() => execRteCommand('underline')}>
              <u>U</u>
            </button>
            {/* Strikethrough */}
            <button type="button" title="Strikethrough" style={btnStyle} onClick={() => execRteCommand('strikeThrough')}>
              <s>S</s>
            </button>

            <span style={separatorStyle} />

            {/* Align left */}
            <button type="button" title="Align left" style={btnStyle} onClick={() => execRteCommand('justifyLeft')}>
              &#8676;
            </button>
            {/* Align center */}
            <button type="button" title="Align center" style={btnStyle} onClick={() => execRteCommand('justifyCenter')}>
              &#8596;
            </button>
            {/* Align right */}
            <button type="button" title="Align right" style={btnStyle} onClick={() => execRteCommand('justifyRight')}>
              &#8677;
            </button>

            <span style={separatorStyle} />

            {/* Number list */}
            <button type="button" title="Number list" style={btnStyle} onClick={() => execRteCommand('insertOrderedList')}>
              1.
            </button>
            {/* Bullet list */}
            <button type="button" title="Bullet list" style={btnStyle} onClick={() => execRteCommand('insertUnorderedList')}>
              &#8226;
            </button>
            {/* Outdent */}
            <button type="button" title="Outdent" style={btnStyle} onClick={() => execRteCommand('outdent')}>
              &#8672;
            </button>
            {/* Indent */}
            <button type="button" title="Indent" style={btnStyle} onClick={() => execRteCommand('indent')}>
              &#8674;
            </button>

            <span style={separatorStyle} />

            {/* Insert link */}
            <button
              type="button"
              title="Insert link"
              style={btnStyle}
              onMouseDown={(e) => {
                // Use onMouseDown to open the link modal before the browser's focusout
                // event fires and collapses the selection. This fixes the double-click
                // requirement on the link button.
                e.preventDefault();
                e.stopPropagation();
                const selection = prepareRteSelection();
                const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
                const currentHref = getAnchorHrefFromRange(range);
                openLinkDialog({
                  rte: {
                    exec: (cmd: string, val?: string) => execRteCommand(cmd, val),
                    insertHTML: (html: string) => insertRteHtml(html),
                    selection: () => prepareRteSelection(),
                  },
                  range,
                  currentHref,
                });
              }}
            >
              &#128279;
            </button>
            {/* Remove link */}
            <button
              type="button"
              title="Remove link"
              style={btnStyle}
              onClick={() => {
                execRteCommand('unlink');
                syncMjTextModelFromRenderedDom(selectedComponentRef.current);
              }}
            >
              &#128683;
            </button>

            <span style={separatorStyle} />

            {/* Variables Select */}
            <select
              className="custom-rte-select"
              value=""
              onChange={(e) => {
                const val = e.target.value;
                if (!val) return;
                const selectedText = prepareRteSelection()?.toString() ?? '';
                insertRteHtml(selectedText ? `${selectedText}${val}` : val);
                e.target.value = '';
              }}
              style={selectStyle}
            >
              <option value="">Variables</option>
              {RTE_VARIABLES.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>

            <span style={separatorStyle} />

            {/* Close / Cancel */}
            <button
              type="button"
              title="Close toolbar"
              style={{ ...btnStyle, color: '#ef4444', fontWeight: 700 }}
              onClick={() => closeRteToolbar()}
            >
              &#10005;
            </button>
          </div>
        )}

        <TemplateImagePickerDialog
          open={isImagePickerOpen}
          onOpenChange={(open) => {
            setIsImagePickerOpen(open);
            if (!open) {
              setImagePickerMode('image');
              sectionBackgroundTargetRef.current = null;
              imageReplaceTargetRef.current = null;
            }
          }}
          onSelectImage={(imageUrl) => applyImageManagerSelection(imageUrl)}
        />

        {isTextLinkDialogOpen ? (
          <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/45 p-4">
            <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
              <div className="text-lg font-semibold text-slate-900">Edit Text Link</div>
              <div className="mt-3 text-sm text-slate-600">
                Add or update the link for selected text or the whole text block.
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <label className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">
                  <input
                    type="radio"
                    name="link-mode-full"
                    checked={linkDialogMode === 'text'}
                    onChange={() => {
                      setLinkDialogError('');
                      setLinkDialogMode('text');
                    }}
                  />
                  Selected text
                </label>
                <label
                  className={cn(
                    'inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold',
                    linkDialogCanUseBlockMode
                      ? 'border-slate-300 text-slate-700'
                      : 'border-slate-200 text-slate-400',
                  )}
                >
                  <input
                    type="radio"
                    name="link-mode-full"
                    checked={linkDialogMode === 'block'}
                    disabled={!linkDialogCanUseBlockMode}
                    onChange={() => {
                      setLinkDialogError('');
                      setLinkDialogMode('block');
                    }}
                  />
                  Whole text block
                </label>
              </div>
              <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-xs font-semibold text-slate-700">Selected text</div>
                <div className="mt-1 text-xs text-slate-600">
                  {linkDialogSelectedText || 'No text selected'}
                </div>
              </div>
              {linkDialogCanUseBlockMode ? (
                <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-xs font-semibold text-slate-700">Block text</div>
                  <div className="mt-1 text-xs text-slate-600 line-clamp-3">
                    {linkDialogBlockText || 'No block text found'}
                  </div>
                </div>
              ) : null}
              <label className="mt-4 block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">Link URL</span>
                <input
                  ref={linkDialogInputRef}
                  type="text"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                  placeholder="https://example.com"
                  value={linkDialogUrl}
                  onChange={(event) => {
                    setLinkDialogError('');
                    setLinkDialogUrl(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      handleLinkDialogSave();
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      closeTextLinkDialog();
                    }
                  }}
                />
              </label>
              {linkDialogError ? (
                <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {linkDialogError}
                </div>
              ) : null}
              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  className="inline-flex h-9 items-center justify-center rounded-md border border-rose-300 bg-rose-50 px-3 text-sm font-semibold text-rose-700 hover:bg-rose-100"
                  onClick={handleLinkDialogRemove}
                >
                  Remove link
                </button>
                <button
                  type="button"
                  className="inline-flex h-9 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  onClick={closeTextLinkDialog}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="inline-flex h-9 items-center justify-center rounded-md border border-[#0b6886] bg-[#0b6886] px-3 text-sm font-semibold text-white hover:bg-[#07516a]"
                  onClick={handleLinkDialogSave}
                >
                  Save link
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {isImageLinkDialogOpen ? (
          <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/45 p-4">
            <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
              <div className="text-lg font-semibold text-slate-900">Edit Image Link</div>
              <div className="mt-3 text-sm text-slate-600">
                Add or update the link for the selected image.
              </div>
              <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-xs font-semibold text-slate-700">Image details</div>
                <div className="mt-1 text-xs text-slate-600 line-clamp-3">
                  {imageLinkDialogDetails || 'Selected image'}
                </div>
              </div>
              <label className="mt-4 block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">Link URL</span>
                <input
                  ref={imageLinkDialogInputRef}
                  type="text"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                  placeholder="https://example.com"
                  value={imageLinkDialogUrl}
                  onChange={(event) => {
                    setImageLinkDialogError('');
                    setImageLinkDialogUrl(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      handleImageLinkDialogSave();
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      closeImageLinkDialog();
                    }
                  }}
                />
              </label>
              <label className="mt-3 block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">Link target</span>
                <select
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                  value={imageLinkDialogTarget}
                  onChange={(event) => {
                    setImageLinkDialogError('');
                    setImageLinkDialogTarget(event.target.value);
                  }}
                >
                  <option value={DEFAULT_LINK_TARGET}>Same tab</option>
                  <option value="_blank">New tab</option>
                </select>
              </label>
              {imageLinkDialogError ? (
                <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {imageLinkDialogError}
                </div>
              ) : null}
              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  className="inline-flex h-9 items-center justify-center rounded-md border border-rose-300 bg-rose-50 px-3 text-sm font-semibold text-rose-700 hover:bg-rose-100"
                  onClick={handleImageLinkDialogRemove}
                >
                  Remove link
                </button>
                <button
                  type="button"
                  className="inline-flex h-9 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  onClick={closeImageLinkDialog}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="inline-flex h-9 items-center justify-center rounded-md border border-[#0b6886] bg-[#0b6886] px-3 text-sm font-semibold text-white hover:bg-[#07516a]"
                  onClick={handleImageLinkDialogSave}
                >
                  Save link
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn("mjml-editor-theme space-y-3", anyModalActive && "modal-active")}>
      {showHelpText ? (
        <div className="rounded-md border border-slate-300 bg-slate-100 p-3 text-xs text-slate-700">
          Professional drag-and-drop mode: left blocks, center canvas, right style panel. Saved
          template keeps both compiled HTML and source MJML.
        </div>
      ) : null}
      <div className="h-[720px] overflow-hidden rounded-md border border-slate-300 bg-slate-50">
        <div ref={containerRef} className="h-full w-full" />
      </div>
      <style jsx global>{`
        .mjml-editor-theme .gjs-one-bg {
          background-color: #f8fafc;
        }

        .mjml-editor-theme .gjs-two-color {
          color: #334155;
        }

        .mjml-editor-theme .gjs-toolbar {
          position: absolute !important;
          top: calc(var(--selected-comp-top, 0px) + var(--selected-comp-height, 0px) + 2px) !important;
          left: calc(var(--selected-comp-left, 0px) + var(--selected-comp-width, 0px)) !important;
          transform: translateX(-100%) !important;
          pointer-events: auto !important;
          z-index: 1000 !important;
        }
        .mjml-editor-theme .gjs-highlighter {
          pointer-events: none !important;
        }
        .mjml-editor-theme .gjs-badge {
          pointer-events: none !important;
        }
        .mjml-editor-theme .gjs-placeholder {
          pointer-events: none !important;
        }

        .mjml-editor-theme .gjs-three-bg {
          background-color: #0f766e;
          color: #ffffff;
        }

        .mjml-editor-theme .gjs-four-color,
        .mjml-editor-theme .gjs-four-color-h:hover {
          color: #0f766e;
        }

        .mjml-editor-theme .gjs-pn-panel {
          border-color: #cbd5e1;
        }

        .mjml-editor-theme .gjs-block {
          border-color: #cbd5e1;
          background: #ffffff;
        }

        .mjml-editor-theme .gjs-mdl-dialog {
          background: #ffffff;
          color: #0f172a;
        }

        .mjml-editor-theme.modal-active #custom-rte-floating-toolbar,
        .mjml-editor-theme.modal-active .gjs-toolbar,
        .mjml-editor-theme.modal-active .gjs-rte-toolbar,
        .mjml-editor-theme.modal-active .gjs-highlighter,
        .mjml-editor-theme.modal-active .gjs-badge {
          display: none !important;
          opacity: 0 !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }
      `}</style>

      <TemplateImagePickerDialog
        open={isImagePickerOpen}
        onOpenChange={(open) => {
          setIsImagePickerOpen(open);
          if (!open) {
            setImagePickerMode('image');
            sectionBackgroundTargetRef.current = null;
            imageReplaceTargetRef.current = null;
          }
        }}
        onSelectImage={(imageUrl) => applyImageManagerSelection(imageUrl)}
      />

      {isTextLinkDialogOpen ? (
        <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="text-lg font-semibold text-slate-900">Edit Text Link</div>
            <div className="mt-3 text-sm text-slate-600">
              Add or update the link for selected text or the whole text block.
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <label className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">
                <input
                  type="radio"
                  name="link-mode-compact"
                  checked={linkDialogMode === 'text'}
                  onChange={() => {
                    setLinkDialogError('');
                    setLinkDialogMode('text');
                  }}
                />
                Selected text
              </label>
              <label
                className={cn(
                  'inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold',
                  linkDialogCanUseBlockMode
                    ? 'border-slate-300 text-slate-700'
                    : 'border-slate-200 text-slate-400',
                )}
              >
                <input
                  type="radio"
                  name="link-mode-compact"
                  checked={linkDialogMode === 'block'}
                  disabled={!linkDialogCanUseBlockMode}
                  onChange={() => {
                    setLinkDialogError('');
                    setLinkDialogMode('block');
                  }}
                />
                Whole text block
              </label>
            </div>
            <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-xs font-semibold text-slate-700">Selected text</div>
              <div className="mt-1 text-xs text-slate-600">
                {linkDialogSelectedText || 'No text selected'}
              </div>
            </div>
            {linkDialogCanUseBlockMode ? (
              <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-xs font-semibold text-slate-700">Block text</div>
                <div className="mt-1 text-xs text-slate-600 line-clamp-3">
                  {linkDialogBlockText || 'No block text found'}
                </div>
              </div>
            ) : null}
            <label className="mt-4 block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Link URL</span>
              <input
                ref={linkDialogInputRef}
                type="text"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                placeholder="https://example.com"
                value={linkDialogUrl}
                onChange={(event) => {
                  setLinkDialogError('');
                  setLinkDialogUrl(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleLinkDialogSave();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    closeTextLinkDialog();
                  }
                }}
              />
            </label>
            {linkDialogError ? (
              <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {linkDialogError}
              </div>
            ) : null}
            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className="inline-flex h-9 items-center justify-center rounded-md border border-rose-300 bg-rose-50 px-3 text-sm font-semibold text-rose-700 hover:bg-rose-100"
                onClick={handleLinkDialogRemove}
              >
                Remove link
              </button>
              <button
                type="button"
                className="inline-flex h-9 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                onClick={closeTextLinkDialog}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inline-flex h-9 items-center justify-center rounded-md border border-[#0b6886] bg-[#0b6886] px-3 text-sm font-semibold text-white hover:bg-[#07516a]"
                onClick={handleLinkDialogSave}
              >
                Save link
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {isImageLinkDialogOpen ? (
        <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="text-lg font-semibold text-slate-900">Edit Image Link</div>
            <div className="mt-3 text-sm text-slate-600">
              Add or update the link for the selected image.
            </div>
            <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-xs font-semibold text-slate-700">Image details</div>
              <div className="mt-1 text-xs text-slate-600 line-clamp-3">
                {imageLinkDialogDetails || 'Selected image'}
              </div>
            </div>
            <label className="mt-4 block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Link URL</span>
              <input
                ref={imageLinkDialogInputRef}
                type="text"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                placeholder="https://example.com"
                value={imageLinkDialogUrl}
                onChange={(event) => {
                  setImageLinkDialogError('');
                  setImageLinkDialogUrl(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleImageLinkDialogSave();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    closeImageLinkDialog();
                  }
                }}
              />
            </label>
            <label className="mt-3 block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Link target</span>
              <select
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0b6886]"
                value={imageLinkDialogTarget}
                onChange={(event) => {
                  setImageLinkDialogError('');
                  setImageLinkDialogTarget(event.target.value);
                }}
              >
                <option value={DEFAULT_LINK_TARGET}>Same tab</option>
                <option value="_blank">New tab</option>
              </select>
            </label>
            {imageLinkDialogError ? (
              <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {imageLinkDialogError}
              </div>
            ) : null}
            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className="inline-flex h-9 items-center justify-center rounded-md border border-rose-300 bg-rose-50 px-3 text-sm font-semibold text-rose-700 hover:bg-rose-100"
                onClick={handleImageLinkDialogRemove}
              >
                Remove link
              </button>
              <button
                type="button"
                className="inline-flex h-9 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                onClick={closeImageLinkDialog}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inline-flex h-9 items-center justify-center rounded-md border border-[#0b6886] bg-[#0b6886] px-3 text-sm font-semibold text-white hover:bg-[#07516a]"
                onClick={handleImageLinkDialogSave}
              >
                Save link
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
