import 'dotenv/config';
import { loadConfig } from '../config/env.js';
import { createPool } from '../db/pool.js';
import { PiiCrypto } from '../services/pii.js';

const config = loadConfig();
const pool = createPool(config.DATABASE_URL);
const pii = new PiiCrypto(config.PII_ENCRYPTION_KEY, config.PII_INDEX_KEY);

try {
  let migrated = 0;
  while (true) {
    const result = await pool.query<{
      order_id: string; recipient_name: string; recipient_phone: string;
      recipient_address: string; recipient_city: string; recipient_postal: string;
    }>(
      `SELECT o.order_id, o.recipient_name, o.recipient_phone, o.recipient_address,
              o.recipient_city, o.recipient_postal
       FROM "order" o LEFT JOIN order_pii p ON p.order_id = o.order_id
       WHERE p.order_id IS NULL ORDER BY o.created_at LIMIT 100`
    );
    if (result.rows.length === 0) break;
    for (const order of result.rows) {
      await pool.query(
        `INSERT INTO order_pii(order_id, recipient_name_cipher, recipient_phone_cipher,
          recipient_address_cipher, recipient_city_cipher, recipient_postal_cipher,
          phone_lookup_hash, key_version, migrated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW()) ON CONFLICT (order_id) DO NOTHING`,
        [order.order_id, pii.encrypt(order.recipient_name), pii.encrypt(order.recipient_phone),
         pii.encrypt(order.recipient_address), pii.encrypt(order.recipient_city), pii.encrypt(order.recipient_postal),
         pii.blindIndex(order.recipient_phone), config.PII_KEY_VERSION]
      );
      migrated += 1;
    }
  }
  console.log(`PII backfill complete: ${migrated} orders migrated`);
} finally {
  await pool.end();
}
