import { openDb } from './db';
import { createApp } from './app';

const PORT = process.env['PORT'] ? parseInt(process.env['PORT'], 10) : 3001;
const DB_PATH = process.env['DB_PATH'];   // defaults to data/stellarkraal.db

const db = openDb(DB_PATH);
const app = createApp(db);

app.listen(PORT, () => {
  console.log(`StellarKraal backend listening on port ${PORT}`);
});
