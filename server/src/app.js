import express from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MAX_TITLE = 200;
export const MAX_CONTENT = 2 * 1024 * 1024;
export const MAX_UPLOAD = 5 * 1024 * 1024;
export const SUPPORTED_UPLOADS = ['.txt', '.md', '.docx'];

const SANITIZE = {
  allowedTags: ['p', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's',
    'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'hr'],
  allowedAttributes: {},
};
const clean = (html) => sanitizeHtml(html, SANITIZE);
const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function roleFor(doc, userId) {
  if (doc.ownerId === userId) return 'owner';
  return doc.shares.find((s) => s.userId === userId)?.role ?? null;
}

function validateTitle(title) {
  if (typeof title !== 'string' || !title.trim()) throw new HttpError(400, 'Title is required.');
  if (title.trim().length > MAX_TITLE)
    throw new HttpError(400, `Title must be ${MAX_TITLE} characters or fewer.`);
  return title.trim();
}

function validateContent(content) {
  if (typeof content !== 'string') throw new HttpError(400, 'Content must be a string of HTML.');
  if (content.length > MAX_CONTENT) throw new HttpError(413, 'Document is too large.');
  return clean(content);
}

async function fileToHtml(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!SUPPORTED_UPLOADS.includes(ext))
    throw new HttpError(400, `Unsupported file type. Upload ${SUPPORTED_UPLOADS.join(', ')}.`);
  let html;
  if (ext === '.txt') {
    const text = file.buffer.toString('utf8').replace(/\r\n/g, '\n');
    html = text
      .split(/\n{2,}/)
      .filter((p) => p.trim())
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');
  } else if (ext === '.md') {
    html = marked.parse(file.buffer.toString('utf8'), { async: false });
  } else {
    try {
      html = (await mammoth.convertToHtml({ buffer: file.buffer })).value;
    } catch {
      throw new HttpError(400, 'Could not read this .docx file. It may be corrupted.');
    }
  }
  return { html: clean(html) || '<p></p>', title: path.basename(file.originalname, ext) };
}

export function createApp(store, { clientDir } = {}) {
  const app = express();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD } });
  app.use(express.json({ limit: '3mb' }));

  // CORS: the frontend (Vercel) and API (Render) live on different origins.
  // Auth uses a header rather than cookies, so no credentials are involved.
  // Set CORS_ORIGIN to your Vercel URL(s), comma-separated. Unset = allow any origin.
  const allowed = (process.env.CORS_ORIGIN || '*').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && (allowed.includes('*') || allowed.includes(origin))) {
      res.set('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'content-type, x-user-id');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.set('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  app.get('/health', (_req, res) => res.json({ ok: true }));

  // Mocked auth: the client sends the id of a seeded user. See README.
  app.get('/api/users', (_req, res) => res.json(store.users()));
  app.get('/api/config', (_req, res) =>
    res.json({ supportedUploads: SUPPORTED_UPLOADS, maxUploadMb: MAX_UPLOAD / 1024 / 1024 }));

  app.use('/api', (req, _res, next) => {
    const user = store.userById(req.get('x-user-id'));
    if (!user) return next(new HttpError(401, 'Sign in to continue.'));
    req.user = user;
    next();
  });

  const summary = (doc, userId) => ({
    id: doc.id,
    title: doc.title,
    role: roleFor(doc, userId),
    owner: store.userById(doc.ownerId),
    updatedAt: doc.updatedAt,
  });

  const load = (req, { need } = {}) => {
    const doc = store.documentById(req.params.id);
    const role = doc && roleFor(doc, req.user.id);
    if (!doc || !role) throw new HttpError(404, 'Document not found.'); // don't leak existence
    if (need === 'edit' && role === 'viewer')
      throw new HttpError(403, 'You have view-only access to this document.');
    if (need === 'owner' && role !== 'owner')
      throw new HttpError(403, 'Only the owner can do this.');
    return { doc, role };
  };

  app.get('/api/me', (req, res) => res.json(req.user));

  app.get('/api/documents', (req, res) => {
    const docs = store.documents().filter((d) => roleFor(d, req.user.id));
    docs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json(docs.map((d) => summary(d, req.user.id)));
  });

  app.post('/api/documents', (req, res) => {
    const title = req.body?.title === undefined ? 'Untitled document' : validateTitle(req.body.title);
    const doc = store.createDocument({ title, content: '<p></p>', ownerId: req.user.id });
    res.status(201).json({ ...summary(doc, req.user.id), content: doc.content });
  });

  app.post('/api/documents/import', upload.single('file'), wrap(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
    const { html, title } = await fileToHtml(req.file);
    const doc = store.createDocument({ title: title.slice(0, MAX_TITLE) || 'Imported document', content: html, ownerId: req.user.id });
    res.status(201).json({ ...summary(doc, req.user.id), content: doc.content });
  }));

  app.get('/api/documents/:id', (req, res) => {
    const { doc, role } = load(req);
    res.json({
      ...summary(doc, req.user.id),
      role,
      content: doc.content,
      shares: role === 'owner'
        ? doc.shares.map((s) => ({ ...s, user: store.userById(s.userId) }))
        : undefined,
    });
  });

  app.patch('/api/documents/:id', (req, res) => {
    const { doc } = load(req, { need: 'edit' });
    const { title, content } = req.body ?? {};
    if (title === undefined && content === undefined) throw new HttpError(400, 'Nothing to update.');
    if (title !== undefined) doc.title = validateTitle(title);
    if (content !== undefined) doc.content = validateContent(content);
    doc.updatedAt = new Date().toISOString();
    store.save();
    res.json({ id: doc.id, title: doc.title, updatedAt: doc.updatedAt });
  });

  app.delete('/api/documents/:id', (req, res) => {
    const { doc } = load(req, { need: 'owner' });
    store.deleteDocument(doc.id);
    res.status(204).end();
  });

  app.post('/api/documents/:id/share', (req, res) => {
    const { doc } = load(req, { need: 'owner' });
    const { email, role = 'viewer' } = req.body ?? {};
    if (!['viewer', 'editor'].includes(role)) throw new HttpError(400, 'Role must be viewer or editor.');
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Enter an email address.');
    const target = store.userByEmail(email);
    if (!target) throw new HttpError(404, 'No user with that email. Try alice@, bob@ or carol@example.com.');
    if (target.id === doc.ownerId) throw new HttpError(400, 'You already own this document.');
    const existing = doc.shares.find((s) => s.userId === target.id);
    if (existing) existing.role = role;
    else doc.shares.push({ userId: target.id, role });
    store.save();
    res.json(doc.shares.map((s) => ({ ...s, user: store.userById(s.userId) })));
  });

  app.delete('/api/documents/:id/share/:userId', (req, res) => {
    const { doc } = load(req, { need: 'owner' });
    doc.shares = doc.shares.filter((s) => s.userId !== req.params.userId);
    store.save();
    res.json(doc.shares.map((s) => ({ ...s, user: store.userById(s.userId) })));
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));

  if (clientDir && fs.existsSync(clientDir)) {
    app.use(express.static(clientDir));
    app.get('*', (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError)
      return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? `File is larger than ${MAX_UPLOAD / 1024 / 1024} MB.` : err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side.' });
  });

  return app;
}

export const __dirname = path.dirname(fileURLToPath(import.meta.url));
