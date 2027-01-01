CREATE INDEX orders_customer_history ON orders(tenant_id,customer_id,created_at DESC,id DESC)
  WHERE mode='live' AND customer_id IS NOT NULL;
CREATE INDEX orders_admin_page ON orders(tenant_id,mode,created_at DESC,id DESC);
CREATE INDEX orders_admin_number ON orders(tenant_id,mode,(data->>'number'));
CREATE INDEX orders_branch_due ON orders(tenant_id,mode,branch_id,
  (to_timestamp((data->>'promisedAt')::double precision / 1000)),created_at DESC,id DESC);
CREATE INDEX orders_unhashed ON orders(tenant_id,mode,id)
  WHERE COALESCE(data->>'phoneHash','')='';
CREATE INDEX orders_events ON events(tenant_id,order_id,id);
