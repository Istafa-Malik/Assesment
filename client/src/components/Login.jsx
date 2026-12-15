import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Login({ onLogin }) {
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.users().then(setUsers).catch((e) => setError(e.message));
  }, []);

  return (
    <main className="login">
      <h1>Paperwork</h1>
      <p className="muted">
        Write, import and share documents. This demo uses seeded accounts instead of passwords.
        Pick one to sign in, then try another in a private window to see sharing.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {!error && users.length === 0 && (
        <p className="muted" role="status">
          Connecting to the server. On free hosting it sleeps when idle, so the first load can take up to a minute…
        </p>
      )}
      <ul className="user-picker">
        {users.map((u) => (
          <li key={u.id}>
            <button onClick={() => onLogin(u)}>
              <span className="avatar">{u.name[0]}</span>
              <span><strong>{u.name}</strong><br /><small>{u.email}</small></span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
