CREATE TABLE app_icons (
 tenant_id text PRIMARY KEY REFERENCES tenants(id),
 policy jsonb NOT NULL DEFAULT '{"rules":[],"manual":[]}',
 revision integer NOT NULL DEFAULT 0,
 artwork bytea
);
CREATE TABLE icon_devices (
 session_id text PRIMARY KEY REFERENCES customer_sessions(token_hash) ON DELETE CASCADE,
 digest text UNIQUE NOT NULL
);
