CREATE TABLE mango_settings (
 tenant_id text PRIMARY KEY REFERENCES tenants(id),
 secret text NOT NULL,
 extensions jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE mango_calls (
 tenant_id text NOT NULL REFERENCES tenants(id),
 id text NOT NULL, entry text NOT NULL, extension text NOT NULL,
 seq bigint NOT NULL, state text NOT NULL, caller text NOT NULL,
 occurred_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,id)
);
CREATE INDEX mango_recent ON mango_calls(tenant_id,extension,occurred_at);
CREATE TABLE mango_drafts (
 tenant_id text NOT NULL REFERENCES tenants(id), entry text NOT NULL,
 actor text NOT NULL REFERENCES users(id), details text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,entry,actor)
);
