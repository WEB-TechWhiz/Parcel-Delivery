import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { loadConfig } from '../config/env.js';
import { createPool } from '../db/pool.js';

const input = z.object({
  ADMIN_EMAIL: z.string().email(),
  ADMIN_PASSWORD: z.string().min(16).max(128),
  ADMIN_DISPLAY_NAME: z.string().min(1).max(255).default('Platform Administrator')
}).parse(process.env);
const config = loadConfig();
const pool = createPool(config.DATABASE_URL);

try {
  const hash = await bcrypt.hash(input.ADMIN_PASSWORD, 12);
  const result = await pool.query<{ user_id: string }>(
    `WITH admin_user AS (
       INSERT INTO app_user(email, password_hash, display_name, status)
       VALUES ($1, $2, $3, 'ACTIVE')
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash,
         display_name = EXCLUDED.display_name, status = 'ACTIVE', token_version = app_user.token_version + 1
       RETURNING user_id
     ), assigned AS (
       INSERT INTO user_role(user_id, role_id)
       SELECT a.user_id, r.role_id FROM admin_user a JOIN role r ON r.code = 'ADMIN'
       ON CONFLICT DO NOTHING
     ) SELECT user_id FROM admin_user`, [input.ADMIN_EMAIL, hash, input.ADMIN_DISPLAY_NAME]
  );
  console.log(`Administrator ready: ${result.rows[0]!.user_id}`);
} finally {
  await pool.end();
}
