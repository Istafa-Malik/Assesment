// Empty in local dev (Vite proxies /api). On Vercel set VITE_API_URL to the Render URL.
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

let userId = localStorage.getItem('userId');
export const setUserId = (id) => {
  userId = id;
  id ? localStorage.setItem('userId', id) : localStorage.removeItem('userId');
};
export const getUserId = () => userId;

async function request(method, url, { body, form } = {}) {
  const headers = {};
  if (userId) headers['x-user-id'] = userId;
  if (body) headers['content-type'] = 'application/json';
  let res;
  try {
    res = await fetch(BASE + url, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined) });
  } catch {
    throw new Error('Cannot reach the server. If it was idle, it may still be waking up. Wait a few seconds and try again.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  users: () => request('GET', '/api/users'),
  config: () => request('GET', '/api/config'),
  me: () => request('GET', '/api/me'),
  list: () => request('GET', '/api/documents'),
  create: () => request('POST', '/api/documents'),
  get: (id) => request('GET', `/api/documents/${id}`),
  update: (id, patch) => request('PATCH', `/api/documents/${id}`, { body: patch }),
  remove: (id) => request('DELETE', `/api/documents/${id}`),
  share: (id, email, role) => request('POST', `/api/documents/${id}/share`, { body: { email, role } }),
  unshare: (id, uid) => request('DELETE', `/api/documents/${id}/share/${uid}`),
  upload: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('POST', '/api/documents/import', { form });
  },
};
