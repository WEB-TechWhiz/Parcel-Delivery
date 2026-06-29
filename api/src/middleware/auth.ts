import type { RequestHandler } from 'express';
import type { Database } from '../db/pool.js';
import type { AuditService } from '../services/audit.js';
import type { TokenService } from '../services/tokens.js';
import { HttpError } from './errors.js';

export interface AuthUser {
  userId: string;
  email: string;
  displayName: string;
  customerId: string | null;
  driverId: string | null;
  roles: string[];
  permissions: Set<string>;
  tokenVersion: number;
}

interface UserRow {
  user_id: string;
  email: string;
  display_name: string;
  customer_id: string | null;
  driver_id: string | null;
  status: string;
  token_version: number;
  roles: string[] | null;
  permissions: string[] | null;
}

export function authenticate(db: Database, tokens: TokenService): RequestHandler {
  return async (req, _res, next) => {
    try {
      const header = req.get('authorization');
      if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'AUTH_REQUIRED', 'Bearer token required');
      const claims = await tokens.verify(header.slice(7));
      const result = await db.query<UserRow>(
        `SELECT u.user_id, u.email::text, u.display_name, u.customer_id, u.driver_id,
                u.status, u.token_version,
                COALESCE(array_agg(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), '{}') roles,
                COALESCE(array_agg(DISTINCT p.code) FILTER (WHERE p.code IS NOT NULL), '{}') permissions
         FROM app_user u
         LEFT JOIN user_role ur ON ur.user_id = u.user_id
         LEFT JOIN role r ON r.role_id = ur.role_id
         LEFT JOIN role_permission rp ON rp.role_id = r.role_id
         LEFT JOIN permission p ON p.permission_id = rp.permission_id
         WHERE u.user_id = $1
         GROUP BY u.user_id`,
        [claims.userId]
      );
      const row = result.rows[0];
      if (!row || row.status !== 'ACTIVE' || row.token_version !== claims.tokenVersion) {
        throw new HttpError(401, 'TOKEN_REVOKED', 'Token is no longer valid');
      }
      req.authUser = {
        userId: row.user_id, email: row.email, displayName: row.display_name,
        customerId: row.customer_id, driverId: row.driver_id,
        roles: row.roles ?? [], permissions: new Set(row.permissions ?? []), tokenVersion: row.token_version
      };
      next();
    } catch (error) {
      next(error instanceof HttpError ? error : new HttpError(401, 'INVALID_TOKEN', 'Token is invalid or expired'));
    }
  };
}

export function requirePermission(permission: string, audit: AuditService): RequestHandler {
  return async (req, _res, next) => {
    if (req.authUser?.permissions.has(permission)) return next();
    try { await audit.record(req, `permission.${permission}`, 'DENIED', undefined, undefined, { requiredPermission: permission }); }
    catch (error) { console.error('Failed to write authorization audit', error); }
    next(new HttpError(403, 'FORBIDDEN', `Permission required: ${permission}`));
  };
}

export function currentUser(req: Express.Request): AuthUser {
  if (!req.authUser) throw new HttpError(401, 'AUTH_REQUIRED', 'Authentication required');
  return req.authUser;
}
