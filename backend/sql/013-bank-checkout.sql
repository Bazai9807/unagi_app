CREATE TABLE bank_checkout (
  id text PRIMARY KEY, customer_id text NOT NULL, idem text UNIQUE NOT NULL,
  digest text NOT NULL, amount integer NOT NULL CHECK (amount > 0),
  provider_id text NOT NULL UNIQUE, payload text, status text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX bank_customer_pending ON bank_checkout(customer_id) WHERE status='pending';
CREATE INDEX bank_poll ON bank_checkout(status, updated_at);
