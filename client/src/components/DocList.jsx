import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const FILTERS = [['all', 'All'], ['owner', 'Owned by me'], ['shared', 'Shared with me']];

export default function DocList({ user, onSignOut }) {
  const [docs, setDocs] = useState(null);
  const [filter, setFilter] = useState('all');
  const [config, setConfig] = useState({ supportedUploads: ['.txt', '.md', '.docx'], maxUploadMb: 5 });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef();

  const load = () => api.list().then(setDocs).catch((e) => setError(e.message));
  useEffect(() => { load(); api.config().then(setConfig).catch(() => {}); }, []);

  const open = (id) => { window.location.hash = `#/doc/${id}`; };

  const run = async (fn) => {
    setError(''); setBusy(true);
    try { const doc = await fn(); open(doc.id); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const visible = (docs ?? []).filter((d) =>
    filter === 'all' || (filter === 'owner' ? d.role === 'owner' : d.role !== 'owner'));

  return (
    <div className="shell">
      <header className="topbar">
        <h1>Paperwork</h1>
        <div className="who">
          <span className="avatar">{user.name[0]}</span>
          <span>{user.name}</span>
          <button className="link" onClick={onSignOut}>Sign out</button>
        </div>
      </header>

      <main className="library">
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => run(api.create)}>New document</button>
          <button disabled={busy} onClick={() => fileInput.current.click()}>Import a file</button>
          <input
            ref={fileInput} type="file" hidden
            accept={config.supportedUploads.join(',')}
            onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) run(() => api.upload(f)); }}
          />
          <small className="muted">
            Import supports {config.supportedUploads.join(', ')} up to {config.maxUploadMb} MB.
            The file becomes a new editable document.
          </small>
        </div>

        {error && <p className="error" role="alert">{error}</p>}

        <nav className="tabs" aria-label="Filter documents">
          {FILTERS.map(([key, label]) => (
            <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>
          ))}
        </nav>

        {docs === null ? <p className="muted">Loading documents…</p>
          : visible.length === 0 ? (
            <p className="empty">
              {filter === 'shared' ? 'Nothing has been shared with you yet.' : 'No documents here yet. Create one or import a file to get started.'}
            </p>
          ) : (
            <ul className="docs">
              {visible.map((d) => (
                <li key={d.id}>
                  <button onClick={() => open(d.id)}>
                    <span className="doc-title">{d.title}</span>
                    <span className={`badge ${d.role === 'owner' ? 'owned' : 'shared'}`}>
                      {d.role === 'owner' ? 'Owned by you' : `Shared by ${d.owner.name} · ${d.role}`}
                    </span>
                    <span className="muted">Edited {new Date(d.updatedAt).toLocaleString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </main>
    </div>
  );
}
