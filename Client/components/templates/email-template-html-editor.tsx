'use client';

import { Eye, ImagePlus } from 'lucide-react';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { LayoutTemplateEditor } from '@/components/templates/layout-template-editor';
import { TemplateImagePickerDialog } from '@/components/templates/template-image-picker-dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface EmailTemplateHtmlEditorProps {
  value: string;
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

type HtmlEditorMode = 'code' | 'design' | 'preview';

const EDITOR_MODES: Array<{ key: HtmlEditorMode; label: string }> = [
  { key: 'code', label: 'Code' },
  { key: 'design', label: 'Drag&Drop' },
  { key: 'preview', label: 'Preview' },
];

const MODE_BUTTON =
  'inline-flex h-8 items-center gap-1 rounded-md border px-3 text-xs font-semibold';
const MODE_BUTTON_ACTIVE = 'border-[#99d9f0] bg-[#cfeef9] text-[#0a4f68]';
const MODE_BUTTON_IDLE = 'border-[#1d718d] bg-[#0f5b76] text-white hover:bg-[#0c6784]';
const ACTION_BUTTON =
  'h-8 border-[#1d718d] bg-[#0f5b76] text-xs font-semibold text-white hover:bg-[#0c6784] hover:text-white';

export function EmailTemplateHtmlEditor({
  value,
  onChange,
  designJson,
  onDesignChange,
  mjmlValue,
  onMjmlChange,
  onUserEdit,
  headerActions,
  previewHeaderActions,
  fullHeight = false,
  showHelpText = true,
}: EmailTemplateHtmlEditorProps) {
  const [mode, setMode] = useState<HtmlEditorMode>('code');
  const [isImagePickerOpen, setIsImagePickerOpen] = useState(false);
  const fullHeightTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const compactTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const previewDocument = useMemo(() => {
    const source = value.trim();
    if (!source) {
      return '<!doctype html><html><head><meta charset="utf-8" /></head><body style="font-family:Arial,sans-serif;color:#111827;padding:20px;background:#ffffff;">Start writing or paste HTML on the left to preview it here in real time.</body></html>';
    }

    if (/<html[\s>]/i.test(source)) {
      return source;
    }

    return `<!doctype html><html><head><meta charset="utf-8" /></head><body>${source}</body></html>`;
  }, [value]);

  const emitChange = (nextValue: string) => {
    onChange(nextValue);
    onUserEdit?.();
  };

  const handleInsertImage = (url: string) => {
    const imageSnippet = `<img src="${url}" alt="" style="max-width:100%;height:auto;" />`;
    const activeTextarea = fullHeight
      ? fullHeightTextareaRef.current
      : mode === 'code'
        ? compactTextareaRef.current
        : null;

    if (!activeTextarea) {
      const nextValue = value.trim().length > 0 ? `${value}\n${imageSnippet}` : imageSnippet;
      emitChange(nextValue);
      return;
    }

    const selectionStart = activeTextarea.selectionStart ?? value.length;
    const selectionEnd = activeTextarea.selectionEnd ?? value.length;
    const nextValue = `${value.slice(0, selectionStart)}${imageSnippet}${value.slice(selectionEnd)}`;

    emitChange(nextValue);

    requestAnimationFrame(() => {
      activeTextarea.focus();
      const cursor = selectionStart + imageSnippet.length;
      activeTextarea.setSelectionRange(cursor, cursor);
    });
  };

  if (fullHeight) {
    if (mode === 'design') {
      return (
        <div className="html-editor-shell flex h-full min-h-[68vh] flex-1 flex-col bg-slate-100 p-3 text-slate-800">
          <LayoutTemplateEditor
            value={value}
            contentMode="html"
            onChange={onChange}
            designJson={designJson}
            onDesignChange={onDesignChange}
            mjmlValue={mjmlValue}
            onMjmlChange={onMjmlChange}
            onUserEdit={onUserEdit}
            headerActions={
              <>
                {headerActions}
                <Button
                  type="button"
                  variant="outline"
                  className={ACTION_BUTTON}
                  onClick={() => setMode('code')}
                >
                  Code
                </Button>
              </>
            }
            previewHeaderActions={previewHeaderActions}
            fullHeight
          />
        </div>
      );
    }

    const isPreviewMode = mode === 'preview';

    return (
      <div className="html-editor-shell flex h-full min-h-[68vh] flex-1 flex-col gap-3 bg-slate-100 p-3 text-slate-800">
        <div className="mjml-shell__topbar flex items-center justify-between gap-3 border-b border-[#0c5f79] bg-[#064a63] px-4 py-2 text-white">
          <div className="text-sm font-semibold">Template Editor</div>
          <div className="flex flex-wrap items-center gap-2">
            {headerActions ? <div className="mr-2 flex items-center gap-2">{headerActions}</div> : null}
            {EDITOR_MODES.map((editorMode) => (
              <button
                key={editorMode.key}
                type="button"
                className={cn(
                  MODE_BUTTON,
                  mode === editorMode.key ? MODE_BUTTON_ACTIVE : MODE_BUTTON_IDLE,
                )}
                onClick={() => setMode(editorMode.key)}
              >
                {editorMode.key === 'preview' ? <Eye className="h-3.5 w-3.5" /> : null}
                {editorMode.label}
              </button>
            ))}
            <Button
              type="button"
              variant="outline"
              className={ACTION_BUTTON}
              onClick={() => setIsImagePickerOpen(true)}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              Insert image
            </Button>
          </div>
        </div>

        {showHelpText ? (
          <div className="rounded-md border border-slate-300 bg-slate-100 p-3 text-xs text-slate-700">
            Use inline CSS for best compatibility across email clients. Avoid JavaScript and iframe
            tags. Switch to Drag &amp; Drop to edit this template without touching the code.
          </div>
        ) : null}

        {!isPreviewMode ? (
          <div className="grid min-h-0 flex-1 gap-3 p-4 md:grid-cols-2">
            <section className="flex min-h-[62vh] flex-col overflow-hidden rounded-xl border border-slate-300 bg-white">
              <div className="border-b px-4 py-3 text-sm font-semibold text-slate-700">Code</div>
              <textarea
                ref={fullHeightTextareaRef}
                rows={1}
                className="h-full min-h-[58vh] flex-1 resize-none bg-white px-4 py-3 font-mono text-sm text-slate-900 outline-none"
                placeholder="<!doctype html><html><body>...</body></html>"
                value={value}
                onChange={(event) => emitChange(event.target.value)}
              />
            </section>

            <section className="flex min-h-[62vh] flex-col overflow-hidden rounded-xl border border-slate-300 bg-white">
              <div className="border-b px-4 py-3 text-sm font-semibold text-slate-700">
                Live preview
              </div>
              <iframe
                title="HTML template live preview"
                className="h-full min-h-[58vh] w-full flex-1 border-0 bg-white"
                sandbox=""
                srcDoc={previewDocument}
              />
            </section>
          </div>
        ) : (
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
        )}

        <TemplateImagePickerDialog
          open={isImagePickerOpen}
          onOpenChange={setIsImagePickerOpen}
          onSelectImage={(imageUrl) => handleInsertImage(imageUrl)}
        />
      </div>
    );
  }

  return (
    <div className="html-editor-shell space-y-3 rounded-md border border-slate-300 bg-slate-100 p-3 text-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-[#0c5f79] bg-[#064a63] p-1">
          {EDITOR_MODES.map((editorMode) => (
            <button
              key={editorMode.key}
              type="button"
              className={cn(
                'inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-semibold transition',
                mode === editorMode.key
                  ? 'bg-white text-[#0a4f68]'
                  : 'text-white hover:bg-[#0d5a75]',
              )}
              onClick={() => setMode(editorMode.key)}
            >
              {editorMode.key === 'preview' ? <Eye className="h-3.5 w-3.5" /> : null}
              {editorMode.label}
            </button>
          ))}
        </div>

        {mode === 'design' ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={ACTION_BUTTON}
            onClick={() => setIsImagePickerOpen(true)}
          >
            <ImagePlus className="h-4 w-4" />
            Insert image
          </Button>
        )}
      </div>

      {showHelpText ? (
        <div className="rounded-md border border-slate-300 bg-slate-100 p-3 text-xs text-slate-700">
          Use inline CSS for best compatibility across email clients. Avoid JavaScript and iframe
          tags. Switch to Drag &amp; Drop to edit this template without touching the code.
        </div>
      ) : null}

      {mode === 'code' ? (
        <textarea
          ref={compactTextareaRef}
          rows={16}
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
          placeholder="<!doctype html><html><body>...</body></html>"
          value={value}
          onChange={(event) => emitChange(event.target.value)}
        />
      ) : mode === 'design' ? (
        <LayoutTemplateEditor
          value={value}
          contentMode="html"
          onChange={onChange}
          designJson={designJson}
          onDesignChange={onDesignChange}
          mjmlValue={mjmlValue}
          onMjmlChange={onMjmlChange}
          onUserEdit={onUserEdit}
          previewHeaderActions={previewHeaderActions}
        />
      ) : (
        <iframe
          title="HTML template preview"
          className="h-[62vh] min-h-[420px] w-full rounded-xl border border-slate-300 bg-white"
          sandbox=""
          srcDoc={previewDocument}
        />
      )}

      <TemplateImagePickerDialog
        open={isImagePickerOpen}
        onOpenChange={setIsImagePickerOpen}
        onSelectImage={(imageUrl) => handleInsertImage(imageUrl)}
      />
    </div>
  );
}
