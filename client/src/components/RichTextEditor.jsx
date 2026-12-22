// client/src/components/RichTextEditor.jsx
import React, { useEffect, useState } from 'react';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import '../assets/css/rich-text.css';

export const MAX_TEXT_CHARS = 10000;
const SAFE_URL_REGEX = /^https?:\/\//i;

const ToolbarButton = ({ label, title, active, disabled, onClick, children }) => (
  <button
    type="button"
    className={`rte-btn ${active ? 'is-active' : ''}`}
    onClick={onClick}
    disabled={disabled}
    aria-label={label}
    aria-pressed={active === undefined ? undefined : Boolean(active)}
    title={title || label}
  >
    {children}
  </button>
);

const RichTextEditor = ({
  id,
  value = '',
  onChange,
  placeholder = 'Tuliskan instruksi tugas (langkah pengerjaan, format pengumpulan, kriteria penilaian)...',
  error = '',
  disabled = false,
  ariaLabelledBy,
}) => {
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState('');

  const editor = useEditor({
    editable: !disabled,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: 'https',
          protocols: ['http', 'https'],
          HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' },
          isAllowedUri: (url, ctx) => SAFE_URL_REGEX.test(url) && ctx.defaultValidate(url),
        },
      }),
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        ...(id ? { id } : {}),
        ...(ariaLabelledBy ? { 'aria-labelledby': ariaLabelledBy } : {}),
      },
    },
    content: value || '',
    onUpdate: ({ editor: ed }) => {
      const plain = ed.getText().trim();
      onChange?.(plain.length === 0 ? '' : ed.getHTML());
    },
  });

  // Status toolbar dan jumlah karakter (Tiptap v3 tidak re-render otomatis tiap transaksi)
  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      if (!ed) return null;
      return {
        h1: ed.isActive('heading', { level: 1 }),
        h2: ed.isActive('heading', { level: 2 }),
        h3: ed.isActive('heading', { level: 3 }),
        bold: ed.isActive('bold'),
        italic: ed.isActive('italic'),
        underline: ed.isActive('underline'),
        strike: ed.isActive('strike'),
        bulletList: ed.isActive('bulletList'),
        orderedList: ed.isActive('orderedList'),
        blockquote: ed.isActive('blockquote'),
        code: ed.isActive('code'),
        codeBlock: ed.isActive('codeBlock'),
        link: ed.isActive('link'),
        canUndo: ed.can().undo(),
        canRedo: ed.can().redo(),
        charCount: ed.getText().length,
      };
    },
  });

  // Sinkronisasi saat form di-reset atau berpindah ke mode Edit tugas lain
  useEffect(() => {
    if (!editor) return;
    const incoming = value || '';
    const editorIsEmpty = editor.getText().trim() === '';
    if (incoming === '' && editorIsEmpty) return;
    if (incoming !== editor.getHTML()) {
      editor.commands.setContent(incoming, { emitUpdate: false });
    }
  }, [value, editor]);

  useEffect(() => {
    if (editor) editor.setEditable(!disabled);
  }, [disabled, editor]);

  if (!editor || !state) {
    return <div className="rte-wrapper p-3 text-light small">Memuat editor instruksi...</div>;
  }

  const isOverLimit = state.charCount > MAX_TEXT_CHARS;
  const run = (fn) => () => fn(editor.chain().focus()).run();

  const toggleLinkBar = () => {
    setLinkUrl(editor.getAttributes('link').href || '');
    setLinkError('');
    setShowLinkInput((prev) => !prev);
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setShowLinkInput(false);
      return;
    }
    if (!SAFE_URL_REGEX.test(trimmed)) {
      setLinkError('URL wajib diawali http:// atau https://');
      return;
    }
    try {
      new URL(trimmed);
    } catch {
      setLinkError('Format URL tidak valid.');
      return;
    }

    const { empty } = editor.state.selection;
    if (empty && !editor.isActive('link')) {
      // Tidak ada teks terpilih: sisipkan URL sebagai teks tautan
      editor
        .chain()
        .focus()
        .insertContent({ type: 'text', text: trimmed, marks: [{ type: 'link', attrs: { href: trimmed } }] })
        .run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
    }
    setShowLinkInput(false);
    setLinkError('');
  };

  const removeLink = () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    setLinkUrl('');
    setShowLinkInput(false);
  };

  return (
    <div>
      <div className={`rte-wrapper ${error || isOverLimit ? 'rte-error' : ''}`}>
        <div className="rte-toolbar" role="toolbar" aria-label="Toolbar format instruksi tugas">
          <div className="rte-toolbar-group">
            {[1, 2, 3].map((level) => (
              <ToolbarButton
                key={level}
                label={`Judul ${level}`}
                title={`Heading ${level}`}
                active={state[`h${level}`]}
                disabled={disabled}
                onClick={run((c) => c.toggleHeading({ level }))}
              >
                H{level}
              </ToolbarButton>
            ))}
          </div>

          <div className="rte-toolbar-group">
            <ToolbarButton label="Tebal (Ctrl+B)" active={state.bold} disabled={disabled} onClick={run((c) => c.toggleBold())}>
              B
            </ToolbarButton>
            <ToolbarButton label="Miring (Ctrl+I)" active={state.italic} disabled={disabled} onClick={run((c) => c.toggleItalic())}>
              <em>I</em>
            </ToolbarButton>
            <ToolbarButton label="Garis bawah (Ctrl+U)" active={state.underline} disabled={disabled} onClick={run((c) => c.toggleUnderline())}>
              <u>U</u>
            </ToolbarButton>
            <ToolbarButton label="Coret (Ctrl+Shift+S)" active={state.strike} disabled={disabled} onClick={run((c) => c.toggleStrike())}>
              <s>S</s>
            </ToolbarButton>
          </div>

          <div className="rte-toolbar-group">
            <ToolbarButton label="Daftar poin" active={state.bulletList} disabled={disabled} onClick={run((c) => c.toggleBulletList())}>
              • List
            </ToolbarButton>
            <ToolbarButton label="Daftar bernomor" active={state.orderedList} disabled={disabled} onClick={run((c) => c.toggleOrderedList())}>
              1. List
            </ToolbarButton>
            <ToolbarButton label="Kutipan" active={state.blockquote} disabled={disabled} onClick={run((c) => c.toggleBlockquote())}>
              <i className="bi bi-quote" aria-hidden="true"></i>
            </ToolbarButton>
          </div>

          <div className="rte-toolbar-group">
            <ToolbarButton label="Kode sebaris" active={state.code} disabled={disabled} onClick={run((c) => c.toggleCode())}>
              {'</>'}
            </ToolbarButton>
            <ToolbarButton label="Blok kode" active={state.codeBlock} disabled={disabled} onClick={run((c) => c.toggleCodeBlock())}>
              Code
            </ToolbarButton>
            <ToolbarButton
              label="Sisipkan tautan"
              title="Sisipkan / ubah tautan (http/https)"
              active={state.link || showLinkInput}
              disabled={disabled}
              onClick={toggleLinkBar}
            >
              Link
            </ToolbarButton>
          </div>

          <div className="rte-toolbar-group">
            <ToolbarButton label="Urungkan (Ctrl+Z)" disabled={disabled || !state.canUndo} onClick={run((c) => c.undo())}>
              <i className="bi bi-arrow-counterclockwise" aria-hidden="true"></i>
            </ToolbarButton>
            <ToolbarButton label="Ulangi (Ctrl+Y)" disabled={disabled || !state.canRedo} onClick={run((c) => c.redo())}>
              <i className="bi bi-arrow-clockwise" aria-hidden="true"></i>
            </ToolbarButton>
          </div>
        </div>

        {showLinkInput && (
          <div className="rte-link-bar">
            <div className="flex-grow-1" style={{ minWidth: '160px' }}>
              <input
                type="url"
                className="form-control form-control-sm"
                placeholder="https://github.com/..."
                value={linkUrl}
                autoFocus
                onChange={(e) => {
                  setLinkUrl(e.target.value);
                  setLinkError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyLink();
                  } else if (e.key === 'Escape') {
                    setShowLinkInput(false);
                  }
                }}
                aria-label="Alamat URL tautan"
              />
              {linkError && <div className="text-warning small mt-1" role="alert">{linkError}</div>}
            </div>
            <div className="d-flex gap-1">
              {state.link && (
                <button type="button" className="btn btn-outline-danger btn-sm rounded-pill" onClick={removeLink}>
                  Hapus
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm rounded-pill px-3 fw-bold" onClick={applyLink}>
                Terapkan
              </button>
            </div>
          </div>
        )}

        <div className="rte-editor-surface">
          <EditorContent editor={editor} />
        </div>

        <div className="rte-footer">
          <span>Ctrl+B tebal • Ctrl+Z urungkan</span>
          <span className={isOverLimit ? 'text-danger fw-bold' : ''} aria-live="polite">
            {state.charCount.toLocaleString('id-ID')}/{MAX_TEXT_CHARS.toLocaleString('id-ID')}
          </span>
        </div>
      </div>

      {(error || isOverLimit) && (
        <div className="text-warning small mt-1" role="alert">
          <i className="bi bi-exclamation-circle me-1" aria-hidden="true"></i>
          {error || `Instruksi melebihi batas maksimal ${MAX_TEXT_CHARS.toLocaleString('id-ID')} karakter.`}
        </div>
      )}
    </div>
  );
};

export default RichTextEditor;
