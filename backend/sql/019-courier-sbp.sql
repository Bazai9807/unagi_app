CREATE TABLE courier_sbp (
  order_id text PRIMARY KEY REFERENCES orders(id),
  reference text UNIQUE NOT NULL,
  courier_id text NOT NULL REFERENCES courier_accounts(id),
  amount integer NOT NULL CHECK(amount>0),
  terminal_hash text NOT NULL,
  provider_id text UNIQUE,
  payload text,
  state text NOT NULL CHECK(state IN ('initializing','pending','confirmed','cancelled','review')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
