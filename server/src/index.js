import path from 'node:path';
import { createApp, __dirname } from './app.js';
import { createStore } from './store.js';

const dataFile = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'db.json');
const clientDir = path.join(__dirname, '..', '..', 'client', 'dist');
const port = process.env.PORT || 4000;

createApp(createStore(dataFile), { clientDir }).listen(port, () =>
  console.log(`Server listening on http://localhost:${port} (data: ${dataFile})`));
