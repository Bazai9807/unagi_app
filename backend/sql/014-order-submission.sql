-- No backfill. Existing orders can only be reconciled, never submitted again.
CREATE TABLE iiko_submission (
  order_id text PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  payload text,
  queued_at timestamptz NOT NULL DEFAULT now(),
  retry_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  CHECK ((started_at IS NULL) = (payload IS NOT NULL))
);
CREATE INDEX iiko_queue_due ON iiko_submission(retry_at) WHERE started_at IS NULL;
CREATE INDEX iiko_sending ON orders(tenant_id, updated_at) WHERE mode='live' AND status='sending';
ALTER TABLE bank_checkout ADD COLUMN terminal_hash text;
ALTER TABLE bank_checkout ADD COLUMN refund_requested_at timestamptz;
ALTER TABLE bank_checkout ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE bank_checkout ALTER COLUMN provider_id DROP NOT NULL;
ALTER TABLE bank_checkout ADD CHECK (provider_id IS NOT NULL OR status IN ('initializing','cancelled'));
CREATE UNIQUE INDEX bank_customer_active ON bank_checkout(customer_id)
  WHERE status IN ('initializing','pending');

-- Fence delayed POST requests before letting a client forget an unresolved key.
CREATE TABLE missing_checkout (
  idem text PRIMARY KEY,
  first_seen timestamptz NOT NULL DEFAULT now(),
  abandoned boolean NOT NULL DEFAULT false
);
