import { useState } from 'react';
import { api } from '../api.js';

export default function ShareDialog({ docId, shares, onChange, onClose }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('viewer');
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try { onChange(await api.share(docId, email, role)); setEmail(''); }
    catch (err) { setError(err.message); }
  };
  const revoke = async (uid) => {
    try { onChange(await api.unshare(docId, uid)); } catch (err) { setError(err.message); }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Share document" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h2>Share this document</h2>
        <form onSubmit={submit} className="share-form">
          <input type="email" placeholder="bob@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="Email" />
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access level">
            <option value="viewer">Can view</option>
            <option value="editor">Can edit</option>
          </select>
          <button className="primary">Share</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        <h3>People with access</h3>
        {shares.length === 0 ? <p className="muted">Only you can see this document.</p> : (
          <ul className="shares">
            {shares.map((s) => (
              <li key={s.userId}>
                <span><strong>{s.user.name}</strong> <small>{s.user.email}</small></span>
                <span className="muted">{s.role === 'editor' ? 'Can edit' : 'Can view'}</span>
                <button className="link" onClick={() => revoke(s.userId)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <div className="dialog-actions"><button onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
