-- Additive isolated auth adapter table for hashed single-use MFA recovery codes.
CREATE TABLE IF NOT EXISTS "auth_adapter_mfa_recovery_code" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_adapter_mfa_recovery_code_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "auth_adapter_mfa_recovery_code_account_id_consumed_at_idx"
    ON "auth_adapter_mfa_recovery_code"("account_id", "consumed_at");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'auth_adapter_mfa_recovery_code_account_id_fkey'
    ) THEN
        ALTER TABLE "auth_adapter_mfa_recovery_code"
            ADD CONSTRAINT "auth_adapter_mfa_recovery_code_account_id_fkey"
            FOREIGN KEY ("account_id") REFERENCES "account"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;
