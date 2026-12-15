import { useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import { api } from '../api.js';
import ShareDialog from './ShareDialog.jsx';

const SAVE_DELAY = 800;

function Toolbar({ editor }) {
  if (!editor) return null;
  const Btn = ({ label, active, onClick, children }) => (
    <button type="button" aria-label={label} title={label} aria-pressed={!!active}
      className={active ? 'tool active' : 'tool'} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
  const chain = () => editor.chain().focus();
  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <Btn label="Bold" active={editor.isActive('bold')} onClick={() => chain().toggleBold().run()}><b>B</b></Btn>
      <Btn label="Italic" active={editor.isActive('italic')} onClick={() => chain().toggleItalic().run()}><i>I</i></Btn>
      <Btn label="Underline" active={editor.isActive('underline')} onClick={() => chain().toggleUnderline().run()}><u>U</u></Btn>
      <span className="sep" />
      <Btn label="Heading 1" active={editor.isActive('heading', { level: 1 })} onClick={() => chain().toggleHeading({ level: 1 }).run()}>H1</Btn>
      <Btn label="Heading 2" active={editor.isActive('heading', { level: 2 })} onClick={() => chain().toggleHeading({ level: 2 }).run()}>H2</Btn>
      <Btn label="Heading 3" active={editor.isActive('heading', { level: 3 })} onClick={() => chain().toggleHeading({ level: 3 }).run()}>H3</Btn>
      <Btn label="Normal text" active={editor.isActive('paragraph')} onClick={() => chain().setParagraph().run()}>¶</Btn>
      <span className="sep" />
      <Btn label="Bulleted list" active={editor.isActive('bulletList')} onClick={() => chain().toggleBulletList().run()}>• List</Btn>
      <Btn label="Numbered list" active={editor.isActive('orderedList')} onClick={() => chain().toggleOrderedList().run()}>1. List</Btn>
    </div>
  );
}

export default function Editor({ docId, user, onSignOut }) {
  const [doc, setDoc] = useState(null);
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState('saved'); // saved | saving | error
  const [error, setError] = useState('');
  const [shares, setShares] = useState([]);
  const [sharing, setSharing] = useState(false);
  const timer = useRef();
  const pending = useRef(null);

  const canEdit = doc && doc.role !== 'viewer';

  const flush = async () => {
    clearTimeout(timer.current);
    const patch = pending.current;
    if (!patch) return;
    pending.current = null;
    setStatus('saving');
    try { await api.update(docId, patch); setStatus(pending.current ? 'saving' : 'saved'); setError(''); }
    catch (e) { pending.current = { ...patch, ...pending.current }; setStatus('error'); setError(e.message); }
  };
  const queue = (patch) => {
    pending.current = { ...pending.current, ...patch };
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  };

  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } }), Underline],
    content: '',
    editable: false,
    onUpdate: ({ editor }) => queue({ content: editor.getHTML() }),
  });

  useEffect(() => {
    api.get(docId).then((d) => {
      setDoc(d); setTitle(d.title); setShares(d.shares ?? []);
    }).catch((e) => setError(e.message));
  }, [docId]);

  useEffect(() => {
    if (!editor || !doc) return;
    editor.commands.setContent(doc.content, false);
    editor.setEditable(doc.role !== 'viewer');
  }, [editor, doc]);

  // Save pending edits when leaving the page.
  useEffect(() => {
    const onUnload = (e) => { if (pending.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onUnload);
    return () => { window.removeEventListener('beforeunload', onUnload); flush(); };
  }, []); // eslint-disable-line

  const commitTitle = () => {
    const t = title.trim();
    if (!t) { setTitle(doc.title); setError('Title can’t be empty.'); return; }
    if (t !== doc.title) { setDoc({ ...doc, title: t }); queue({ title: t }); flush(); }
  };

  const remove = async () => {
    if (!window.confirm(`Delete “${doc.title}”? This can’t be undone.`)) return;
    try { pending.current = null; await api.remove(docId); window.location.hash = '#/'; }
    catch (e) { setError(e.message); }
  };

  if (error && !doc) {
    return (
      <div className="shell"><main className="library">
        <p className="error" role="alert">{error}</p>
        <a href="#/">Back to documents</a>
      </main></div>
    );
  }
  if (!doc) return <p className="boot">Loading document…</p>;

  const statusText = { saved: 'All changes saved', saving: 'Saving…', error: 'Not saved' }[status];

  return (
    <div className="shell">
      <header className="topbar">
        <a href="#/" className="back" onClick={flush}>← Documents</a>
        <input
          className="title-input" value={title} disabled={!canEdit} aria-label="Document title"
          maxLength={200} onChange={(e) => setTitle(e.target.value)} onBlur={commitTitle}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <span className={`status ${status}`} role="status">{canEdit ? statusText : 'View only'}</span>
        <div className="who">
          {doc.role === 'owner' && (<>
            <button onClick={() => setSharing(true)}>Share</button>
            <button onClick={remove}>Delete</button>
          </>)}
          <span className="avatar" title={user.name}>{user.name[0]}</span>
          <button className="link" onClick={onSignOut}>Sign out</button>
        </div>
      </header>

      {error && <p className="error banner" role="alert">{error}</p>}
      {doc.role !== 'owner' && (
        <p className="notice">
          Shared by {doc.owner.name}. You can {doc.role === 'editor' ? 'edit this document' : 'view this document but not change it'}.
        </p>
      )}

      {canEdit && <Toolbar editor={editor} />}
      <main className="page-wrap"><EditorContent editor={editor} className="page" /></main>

      {sharing && <ShareDialog docId={docId} shares={shares} onChange={setShares} onClose={() => setSharing(false)} />}
    </div>
  );
}
