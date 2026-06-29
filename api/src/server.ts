import 'dotenv/config';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createPool } from './db/pool.js';
import { S3PodStorage } from './services/pod-storage.js';

const config = loadConfig();
const pool = createPool(config.DATABASE_URL);
const app = createApp({ config, db: pool, storage: new S3PodStorage(config) });
const server = createServer(app);

server.listen(config.PORT, () => console.log(`Parcel security API listening on port ${config.PORT}`));

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received; shutting down`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
