ALTER TABLE push_jobs
  ADD COLUMN segment jsonb,
  ADD COLUMN picture bytea;
CREATE INDEX push_history ON push_jobs(tenant_id, kind, created_at DESC);
-- Keep delivery counters for the lifetime of the job after logout / token rotation.
ALTER TABLE push_delivery DROP CONSTRAINT push_delivery_device_fkey;
ALTER TABLE push_delivery
  ADD COLUMN recipient text,
  ADD COLUMN receipt uuid,
  ADD COLUMN received_at timestamptz,
  ADD COLUMN opened_at timestamptz;
CREATE UNIQUE INDEX push_receipt ON push_delivery(receipt) WHERE receipt IS NOT NULL;
CREATE INDEX push_device_session ON push_devices(session_id);
