// Tiny JSON-file store. Single-process, atomic writes (tmp file + rename).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SEED_USERS = [
  { id: 'u_alice', name: 'Alice Johnson', email: 'alice@example.com' },
  { id: 'u_bob', name: 'Bob Martinez', email: 'bob@example.com' },
  { id: 'u_carol', name: 'Carol Singh', email: 'carol@example.com' },
];

export function createStore(file) {
  let data = { users: SEED_USERS, documents: [] };
  if (fs.existsSync(file)) {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } else {
    persist();
  }

  function persist() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }

  return {
    users: () => data.users,
    userById: (id) => data.users.find((u) => u.id === id),
    userByEmail: (email) =>
      data.users.find((u) => u.email.toLowerCase() === String(email).trim().toLowerCase()),
    documents: () => data.documents,
    documentById: (id) => data.documents.find((d) => d.id === id),
    createDocument({ title, content, ownerId }) {
      const now = new Date().toISOString();
      const doc = {
        id: crypto.randomUUID(),
        title,
        content,
        ownerId,
        shares: [], // [{ userId, role: 'viewer' | 'editor' }]
        createdAt: now,
        updatedAt: now,
      };
      data.documents.push(doc);
      persist();
      return doc;
    },
    save() {
      persist();
    },
    deleteDocument(id) {
      data.documents = data.documents.filter((d) => d.id !== id);
      persist();
    },
  };
}
