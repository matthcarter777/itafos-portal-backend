import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { getConfig } from '../config/env';
import { UserEntity } from '../modules/users/user.entity';
import { RoleEntity, UserRoleEntity, RolePermissionEntity } from '../modules/roles/role.entity';
import { PermissionEntity } from '../modules/permissions/permission.entity';
import { ApproverEntity } from '../modules/approvers/approver.entity';
import { AuthSessionEntity } from '../modules/auth/session.entity';
import { AuditLogEntity } from '../modules/audit/audit.entity';
import { LoadingRequestEntity, RequestOrderEntity, RequestTransportEntity, RequestEventEntity } from '../modules/requests/request.entity';
import { RequestValidationEntity } from '../modules/validations/validation.entity';
import { ApprovalDecisionEntity } from '../modules/approvers/approval-decision.entity';
import { VirtualReservationEntity } from '../modules/reservations/reservation.entity';
import { LoadingOperationEntity } from '../modules/logistics/operation.entity';
import { ReconciliationEntity } from '../modules/reconciliation/reconciliation.entity';
import { NotificationEntity } from '../modules/notifications/notification.entity';
import { InitialSchema1764800000000 } from './migrations/1764800000000-initial-schema';
import { PublicPartialRequests1764800000001 } from './migrations/1764800000001-public-partial-requests';
import { FinancialCommitments1764800000002 } from './migrations/1764800000002-financial-commitments';
export const allEntities = [
  UserEntity, RoleEntity, UserRoleEntity, RolePermissionEntity, PermissionEntity,
  ApproverEntity, AuthSessionEntity, AuditLogEntity,
  LoadingRequestEntity, RequestOrderEntity, RequestTransportEntity, RequestEventEntity,
  RequestValidationEntity, ApprovalDecisionEntity, VirtualReservationEntity,
  LoadingOperationEntity, ReconciliationEntity, NotificationEntity,
];
export function makeDataSource(url = getConfig().DATABASE_URL): DataSource {
  return new DataSource({
    type: 'postgres', url, entities: allEntities,
    migrations: [InitialSchema1764800000000, PublicPartialRequests1764800000001, FinancialCommitments1764800000002],
    synchronize: false,
    logging: false,
    migrationsTransactionMode: 'all',
  });
}
