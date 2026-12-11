import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FinancialCommitments1764800000002 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE virtual_reservations ADD COLUMN financial_amount NUMERIC(36,10)
        CHECK (financial_amount >= 0);
      ALTER TABLE reconciliations
        ADD COLUMN erp_credit_reflected_amount NUMERIC(36,10),
        ADD COLUMN erp_credit_reference TEXT,
        ADD CONSTRAINT ck_reconciliation_credit_evidence CHECK (
          (erp_credit_reflected_amount IS NULL AND erp_credit_reference IS NULL)
          OR (state = 'MATCHED' AND erp_credit_reflected_amount IS NOT NULL AND erp_credit_reflected_amount >= 0
            AND erp_credit_reference IS NOT NULL AND length(btrim(erp_credit_reference)) > 0)
        );
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE reconciliations DROP CONSTRAINT ck_reconciliation_credit_evidence,
        DROP COLUMN erp_credit_reference, DROP COLUMN erp_credit_reflected_amount;
      ALTER TABLE virtual_reservations DROP COLUMN financial_amount;
    `);
  }
}
