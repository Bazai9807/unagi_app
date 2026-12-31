import {z} from 'zod';
import {one} from './db.js';
import {unseal} from './security.js';

const query=z.object({segment:z.enum(['all','new','regular','inactive']),page:z.coerce.number().int().min(1).max(1000000)});
export function registerGuestSegments(app,db,config){
  app.get('/api/admin/:tenant/guest-segments',async req=>{
    const tenant=await app.scope(req,['owner']);
    const {segment,page}=query.parse(req.query);
    const result=await one(db,`WITH stats AS (
      SELECT c.id,count(o.id)::int AS orders,max(o.created_at) AS last_order
      FROM customers c LEFT JOIN orders o ON o.customer_id=c.id AND o.tenant_id=c.tenant_id
        AND o.mode='live' AND o.status IN ('closed','delivered')
      WHERE c.tenant_id=$1 GROUP BY c.id
    ), guests AS (
      SELECT *,last_order<now()-interval '30 days' AS inactive FROM stats
    ), selected AS (
      SELECT * FROM guests WHERE $2='all' OR ($2='new' AND orders=0)
        OR ($2='regular' AND orders>=3) OR ($2='inactive' AND inactive)
      ORDER BY last_order DESC NULLS LAST,id LIMIT 20 OFFSET $3
    )
    SELECT json_build_object('all',count(*),'new',count(*) FILTER(WHERE orders=0),
      'regular',count(*) FILTER(WHERE orders>=3),'inactive',count(*) FILTER(WHERE inactive)) AS counts,
      (SELECT json_agg(json_build_object('orders',s.orders,'last',s.last_order,'phone',c.phone_encrypted,'profile',c.profile_encrypted)
        ORDER BY s.last_order DESC NULLS LAST,s.id) FROM selected s JOIN customers c ON c.id=s.id AND c.tenant_id=$1) AS guests
    FROM guests`,[tenant,segment,(page-1)*20]);
    return {counts:result.counts,guests:(result.guests||[]).map(g=>{
      const profile=g.profile?unseal(g.profile,config.key):{};
      return {orders:g.orders,last:g.last,name:[profile.firstName,profile.lastName].filter(Boolean).join(' '),phone:unseal(g.phone,config.key)};
    })};
  });
}
