import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PublicPartialRequests1764800000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE loading_requests
        DROP CONSTRAINT loading_requests_status_check,
        ALTER COLUMN public_protocol DROP NOT NULL,
        ADD COLUMN draft_token_hash CHAR(64) UNIQUE,
        ADD COLUMN draft_expires_at TIMESTAMPTZ,
        ADD COLUMN estimated_amount NUMERIC(36,10) CHECK (estimated_amount >= 0),
        ADD CONSTRAINT loading_requests_status_check CHECK (status IN
          ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','LOADING','FINALIZED','CANCELLED')),
        ADD CONSTRAINT ck_request_draft_protocol CHECK (
          (status = 'DRAFT' AND public_protocol IS NULL AND draft_token_hash IS NOT NULL)
          OR (status <> 'DRAFT' AND public_protocol IS NOT NULL)
        ),
        ADD CONSTRAINT ck_request_draft_token CHECK (
          (draft_token_hash IS NULL) = (draft_expires_at IS NULL)
        );
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE loading_requests
        DROP CONSTRAINT ck_request_draft_token,
        DROP CONSTRAINT ck_request_draft_protocol,
        DROP CONSTRAINT loading_requests_status_check,
        ALTER COLUMN public_protocol SET NOT NULL,
        DROP COLUMN draft_token_hash,
        DROP COLUMN draft_expires_at,
        DROP COLUMN estimated_amount,
        ADD CONSTRAINT loading_requests_status_check CHECK (status IN
          ('PENDING_APPROVAL','APPROVED','REJECTED','LOADING','FINALIZED','CANCELLED'));
    `);
  }
}
