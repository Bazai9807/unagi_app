-- Historical contact, delivery and staff fields stay encrypted and order-scoped.
CREATE TABLE guest_order_details (
  tenant_id text NOT NULL REFERENCES tenants(id),
  order_id text NOT NULL,
  phone_hash text NOT NULL,
  encrypted text NOT NULL,
  PRIMARY KEY (tenant_id,order_id)
);
