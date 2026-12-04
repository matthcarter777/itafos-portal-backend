import { EntitySchema } from 'typeorm';
export interface Notification { id: string; requestId: string | null; destination: string; templateCode: string; status: string; attempts: number; payload: Record<string, unknown>; createdAt: Date; sentAt: Date | null; }
export const NotificationEntity = new EntitySchema<Notification>({ name: 'Notification', tableName: 'notifications', columns: {
  id: { type: 'uuid', primary: true }, requestId: { name: 'request_id', type: 'uuid', nullable: true },
  destination: { type: 'varchar', length: 254 }, templateCode: { name: 'template_code', type: 'varchar', length: 80 },
  status: { type: 'varchar', length: 20 }, attempts: { type: 'int', default: 0 },
  payload: { type: 'jsonb', default: {} }, createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  sentAt: { name: 'sent_at', type: 'timestamptz', nullable: true },
} });
