CREATE TABLE courier_accounts (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id),
  branch_id text NOT NULL,
  name text NOT NULL,
  iiko_id text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  activation_hash text UNIQUE,
  activation_until timestamptz,
  session_hash text UNIQUE,
  session_until timestamptz,
  started_at timestamptz,
  last_seen timestamptz,
  route jsonb NOT NULL DEFAULT '[]',
  UNIQUE (tenant_id,iiko_id)
);
CREATE INDEX courier_orders ON orders(tenant_id,branch_id,(data->>'assignedCourierId'))
WHERE mode='live' AND data->>'fulfillment'='delivery';
