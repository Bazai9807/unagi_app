CREATE TABLE messenger_challenges (
  id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES tenants(id),
  provider text NOT NULL CHECK(provider IN ('telegram','whatsapp')),
  revision integer NOT NULL, proof_hash text NOT NULL, phone_hash text NOT NULL,
  phone_encrypted text NOT NULL, chat_hash text, code_hash text,
  attempts integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messenger_expiry ON messenger_challenges(expires_at);
CREATE INDEX messenger_chat ON messenger_challenges(tenant_id, chat_hash);
