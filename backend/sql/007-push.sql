CREATE TABLE push_devices(
 token_id text PRIMARY KEY, secret text NOT NULL, session_id text NOT NULL REFERENCES customer_sessions(token_hash) ON DELETE CASCADE,
 orders boolean NOT NULL, loyalty boolean NOT NULL, marketing boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE push_jobs(
 id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES tenants(id), kind text NOT NULL,
 title text NOT NULL, body text NOT NULL, audience text NOT NULL, target text,
 due timestamptz NOT NULL, expanded boolean NOT NULL DEFAULT false, cancelled boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_due ON push_jobs(due) WHERE NOT expanded AND NOT cancelled;
CREATE TABLE push_delivery(
 job text REFERENCES push_jobs ON DELETE CASCADE, device text REFERENCES push_devices ON DELETE CASCADE,
 session_id text NOT NULL, tries int NOT NULL DEFAULT 0, state text NOT NULL DEFAULT 'pending',
 retry timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(job,device)
);
CREATE INDEX push_retry ON push_delivery(retry) WHERE state='pending';
CREATE FUNCTION push_order_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.mode='live' AND NEW.customer_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status THEN
 INSERT INTO push_jobs(id,tenant_id,kind,title,body,audience,target,due)
 VALUES ('order:'||NEW.id||':'||gen_random_uuid(),NEW.tenant_id,'orders','Статус заказа',NEW.status,'personal',NEW.customer_id,now());
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER push_order AFTER UPDATE OF status ON orders FOR EACH ROW EXECUTE FUNCTION push_order_change();
