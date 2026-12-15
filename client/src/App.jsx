import { useEffect, useState } from 'react';
import { api, getUserId, setUserId } from './api.js';
import Login from './components/Login.jsx';
import DocList from './components/DocList.jsx';
import Editor from './components/Editor.jsx';

// Tiny hash router: "#/" = library, "#/doc/<id>" = editor.
const parseHash = () => {
  const m = window.location.hash.match(/^#\/doc\/(.+)$/);
  return m ? m[1] : null;
};

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(!!getUserId());
  const [docId, setDocId] = useState(parseHash());

  useEffect(() => {
    const onHash = () => setDocId(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!getUserId()) return;
    api.me().then(setUser).catch((e) => { if (e.status === 401) setUserId(null); }).finally(() => setChecking(false));
  }, []);

  const signOut = () => {
    setUserId(null);
    setUser(null);
    window.location.hash = '#/';
  };

  if (checking) return <p className="boot">Loading…</p>;
  if (!user) return <Login onLogin={(u) => { setUserId(u.id); setUser(u); }} />;

  return docId
    ? <Editor key={docId} docId={docId} user={user} onSignOut={signOut} />
    : <DocList user={user} onSignOut={signOut} />;
}
