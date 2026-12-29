'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import 'react-quill-new/dist/quill.snow.css';

// Dynamically import ReactQuill to avoid SSR issues
const ReactQuill = dynamic(() => import('react-quill-new'), {
  ssr: false,
  loading: () => <div className="h-[400px] w-full animate-pulse rounded-md bg-zinc-100" />,
// next/dynamic's returned component drops `ref` from its props type, so the
// ref is passed through a cast on the wrapper instead.
}) as unknown as React.ForwardRefExoticComponent<
  ReactQuillProps & React.RefAttributes<ReactQuillInstance>
>;

interface EmailTemplateBuilderProps {
  value: string;
  onChange: (value: string) => void;
}

// Minimal shape of the Quill instance we need. react-quill-new exposes it
// through the component ref (getEditor()).
interface QuillInstance {
  root: HTMLElement;
  setSelection: (range: Range | number | null, source?: string) => void;
  insertText: (index: number, text: string, source?: string) => unknown;
  getLength: () => number;
}

/** The react-quill-new class component instance (its ref carries getEditor). */
interface ReactQuillInstance {
  getEditor: () => unknown;
}

/** Props shape of the dynamically imported ReactQuill component. */
type ReactQuillProps = React.ComponentProps<
  (typeof import('react-quill-new'))['default']
>;

/**
 * Converts a native DOM Range inside the Quill editor into a Quill document
 * index by walking the editor's text nodes. Quill's internal
 * selection.normalizedToRange goes the other direction (index → DOM), so this
 * small walk is the reliable reverse mapping.
 */
function quillIndexFromDomRange(quill: QuillInstance, range: Range): number {
  const walker = document.createTreeWalker(quill.root, NodeFilter.SHOW_TEXT);
  let index = 0;
  let node = walker.nextNode();
  while (node) {
    if (node === range.startContainer) {
      return index + range.startOffset;
    }
    index += node.textContent?.length ?? 0;
    node = walker.nextNode();
  }
  return index;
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
  // react-quill-new is a class component, so the ref is the instance itself.
  // Typed loosely because next/dynamic erases the concrete class type.
  const reactQuillRef = useRef<ReactQuillInstance | null>(null);
  const [dragOver, setDragOver] = useState(false);

  /**
   * Inserts the dropped variable through Quill's own model API. Going through
   * the Quill instance (instead of DOM execCommand or innerHTML) is what keeps
   * the insertion to exactly one: Quill updates its internal Delta, re-renders
   * once, and fires onChange a single time. Any DOM-level insert runs alongside
   * Quill's own drop/paste handling and produces doubled text.
   */
  const insertVariableAtDrop = (tag: string, clientX: number, clientY: number) => {
    const quill = reactQuillRef.current?.getEditor() as QuillInstance | undefined;
    if (!quill) return;

    // Resolve the Quill document index from the physical drop point. Quill's
    // own selection module does this natively; we just borrow its bounds check.
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const pos = doc.caretPositionFromPoint?.(clientX, clientY);
    const range = doc.caretRangeFromPoint?.(clientX, clientY);
    const hitNode = pos?.offsetNode ?? range?.startContainer;
    const insideEditor = hitNode ? quill.root.contains(hitNode) : false;

    let index: number;
    if (insideEditor && range) {
      index = quillIndexFromDomRange(quill, range);
    } else if (insideEditor && pos) {
      const r = document.createRange();
      r.setStart(pos.offsetNode, pos.offset);
      r.collapse(true);
      index = quillIndexFromDomRange(quill, r);
    } else {
      // Dropped on padding/toolbar: append at the end of the document.
      index = quill.getLength();
    }

    quill.insertText(index, tag, 'user');
    // Keep the caret right after the inserted tag so a second drop appends
    // instead of splitting the previous one.
    quill.setSelection(index + tag.length, 'silent');
  };

  useEffect(() => {
    const host = editorHostRef.current;
    if (!host) return;

    const handleNativeDrop = (event: DragEvent) => {
      const dataTransfer = event.dataTransfer;
      if (!dataTransfer) return;
      const tag = dataTransfer.getData('text/variable-tag');
      if (!tag) return;

      // Our variable is being dropped: take over completely so neither the
      // browser's default text drop nor Quill's clipboard/uploader runs.
      event.preventDefault();
      event.stopPropagation();
      setDragOver(false);
      insertVariableAtDrop(tag, event.clientX, event.clientY);
    };

    // capture: true → runs before Quill's listener on the inner editor.
    host.addEventListener('drop', handleNativeDrop, true);
    return () => host.removeEventListener('drop', handleNativeDrop, true);
    // insertVariableAtDrop reads the editor through the ref, so the listener
    // stays stable for the component's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
                // Deliberately NO text/plain here: with plain text in the
                // payload, Quill's clipboard/uploader and the browser's
                // contenteditable default both try to insert it on drop,
                // duplicating the tag. Only our custom type is set, so the
                // only code that can read the payload is ours.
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
        // No React onDrop here: the native capture listener above fully owns
        // variable drops. Keeping a bubble handler would be too late anyway.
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
          ref={reactQuillRef}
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
