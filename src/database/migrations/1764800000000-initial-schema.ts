import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1764800000000 implements MigrationInterface {
  name = 'InitialSchema1764800000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE users (
        id UUID PRIMARY KEY,
        email VARCHAR(254) NOT NULL UNIQUE,
        full_name VARCHAR(160) NOT NULL,
        password_hash TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        token_version INTEGER NOT NULL DEFAULT 0 CHECK (token_version >= 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ,
        CONSTRAINT ck_users_email_lowercase CHECK (email = lower(email))
      );
      CREATE TABLE roles (
        id UUID PRIMARY KEY, code VARCHAR(80) NOT NULL UNIQUE,
        description VARCHAR(255) NOT NULL,
        is_system BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE permissions (
        id UUID PRIMARY KEY, code VARCHAR(100) NOT NULL UNIQUE,
        description VARCHAR(255) NOT NULL
      );
      CREATE TABLE user_roles (
        id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT uq_user_role UNIQUE (user_id, role_id)
      );
      CREATE TABLE role_permissions (
        id UUID PRIMARY KEY, role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
        permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE RESTRICT,
        CONSTRAINT uq_role_permission UNIQUE (role_id, permission_id)
      );
      CREATE TABLE approvers (
        id UUID PRIMARY KEY, user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        scope JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT ck_approver_scope CHECK (jsonb_typeof(scope) = 'object')
      );
      CREATE TABLE auth_sessions (
        id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        refresh_token_hash CHAR(64) NOT NULL UNIQUE,
        family_id UUID NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        replaced_by_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_used_at TIMESTAMPTZ,
        ip_address VARCHAR(64), user_agent VARCHAR(512)
      );
      CREATE INDEX ix_sessions_user ON auth_sessions(user_id);
      CREATE INDEX ix_sessions_family ON auth_sessions(family_id);
      CREATE INDEX ix_sessions_active ON auth_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
      CREATE TABLE loading_requests (
        id UUID PRIMARY KEY, public_protocol VARCHAR(40) NOT NULL UNIQUE,
        customer_cnpj CHAR(14) NOT NULL, matrix_name VARCHAR(160),
        contact_email VARCHAR(254) NOT NULL,
        kind VARCHAR(20) NOT NULL CHECK (kind IN ('PARCIAL','FINAL_SALDO')),
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN
          ('PENDING_APPROVAL','APPROVED','REJECTED','LOADING','FINALIZED','CANCELLED')),
        requested_for DATE NOT NULL,
        requested_quantity NUMERIC(18,4) CHECK (requested_quantity > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT ck_request_partial_qty CHECK (kind <> 'PARCIAL' OR requested_quantity IS NOT NULL)
      );
      CREATE INDEX ix_request_status_day ON loading_requests(status, requested_for);
      CREATE INDEX ix_request_customer ON loading_requests(customer_cnpj, created_at DESC);
      CREATE TABLE request_orders (
        id UUID PRIMARY KEY,
        request_id UUID NOT NULL REFERENCES loading_requests(id) ON DELETE RESTRICT,
        order_number INTEGER NOT NULL CHECK (order_number > 0),
        customer_cnpj CHAR(14) NOT NULL,
        item_code VARCHAR(60), establishment_code VARCHAR(20), freight_type VARCHAR(30),
        destination_key VARCHAR(200),
        available_snapshot NUMERIC(18,4) CHECK (available_snapshot >= 0),
        requested_quantity NUMERIC(18,4) NOT NULL CHECK (requested_quantity > 0),
        unit_price_snapshot NUMERIC(18,6) CHECK (unit_price_snapshot >= 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT uq_request_order UNIQUE (request_id, order_number, customer_cnpj)
      );
      CREATE INDEX ix_request_order_lookup ON request_orders(customer_cnpj, order_number);
      CREATE TABLE request_transports (
        id UUID PRIMARY KEY,
        request_id UUID NOT NULL UNIQUE REFERENCES loading_requests(id) ON DELETE RESTRICT,
        transporter_cnpj CHAR(14), driver_name VARCHAR(160), vehicle_plate VARCHAR(12),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE request_validations (
        id UUID PRIMARY KEY,
        request_id UUID NOT NULL REFERENCES loading_requests(id) ON DELETE RESTRICT,
        validation_code VARCHAR(80) NOT NULL,
        result VARCHAR(20) NOT NULL CHECK (result IN ('PASS','FAIL','PENDING')),
        evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
        checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX ix_validation_request ON request_validations(request_id, checked_at DESC);
      CREATE TABLE approval_decisions (
        id UUID PRIMARY KEY,
        request_id UUID NOT NULL REFERENCES loading_requests(id) ON DELETE RESTRICT,
        approver_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        decision VARCHAR(20) NOT NULL CHECK (decision IN ('APPROVED','REJECTED')),
        reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX ix_decisions_request ON approval_decisions(request_id, created_at DESC);
      CREATE TABLE virtual_reservations (
        id UUID PRIMARY KEY,
        request_order_id UUID NOT NULL REFERENCES request_orders(id) ON DELETE RESTRICT,
        quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
        status VARCHAR(20) NOT NULL CHECK (status IN ('ACTIVE','RELEASED','CONSUMED')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), released_at TIMESTAMPTZ
      );
      CREATE INDEX ix_reservation_order_state ON virtual_reservations(request_order_id, status);
      CREATE UNIQUE INDEX uq_active_reservation_per_request_order ON virtual_reservations(request_order_id)
        WHERE status = 'ACTIVE';
      CREATE TABLE loading_operations (
        id UUID PRIMARY KEY,
        request_id UUID NOT NULL REFERENCES loading_requests(id) ON DELETE RESTRICT,
        scheduled_for TIMESTAMPTZ, started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ,
        operator_id UUID REFERENCES users(id) ON DELETE RESTRICT,
        status VARCHAR(30) NOT NULL CHECK (status IN ('SCHEDULED','IN_PROGRESS','FINISHED','CANCELLED')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX ix_operations_schedule ON loading_operations(scheduled_for);
      CREATE TABLE reconciliations (
        id UUID PRIMARY KEY,
        request_order_id UUID NOT NULL REFERENCES request_orders(id) ON DELETE RESTRICT,
        invoice_number VARCHAR(60),
        invoiced_quantity NUMERIC(18,4) CHECK (invoiced_quantity >= 0),
        state VARCHAR(20) NOT NULL CHECK (state IN ('PENDING','MATCHED','DIVERGENT')),
        evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
        checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX ix_reconcile_request_order ON reconciliations(request_order_id);
      CREATE TABLE request_events (
        id UUID PRIMARY KEY,
        request_id UUID NOT NULL REFERENCES loading_requests(id) ON DELETE RESTRICT,
        actor_id UUID REFERENCES users(id) ON DELETE RESTRICT,
        event_type VARCHAR(100) NOT NULL, previous_status VARCHAR(30), next_status VARCHAR(30),
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX ix_request_events ON request_events(request_id, created_at DESC);
      CREATE TABLE notifications (
        id UUID PRIMARY KEY,
        request_id UUID REFERENCES loading_requests(id) ON DELETE RESTRICT,
        destination VARCHAR(254) NOT NULL, template_code VARCHAR(80) NOT NULL,
        status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING','SENT','FAILED')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ
      );
      CREATE INDEX ix_notifications_pending ON notifications(status, created_at);
      CREATE TABLE audit_logs (
        id UUID PRIMARY KEY,
        actor_id UUID REFERENCES users(id) ON DELETE RESTRICT,
        action VARCHAR(100) NOT NULL,
        entity_name VARCHAR(100) NOT NULL, entity_id UUID,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), ip_address VARCHAR(64)
      );
      CREATE INDEX ix_audit_time ON audit_logs(created_at DESC);
      CREATE INDEX ix_audit_entity ON audit_logs(entity_name, entity_id, created_at DESC);
      CREATE FUNCTION prevent_history_mutation() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'Historical records are append-only'; END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION prevent_history_mutation();
      CREATE TRIGGER immutable_events BEFORE UPDATE OR DELETE ON request_events
        FOR EACH ROW EXECUTE FUNCTION prevent_history_mutation();
      CREATE TRIGGER immutable_decisions BEFORE UPDATE OR DELETE ON approval_decisions
        FOR EACH ROW EXECUTE FUNCTION prevent_history_mutation();
      CREATE TRIGGER immutable_validations BEFORE UPDATE OR DELETE ON request_validations
        FOR EACH ROW EXECUTE FUNCTION prevent_history_mutation();
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS audit_logs;
      DROP TABLE IF EXISTS notifications;
      DROP TABLE IF EXISTS request_events;
      DROP TABLE IF EXISTS reconciliations;
      DROP TABLE IF EXISTS loading_operations;
      DROP TABLE IF EXISTS virtual_reservations;
      DROP TABLE IF EXISTS approval_decisions;
      DROP TABLE IF EXISTS request_validations;
      DROP TABLE IF EXISTS request_transports;
      DROP TABLE IF EXISTS request_orders;
      DROP TABLE IF EXISTS loading_requests;
      DROP TABLE IF EXISTS auth_sessions;
      DROP TABLE IF EXISTS approvers;
      DROP TABLE IF EXISTS role_permissions;
      DROP TABLE IF EXISTS user_roles;
      DROP TABLE IF EXISTS permissions;
      DROP TABLE IF EXISTS roles;
      DROP TABLE IF EXISTS users;
      DROP FUNCTION IF EXISTS prevent_history_mutation();
    `);
  }
}
