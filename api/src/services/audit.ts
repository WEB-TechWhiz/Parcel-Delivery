import type { Request } from 'express';
import type { Database } from '../db/pool.js';

export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILURE';

export class AuditService {
  constructor(private readonly db: Database) {}

  async record(req: Request, action: string, outcome: AuditOutcome, resourceType?: string, resourceId?: string, metadata: Record<string, unknown> = {}): Promise<void> {
    await this.db.query(
      `INSERT INTO security_audit_event
       (actor_user_id, action, resource_type, resource_id, outcome, request_id, source_ip, user_agent, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, '')::inet, $8, $9)`,
      [req.authUser?.userId ?? null, action, resourceType ?? null, resourceId ?? null, outcome,
       req.requestId, req.ip ?? '', req.get('user-agent') ?? null, metadata]
    );
  }
}
