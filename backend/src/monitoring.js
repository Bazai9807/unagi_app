import {one} from './db.js';

// This projection is also used by a systemd timer when the API is down.
// A single SELECT gives consistent counts without loading customer data.
export async function operationalCounts(db) {
  return one(db, `SELECT
    (SELECT count(*)::int FROM orders WHERE mode='live'
       AND (status='review' OR (status='sending' AND created_at<now()-interval '2 minutes'))) AS submission_review,
    (SELECT count(*)::int FROM bank_checkout
       WHERE (status='initializing' AND created_at<now()-interval '2 minutes')
       OR (status='pending' AND (updated_at<now()-interval '2 minutes' OR created_at<now()-interval '30 minutes'))) AS bank_waiting,
    (SELECT count(*)::int FROM bank_checkout b JOIN orders o ON b.id=o.id
       WHERE b.status='submitted' AND o.mode='live' AND o.payment_status='paid'
       AND o.status IN ('cancelled','rejected')) AS refund_review,
    (SELECT count(*)::int FROM push_delivery WHERE state='pending'
       AND retry<now()-interval '10 minutes') AS delayed_push,
    (SELECT count(*)::int FROM records b
       JOIN records brand ON brand.tenant_id=b.tenant_id AND brand.kind='brand'
         AND brand.id=b.data->>'brandId' AND brand.data->>'active'='true'
       JOIN records link ON link.tenant_id=b.tenant_id AND link.kind='integration'
         AND link.id='iiko_'||(b.data->>'brandId') AND link.data->>'secret' IS NOT NULL
       LEFT JOIN records s ON s.tenant_id=b.tenant_id AND s.kind='orderImport'
         AND s.id=(b.data->>'brandId')||':'||(b.data->>'organizationId')
       WHERE b.kind='branch' AND b.data->>'active'='true'
         AND COALESCE(b.data->>'organizationId','')<>'' AND COALESCE(b.data->>'terminalGroupId','')<>''
         AND (s.data->>'error' IS NOT NULL OR COALESCE((s.data->>'lastSuccess')::timestamptz,s.created_at,b.created_at)
              <now()-interval '15 minutes')) AS import_review`);
}

export function operationalReport(counts, httpOk, freeMiB) {
  const attention=[];
  if(!httpOk)attention.push('http');
  if(freeMiB==null || freeMiB<1024)attention.push('disk');
  if(!counts)attention.push('database');
  else for(const [key,n] of Object.entries(counts))if(n>0)attention.push(key);
  return {event:'service_check',httpOk,freeMiB,counts,attention};
}

export function slowRequest(req,reply) {
  const route=req.routeOptions?.url;
  if(!route?.startsWith('/api/') || reply.statusCode>=500)return;
  // The tracking endpoint intentionally long-polls for 18 seconds.
  const limit=route==='/api/public/:tenant/orders/active'?22000:2000;
  if(!Number.isFinite(reply.elapsedTime)||reply.elapsedTime<limit)return;
  return {event:'slow_request',route,method:req.method,status:reply.statusCode,
    durationMs:Math.round(reply.elapsedTime),requestId:req.id};
}
