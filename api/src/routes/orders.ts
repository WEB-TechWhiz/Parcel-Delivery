import { Router } from 'express';
import { z } from 'zod';
import type { Database } from '../db/pool.js';
import type { AuditService } from '../services/audit.js';
import type { PiiCrypto } from '../services/pii.js';
import { maskName, maskPhone, maskPostal } from '../services/pii.js';
import { authorizeOrder } from '../services/access.js';
import { currentUser, requirePermission } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errors.js';

interface OrderRow {
  order_id: string; order_number: string; status: string; recipient_name: string; recipient_phone: string;
  recipient_address: string; recipient_city: string; recipient_postal: string;
  recipient_name_cipher: string | null; recipient_phone_cipher: string | null;
  recipient_address_cipher: string | null; recipient_city_cipher: string | null; recipient_postal_cipher: string | null;
}

export function orderRoutes(db: Database, pii: PiiCrypto, audit: AuditService): Router {
  const router = Router();
  router.get('/:orderId', requirePermission('orders.read', audit), asyncHandler(async (req, res) => {
    const orderId = z.string().uuid().parse(req.params.orderId);
    const user = currentUser(req);
    await authorizeOrder(db, user, orderId);
    const result = await db.query<OrderRow>(
      `SELECT o.order_id, o.order_number, o.status, o.recipient_name, o.recipient_phone,
              o.recipient_address, o.recipient_city, o.recipient_postal,
              p.recipient_name_cipher, p.recipient_phone_cipher, p.recipient_address_cipher,
              p.recipient_city_cipher, p.recipient_postal_cipher
       FROM "order" o LEFT JOIN order_pii p ON p.order_id = o.order_id WHERE o.order_id = $1`, [orderId]
    );
    const row = result.rows[0];
    if (!row) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
    const reveal = user.permissions.has('orders.pii.read');
    let recipient;
    if (reveal) {
      const encrypted = Boolean(row.recipient_name_cipher);
      recipient = encrypted ? {
        name: pii.decrypt(row.recipient_name_cipher!), phone: pii.decrypt(row.recipient_phone_cipher!),
        address: pii.decrypt(row.recipient_address_cipher!), city: pii.decrypt(row.recipient_city_cipher!),
        postalCode: pii.decrypt(row.recipient_postal_cipher!)
      } : { name: row.recipient_name, phone: row.recipient_phone, address: row.recipient_address, city: row.recipient_city, postalCode: row.recipient_postal };
      await audit.record(req, 'order.pii.read', 'SUCCESS', 'order', orderId, { source: encrypted ? 'encrypted' : 'legacy_plaintext' });
    } else {
      recipient = { name: maskName(row.recipient_name), phone: maskPhone(row.recipient_phone), address: '[REDACTED]', city: row.recipient_city, postalCode: maskPostal(row.recipient_postal) };
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ id: row.order_id, orderNumber: row.order_number, status: row.status, recipient, piiRevealed: reveal });
  }));
  return router;
}
