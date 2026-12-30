CREATE TABLE business_invitations (
  id text PRIMARY KEY,
  email text NOT NULL,
  token_hash text UNIQUE NOT NULL,
  created_by text NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  tenant_id text REFERENCES tenants(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
