import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import type { Database } from '../db/pool.js';
import type { AuditService } from '../services/audit.js';
import type { PodStorage } from '../services/pod-storage.js';
import { authorizeTask } from '../services/access.js';
import { currentUser, requirePermission } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errors.js';

const id = z.string().uuid();
const uploadSchema = z.object({
  kind: z.enum(['DELIVERY_PHOTO', 'SIGNATURE']),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z.number().int().min(1).max(10 * 1024 * 1024),
  sha256: z.string().regex(/^[0-9a-f]{64}$/)
});

interface AssetRow {
  pod_asset_id: string; delivery_task_id: string; order_id: string; kind: string; status: string;
  storage_key: string; content_type: string; size_bytes: string; sha256_hex: string;
}

const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export function podRoutes(db: Database, storage: PodStorage, config: AppConfig, audit: AuditService): Router {
  const router = Router({ mergeParams: true });

  router.post('/upload', requirePermission('pod.create', audit), asyncHandler(async (req, res) => {
    const taskId = id.parse(req.params.taskId);
    const input = uploadSchema.parse(req.body);
    const user = currentUser(req);
    const task = await authorizeTask(db, user, taskId);
    const assetId = randomUUID();
    const key = `pod/${task.order_id}/${taskId}/${assetId}.${extensions[input.contentType]}`;
    const result = await db.query<{ pod_asset_id: string }>(
      `INSERT INTO pod_asset
       (pod_asset_id, delivery_task_id, order_id, kind, storage_bucket, storage_key, content_type, size_bytes, sha256_hex, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING pod_asset_id`,
      [assetId, taskId, task.order_id, input.kind, config.POD_BUCKET, key, input.contentType, input.sizeBytes, input.sha256, user.userId]
    );
    const uploadUrl = await storage.createUploadUrl({ key, contentType: input.contentType, sizeBytes: input.sizeBytes, sha256Hex: input.sha256 });
    await audit.record(req, 'pod.upload.authorize', 'SUCCESS', 'pod_asset', result.rows[0]!.pod_asset_id, { taskId, kind: input.kind });
    res.status(201).json({ assetId, uploadUrl, expiresIn: config.POD_UPLOAD_TTL_SECONDS, requiredHeaders: {
      'content-type': input.contentType,
      'x-amz-checksum-sha256': Buffer.from(input.sha256, 'hex').toString('base64'),
      'x-amz-server-side-encryption': 'AES256'
    }});
  }));

  router.post('/:assetId/complete', requirePermission('pod.create', audit), asyncHandler(async (req, res) => {
    const taskId = id.parse(req.params.taskId);
    const assetId = id.parse(req.params.assetId);
    const user = currentUser(req);
    await authorizeTask(db, user, taskId);
    const result = await db.query<AssetRow>(
      `SELECT pod_asset_id, delivery_task_id, order_id, kind, status, storage_key,
              content_type, size_bytes::text, sha256_hex
       FROM pod_asset WHERE pod_asset_id = $1 AND delivery_task_id = $2`, [assetId, taskId]
    );
    const asset = result.rows[0];
    if (!asset) throw new HttpError(404, 'POD_NOT_FOUND', 'POD asset not found');
    if (asset.status !== 'PENDING_UPLOAD') throw new HttpError(409, 'POD_NOT_PENDING', 'POD asset is not pending upload');
    let head;
    try { head = await storage.inspect(asset.storage_key); }
    catch { throw new HttpError(409, 'UPLOAD_NOT_FOUND', 'Uploaded object is not available yet'); }
    const expectedChecksum = Buffer.from(asset.sha256_hex, 'hex').toString('base64');
    const mismatch = head.ContentLength !== Number(asset.size_bytes) || head.ContentType !== asset.content_type || head.ChecksumSHA256 !== expectedChecksum;
    if (mismatch) {
      await db.query(`UPDATE pod_asset SET status = 'REJECTED', rejected_reason = 'Object metadata or checksum mismatch' WHERE pod_asset_id = $1`, [assetId]);
      await audit.record(req, 'pod.verify', 'FAILURE', 'pod_asset', assetId, { reason: 'metadata_or_checksum_mismatch' });
      throw new HttpError(422, 'POD_VERIFICATION_FAILED', 'Uploaded object failed integrity verification');
    }
    await db.query(
      `WITH verified AS (
         UPDATE pod_asset SET status = 'AVAILABLE', verified_at = NOW()
         WHERE pod_asset_id = $1 AND status = 'PENDING_UPLOAD' RETURNING delivery_task_id
       ) UPDATE delivery_task SET pod_captured_at = COALESCE(pod_captured_at, NOW())
         WHERE delivery_task_id IN (SELECT delivery_task_id FROM verified)`, [assetId]
    );
    await audit.record(req, 'pod.verify', 'SUCCESS', 'pod_asset', assetId, { taskId });
    res.json({ assetId, status: 'AVAILABLE' });
  }));

  router.get('/:assetId/url', requirePermission('pod.read', audit), asyncHandler(async (req, res) => {
    const taskId = id.parse(req.params.taskId);
    const assetId = id.parse(req.params.assetId);
    const user = currentUser(req);
    await authorizeTask(db, user, taskId);
    const result = await db.query<AssetRow>(
      `SELECT pod_asset_id, delivery_task_id, order_id, kind, status, storage_key,
              content_type, size_bytes::text, sha256_hex
       FROM pod_asset WHERE pod_asset_id = $1 AND delivery_task_id = $2 AND status = 'AVAILABLE'`, [assetId, taskId]
    );
    const asset = result.rows[0];
    if (!asset) throw new HttpError(404, 'POD_NOT_FOUND', 'Available POD asset not found');
    const downloadUrl = await storage.createDownloadUrl(asset.storage_key, `${asset.kind.toLowerCase()}-${assetId}.${extensions[asset.content_type]}`);
    await audit.record(req, 'pod.read', 'SUCCESS', 'pod_asset', assetId, { taskId });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ downloadUrl, expiresIn: config.POD_DOWNLOAD_TTL_SECONDS });
  }));
  return router;
}
