import type { Database } from '../db/pool.js';
import type { AuthUser } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';

interface TaskScopeRow {
  delivery_task_id: string;
  order_id: string;
  driver_id: string;
  customer_id: string;
}

export async function authorizeTask(db: Database, user: AuthUser, taskId: string): Promise<TaskScopeRow> {
  const result = await db.query<TaskScopeRow>(
    `SELECT dt.delivery_task_id, dt.order_id, dt.driver_id, o.customer_id
     FROM delivery_task dt JOIN "order" o ON o.order_id = dt.order_id
     WHERE dt.delivery_task_id = $1`, [taskId]
  );
  const task = result.rows[0];
  if (!task) throw new HttpError(404, 'TASK_NOT_FOUND', 'Delivery task not found');
  const elevated = user.permissions.has('delivery.manage') || user.permissions.has('pod.review');
  const assignedDriver = Boolean(user.driverId && user.driverId === task.driver_id);
  const owningCustomer = Boolean(user.customerId && user.customerId === task.customer_id);
  if (!elevated && !assignedDriver && !owningCustomer) throw new HttpError(404, 'TASK_NOT_FOUND', 'Delivery task not found');
  return task;
}

export async function authorizeOrder(db: Database, user: AuthUser, orderId: string): Promise<void> {
  if (user.roles.some(r => ['ADMIN', 'OPS_MANAGER', 'DISPATCHER', 'FINANCE', 'SUPPORT'].includes(r))) return;
  const result = await db.query(
    `SELECT 1 FROM "order" o
     WHERE o.order_id = $1 AND (
       ($2::uuid IS NOT NULL AND o.customer_id = $2) OR
       ($3::uuid IS NOT NULL AND EXISTS (
         SELECT 1 FROM delivery_task dt WHERE dt.order_id = o.order_id AND dt.driver_id = $3
       ))
     )`, [orderId, user.customerId, user.driverId]
  );
  if (!result.rows[0]) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
}
