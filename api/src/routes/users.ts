import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { Database } from '../db/pool.js';
import type { AuditService } from '../services/audit.js';
import { currentUser, requirePermission } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errors.js';

const createSchema = z.object({
  email: z.string().email().max(255), displayName: z.string().trim().min(1).max(255),
  password: z.string().min(12).max(128), roles: z.array(z.string().min(1).max(80)).min(1).max(10),
  customerId: z.string().uuid().nullable().optional(), driverId: z.string().uuid().nullable().optional()
}).refine(v => !(v.customerId && v.driverId), 'A user cannot be both a customer and a driver');
const rolesSchema = z.object({ roles: z.array(z.string().min(1).max(80)).min(1).max(10) });
const idSchema = z.string().uuid();

async function validateRoles(db: Database, codes: string[]): Promise<void> {
  const unique = [...new Set(codes)];
  const result = await db.query<{ code: string }>('SELECT code FROM role WHERE code = ANY($1::text[])', [unique]);
  if (result.rows.length !== unique.length) throw new HttpError(400, 'UNKNOWN_ROLE', 'One or more roles do not exist');
}

export function userRoutes(db: Database, audit: AuditService): Router {
  const router = Router();
  router.post('/', requirePermission('users.manage', audit), asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    await validateRoles(db, input.roles);
    const hash = await bcrypt.hash(input.password, 12);
    const result = await db.query<{ user_id: string; email: string; display_name: string }>(
      `WITH new_user AS (
         INSERT INTO app_user(email, password_hash, display_name, status, customer_id, driver_id)
         VALUES ($1, $2, $3, 'ACTIVE', $4, $5)
         RETURNING user_id, email, display_name
       ), assigned AS (
         INSERT INTO user_role(user_id, role_id, assigned_by)
         SELECT n.user_id, r.role_id, $6 FROM new_user n JOIN role r ON r.code = ANY($7::text[])
       ) SELECT user_id, email::text, display_name FROM new_user`,
      [input.email, hash, input.displayName, input.customerId ?? null, input.driverId ?? null, currentUser(req).userId, [...new Set(input.roles)]]
    );
    const user = result.rows[0]!;
    await audit.record(req, 'user.create', 'SUCCESS', 'user', user.user_id, { roles: input.roles });
    res.status(201).json({ id: user.user_id, email: user.email, displayName: user.display_name, roles: input.roles });
  }));

  router.put('/:userId/roles', requirePermission('users.manage', audit), asyncHandler(async (req, res) => {
    const userId = idSchema.parse(req.params.userId);
    const input = rolesSchema.parse(req.body);
    await validateRoles(db, input.roles);
    const result = await db.query(
      `WITH target AS (SELECT user_id FROM app_user WHERE user_id = $1),
       removed AS (DELETE FROM user_role WHERE user_id IN (SELECT user_id FROM target)),
       assigned AS (
         INSERT INTO user_role(user_id, role_id, assigned_by)
         SELECT t.user_id, r.role_id, $2 FROM target t JOIN role r ON r.code = ANY($3::text[])
         RETURNING user_id
       ) SELECT user_id FROM target`, [userId, currentUser(req).userId, [...new Set(input.roles)]]
    );
    if (!result.rows[0]) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
    await db.query('UPDATE app_user SET token_version = token_version + 1 WHERE user_id = $1', [userId]);
    await audit.record(req, 'user.roles.replace', 'SUCCESS', 'user', userId, { roles: input.roles });
    res.status(204).end();
  }));
  return router;
}
