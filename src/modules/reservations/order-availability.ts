import type { EntityManager } from 'typeorm';
import { toScaledInteger } from '../../shared/utils/decimal';

// Escritas futuras que alterem o comprometimento devem adquirir este mesmo lock.
export async function lockOrder(manager: EntityManager, cnpj: string, orderNumber: number): Promise<void> {
  await manager.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('itafos:order:' || $1 || ':' || $2, 0))",
    [cnpj, String(orderNumber)],
  );
}

export async function getAvailableQuantity(
  manager: EntityManager, cnpj: string, orderNumber: number, datasulQuantity: string, excludeRequestId?: string,
): Promise<bigint> {
  const [{ committed }]: { committed: string }[] = await manager.query(`
    SELECT COALESCE(SUM(reservation.quantity), 0)::text AS committed
    FROM request_orders AS orders
    JOIN loading_requests AS request ON request.id = orders.request_id
    JOIN virtual_reservations AS reservation ON reservation.request_order_id = orders.id
    WHERE orders.customer_cnpj = $1 AND orders.order_number = $2
      AND ($3::uuid IS NULL OR request.id <> $3)
      AND reservation.status IN ('ACTIVE', 'CONSUMED')
      AND (
        request.status IN ('PENDING_APPROVAL', 'APPROVED', 'LOADING')
        OR (
          (request.status = 'FINALIZED' OR (
            request.status = 'CANCELLED' AND EXISTS (
              SELECT 1 FROM loading_operations AS operation WHERE operation.request_id = request.id
                AND (operation.started_at IS NOT NULL OR operation.finished_at IS NOT NULL
                  OR operation.status IN ('IN_PROGRESS', 'FINISHED'))
            )
          ))
          AND NOT EXISTS (
            SELECT 1 FROM reconciliations WHERE request_order_id = orders.id AND state = 'MATCHED'
          )
        )
      )
  `, [cnpj, orderNumber, excludeRequestId ?? null]);
  const available = toScaledInteger(datasulQuantity) - toScaledInteger(committed);
  return available > 0n ? available : 0n;
}
