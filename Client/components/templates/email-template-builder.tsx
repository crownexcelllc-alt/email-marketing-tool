'use client';

import dynamic from 'next/dynamic';
import { useMemo, useRef, useState } from 'react';
import 'react-quill-new/dist/quill.snow.css';

// Dynamically import ReactQuill to avoid SSR issues
const ReactQuill = dynamic(() => import('react-quill-new'), {
  ssr: false,
  loading: () => <div className="h-[400px] w-full animate-pulse rounded-md bg-zinc-100" />,
});

interface EmailTemplateBuilderProps {
  value: string;
  onChange: (value: string) => void;
}

const MODULES = {
  toolbar: [
    [{ header: [1, 2, 3, 4, 5, 6, false] }],
    ['bold', 'italic', 'underline', 'strike'],
    [{ color: [] }, { background: [] }],
    [{ list: 'ordered' }, { list: 'bullet' }],
    [{ align: [] }],
    ['link', 'image'],
    ['clean'],
  ],
};

const FORMATS = [
  'header',
  'bold',
  'italic',
  'underline',
  'strike',
  'color',
  'background',
  'list',
  'align',
  'link',
  'image',
];

/** Variables that can be dragged into the editor. Drop inserts the {{tag}}
 *  at the drop position; the tag is replaced with the contact's real value
 *  when the email is sent. */
const DRAG_VARIABLES: Array<{ tag: string; label: string }> = [
  { tag: '{{fullName}}', label: 'Full Name' },
  { tag: '{{firstName}}', label: 'First Name' },
  { tag: '{{lastName}}', label: 'Last Name' },
  { tag: '{{email}}', label: 'Email' },
  { tag: '{{phone}}', label: 'Phone' },
  { tag: '{{company}}', label: 'Company' },
  { tag: '{{country}}', label: 'Country' },
  { tag: '{{telephone}}', label: 'Telephone' },
  { tag: '{{additionalNumber}}', label: 'Additional Number' },
  { tag: '{{designation}}', label: 'Designation' },
  { tag: '{{department}}', label: 'Department' },
  { tag: '{{category}}', label: 'Category' },
  { tag: '{{city}}', label: 'City' },
  { tag: '{{leadSource}}', label: 'Lead Source' },
  { tag: '{{labels}}', label: 'Labels' },
  { tag: '{{campaign.name}}', label: 'Campaign Name' },
];

export function EmailTemplateBuilder({ value, onChange }: EmailTemplateBuilderProps) {
  // Ensure we don't render an empty string as undefined in Quill
  const safeValue = useMemo(() => value || '', [value]);
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  /** Inserts the dropped variable into the editor HTML. Uses a plain-string
   *  replacement so it works regardless of how Quill renders the content. */
  const insertVariableAtDrop = (tag: string, clientX: number, clientY: number) => {
    const editorEl = editorHostRef.current?.querySelector('.ql-editor') as HTMLElement | null;
    if (!editorEl) {
      onChange(safeValue + `<p>${tag}</p>`);
      return;
    }

    // Place the caret where the user dropped. caretPositionFromPoint is the
    // Firefox API, caretRangeFromPoint the Chromium/Safari one.
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const pos = doc.caretPositionFromPoint?.(clientX, clientY);
    const range = doc.caretRangeFromPoint?.(clientX, clientY);
    const insideEditor =
      (pos && editorEl.contains(pos.offsetNode)) ||
      (range && editorEl.contains(range.startContainer));

    if (insideEditor) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      if (range) {
        selection?.addRange(range);
      } else if (pos) {
        const r = document.createRange();
        r.setStart(pos.offsetNode, pos.offset);
        r.collapse(true);
        selection?.addRange(r);
      }
      // insertText keeps Quill's internal model in sync via its input listener.
      const ok = document.execCommand('insertText', false, tag);
      if (!ok) {
        editorEl.insertAdjacentHTML('beforeend', `<p>${tag}</p>`);
      }
    } else {
      // Drop landed outside a text node: append at the end.
      editorEl.insertAdjacentHTML('beforeend', `<p>${tag}</p>`);
    }

    onChange(editorEl.innerHTML);
  };

  return (
    <div className="space-y-4">
      {/* Draggable variable chips */}
      <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
        <p className="mb-2 text-xs font-semibold text-zinc-700">
          Drag a variable into the email to personalize it
        </p>
        <div className="flex flex-wrap gap-1.5">
          {DRAG_VARIABLES.map((variable) => (
            <span
              key={variable.tag}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData('text/variable-tag', variable.tag);
                event.dataTransfer.effectAllowed = 'copy';
              }}
              title={variable.tag}
              className="cursor-grab select-none rounded-full border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 shadow-sm transition-colors hover:border-zinc-400 hover:bg-zinc-100 active:cursor-grabbing"
            >
              {variable.label}
            </span>
          ))}
        </div>
      </div>

      {/* WYSIWYG editor wrapped in a drop zone */}
      <div
        ref={editorHostRef}
        className={`rounded-md border-2 bg-white transition-colors ${
          dragOver ? 'border-emerald-400 bg-emerald-50/30' : 'border-zinc-200'
        }`}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDragOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) {
            setDragOver(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setDragOver(false);
          const tag = event.dataTransfer.getData('text/variable-tag');
          if (tag) {
            insertVariableAtDrop(tag, event.clientX, event.clientY);
          }
        }}
      >
        <style jsx global>{`
          .quill-editor-container .ql-container {
            border-bottom-left-radius: 0.375rem;
            border-bottom-right-radius: 0.375rem;
            font-family: inherit;
            font-size: 14px;
            min-height: 400px;
          }
          .quill-editor-container .ql-toolbar {
            border-top-left-radius: 0.375rem;
            border-top-right-radius: 0.375rem;
            border-bottom: 1px solid #e5e7eb;
            background-color: #f9fafb;
          }
          .quill-editor-container .ql-editor {
            min-height: 400px;
          }
        `}</style>
        <ReactQuill
          theme="snow"
          value={safeValue}
          onChange={onChange}
          modules={MODULES}
          formats={FORMATS}
          className="quill-editor-container"
          placeholder="Start typing your email content here, or drag a variable from above. E.g. Hi [Full Name], ..."
        />
      </div>
    </div>
  );
}
