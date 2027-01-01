ALTER TABLE courier_accounts ADD COLUMN position_encrypted text;
CREATE TABLE courier_operations (
  id text PRIMARY KEY,
  courier_id text NOT NULL REFERENCES courier_accounts(id),
  order_id text REFERENCES orders(id),
  kind text NOT NULL CHECK(kind IN ('incident','cash','deposit')),
  amount integer NOT NULL DEFAULT 0 CHECK(amount>=0),
  note_encrypted text,
  decision text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE INDEX courier_operations_account ON courier_operations(courier_id,created_at);
CREATE UNIQUE INDEX courier_single_collection ON courier_operations(order_id) WHERE kind='cash';
CREATE UNIQUE INDEX courier_pending_deposit ON courier_operations(courier_id) WHERE kind='deposit' AND decision IS NULL;
CREATE UNIQUE INDEX courier_pending_incident ON courier_operations(order_id) WHERE kind='incident' AND decision IS NULL;
