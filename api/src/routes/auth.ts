import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Database } from '../db/pool.js';
import type { AuditService } from '../services/audit.js';
import type { TokenService } from '../services/tokens.js';
import { asyncHandler, HttpError } from '../middleware/errors.js';

interface LoginRow {
  user_id: string; email: string; display_name: string; password_hash: string;
  status: string; failed_login_count: number; locked_until: Date | null; token_version: number;
}

const loginSchema = z.object({ email: z.string().email().max(255), password: z.string().min(8).max(128) });

export function authRoutes(db: Database, tokens: TokenService, audit: AuditService): Router {
  const router = Router();
  router.post('/login', rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false }), asyncHandler(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await db.query<LoginRow>(
      `SELECT user_id, email::text, display_name, password_hash, status,
              failed_login_count, locked_until, token_version
       FROM app_user WHERE email = $1`, [input.email]
    );
    const user = result.rows[0];
    const valid = user ? await bcrypt.compare(input.password, user.password_hash) : await bcrypt.compare(input.password, '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
    const locked = user?.locked_until && user.locked_until > new Date();
    if (!user || !valid || user.status !== 'ACTIVE' || locked) {
      if (user && !locked) {
        await db.query(
          `UPDATE app_user SET failed_login_count = failed_login_count + 1,
             locked_until = CASE WHEN failed_login_count + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END
           WHERE user_id = $1`, [user.user_id]
        );
      }
      await audit.record(req, 'auth.login', 'DENIED', 'user', user?.user_id, { reason: locked ? 'locked' : 'invalid_credentials' });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    await db.query(`UPDATE app_user SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW() WHERE user_id = $1`, [user.user_id]);
    const accessToken = await tokens.issue({ userId: user.user_id, tokenVersion: user.token_version });
    await audit.record(req, 'auth.login', 'SUCCESS', 'user', user.user_id);
    res.json({ accessToken, tokenType: 'Bearer', expiresIn: 900, user: { id: user.user_id, email: user.email, displayName: user.display_name } });
  }));
  return router;
}
