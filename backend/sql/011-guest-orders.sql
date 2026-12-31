-- Historical iiko reporting data never enters the live order workflow.
CREATE TABLE guest_order_archive (
 tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL,
 phone_hash text NOT NULL, created_at timestamptz NOT NULL,
 brand_id text NOT NULL, branch_id text NOT NULL,
 status text NOT NULL CHECK(status IN ('closed','cancelled')),
 total bigint NOT NULL, data jsonb NOT NULL,
 PRIMARY KEY(tenant_id,id)
);
CREATE INDEX guest_archive_history ON guest_order_archive(tenant_id,phone_hash,created_at DESC);
