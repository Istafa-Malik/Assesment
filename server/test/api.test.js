import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';

let server, base, file;
const ALICE = 'u_alice', BOB = 'u_bob', CAROL = 'u_carol';

async function api(method, url, { user, body, form } = {}) {
  const headers = {};
  if (user) headers['x-user-id'] = user;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(base + url, {
    method, headers, body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

before(async () => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-')), 'db.json');
  server = createApp(createStore(file)).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('requires a signed-in user', async () => {
  assert.equal((await api('GET', '/api/documents')).status, 401);
});

test('create, rename, edit, and reload a document (content is sanitized)', async () => {
  const created = await api('POST', '/api/documents', { user: ALICE });
  assert.equal(created.status, 201);
  const id = created.json.id;
  const patch = await api('PATCH', `/api/documents/${id}`, {
    user: ALICE,
    body: { title: 'Plan', content: '<h1>Hi</h1><p><strong>bold</strong><script>alert(1)</script></p>' },
  });
  assert.equal(patch.status, 200);
  // A fresh store reading the same file proves persistence across restarts.
  const reopened = createStore(file).documentById(id);
  assert.equal(reopened.title, 'Plan');
  assert.match(reopened.content, /<h1>Hi<\/h1>/);
  assert.doesNotMatch(reopened.content, /script/);
});

test('validation rejects empty titles and bad content', async () => {
  const { json } = await api('POST', '/api/documents', { user: ALICE });
  assert.equal((await api('PATCH', `/api/documents/${json.id}`, { user: ALICE, body: { title: '  ' } })).status, 400);
  assert.equal((await api('PATCH', `/api/documents/${json.id}`, { user: ALICE, body: { content: 5 } })).status, 400);
});

test('sharing: private by default, viewer is read-only, editor can edit, revoke works', async () => {
  const { json: doc } = await api('POST', '/api/documents', { user: ALICE, body: { title: 'Shared' } });
  const url = `/api/documents/${doc.id}`;

  assert.equal((await api('GET', url, { user: BOB })).status, 404);

  assert.equal((await api('POST', `${url}/share`, { user: ALICE, body: { email: 'bob@example.com', role: 'viewer' } })).status, 200);
  const asBob = await api('GET', url, { user: BOB });
  assert.equal(asBob.json.role, 'viewer');
  assert.equal((await api('PATCH', url, { user: BOB, body: { title: 'Nope' } })).status, 403);
  assert.equal((await api('POST', `${url}/share`, { user: BOB, body: { email: 'carol@example.com' } })).status, 403);

  await api('POST', `${url}/share`, { user: ALICE, body: { email: 'bob@example.com', role: 'editor' } });
  assert.equal((await api('PATCH', url, { user: BOB, body: { title: 'Bob edit' } })).status, 200);

  const list = await api('GET', '/api/documents', { user: BOB });
  assert.equal(list.json.find((d) => d.id === doc.id).role, 'editor');

  await api('DELETE', `${url}/share/${BOB}`, { user: ALICE });
  assert.equal((await api('GET', url, { user: BOB })).status, 404);
  assert.equal((await api('GET', url, { user: CAROL })).status, 404);
});

test('sharing validates the target user', async () => {
  const { json: doc } = await api('POST', '/api/documents', { user: ALICE });
  const share = (email) => api('POST', `/api/documents/${doc.id}/share`, { user: ALICE, body: { email } });
  assert.equal((await share('nobody@example.com')).status, 404);
  assert.equal((await share('alice@example.com')).status, 400);
});

test('upload: markdown becomes an editable document, bad types are rejected', async () => {
  const form = new FormData();
  form.append('file', new Blob(['# Title\n\nSome **bold** text'], { type: 'text/markdown' }), 'notes.md');
  const ok = await api('POST', '/api/documents/import', { user: ALICE, form });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.title, 'notes');
  assert.match(ok.json.content, /<h1>Title<\/h1>/);
  assert.match(ok.json.content, /<strong>bold<\/strong>/);

  const bad = new FormData();
  bad.append('file', new Blob(['x']), 'malware.exe');
  assert.equal((await api('POST', '/api/documents/import', { user: ALICE, form: bad })).status, 400);
  assert.equal((await api('POST', '/api/documents/import', { user: ALICE, form: new FormData() })).status, 400);
});

test('only the owner can delete', async () => {
  const { json: doc } = await api('POST', '/api/documents', { user: ALICE });
  await api('POST', `/api/documents/${doc.id}/share`, { user: ALICE, body: { email: 'bob@example.com', role: 'editor' } });
  assert.equal((await api('DELETE', `/api/documents/${doc.id}`, { user: BOB })).status, 403);
  assert.equal((await api('DELETE', `/api/documents/${doc.id}`, { user: ALICE })).status, 204);
});

test('health check and CORS preflight work for a cross-origin frontend', async () => {
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  const pre = await fetch(`${base}/api/documents`, {
    method: 'OPTIONS',
    headers: { origin: 'https://paperwork.vercel.app', 'access-control-request-method': 'PATCH' },
  });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.match(pre.headers.get('access-control-allow-headers'), /x-user-id/);
});
