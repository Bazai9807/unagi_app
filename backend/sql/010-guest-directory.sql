CREATE TABLE guest_sync (
 tenant_id text PRIMARY KEY REFERENCES tenants(id),
 minutes integer NOT NULL DEFAULT 15 CHECK(minutes BETWEEN 1 AND 1440),
 last_run timestamptz, added integer NOT NULL DEFAULT 0
);
CREATE TABLE iiko_guests (
 tenant_id text NOT NULL REFERENCES tenants(id), phone_hash text NOT NULL,
 imported_contact text, visible boolean NOT NULL DEFAULT false,
 PRIMARY KEY(tenant_id,phone_hash)
);
CREATE INDEX guest_pending ON iiko_guests(tenant_id) WHERE NOT visible;
CREATE INDEX guest_live_orders ON orders(tenant_id,(data->>'phoneHash'),created_at DESC) WHERE mode='live';
CREATE TABLE guest_segments (
 tenant_id text NOT NULL REFERENCES tenants(id), id uuid NOT NULL, name text NOT NULL,
 revision integer NOT NULL DEFAULT 1, definition jsonb NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,name)
);
-- One historical pass. No contact data copied out of encrypted order records.
INSERT INTO iiko_guests(tenant_id,phone_hash)
 SELECT DISTINCT tenant_id,data->>'phoneHash' FROM orders
 WHERE mode='live' AND data->>'source'='iiko-import' AND coalesce(data->>'phoneHash','')<>'';
CREATE FUNCTION enqueue_guest() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.mode=NEW.mode AND OLD.data->>'phoneHash' IS NOT DISTINCT FROM NEW.data->>'phoneHash'
   AND OLD.data->>'source' IS NOT DISTINCT FROM NEW.data->>'source' THEN RETURN NEW; END IF;
 INSERT INTO iiko_guests(tenant_id,phone_hash) VALUES(NEW.tenant_id,NEW.data->>'phoneHash')
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER discover_guest AFTER INSERT OR UPDATE OF data,mode ON orders FOR EACH ROW
 WHEN (NEW.mode='live' AND NEW.data->>'source'='iiko-import' AND coalesce(NEW.data->>'phoneHash','')<>'')
 EXECUTE FUNCTION enqueue_guest();
