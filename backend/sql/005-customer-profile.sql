ALTER TABLE customers ADD COLUMN profile_encrypted text,
  ADD COLUMN profile_due timestamptz,
  ADD COLUMN profile_attempts integer NOT NULL DEFAULT 0;
CREATE INDEX customers_profile_due ON customers(profile_due) WHERE profile_due IS NOT NULL;
