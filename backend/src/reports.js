import {businessStatus} from './admin-orders.js';
import { z } from 'zod';
import { rows } from './db.js';
import { csv } from './domain.js';
import { need } from './security.js';
const query=z.object({from:z.string().date().optional(),to:z.string().date().optional(),mode:z.enum(['live','sandbox']).default('sandbox'),branch:z.string().max(100).optional(),brandId:z.string().max(80).optional(),format:z.enum(['json','csv']).default('json')});
const metadata={coverage:'Заказы приложения и синхронизированные доставки и самовывоз iiko',timezone:'Europe/Moscow',
    unavailable:['Себестоимость и прибыль: нет данных iiko','Воронка и брошенные корзины: события мобильного приложения ещё не подключены','Лояльность: нет данных iikoCard']};
const filtered=`FROM orders WHERE tenant_id=$1 AND mode=$2
  AND created_at>=($3::date::timestamp AT TIME ZONE 'Europe/Moscow')
  AND created_at<(($4::date+1)::timestamp AT TIME ZONE 'Europe/Moscow')
  AND ($5::text IS NULL OR brand_id=$5) AND ($6::text IS NULL OR branch_id=$6)`;

// Single statement, single snapshot. Only dimensions, aggregates and products
// leave PostgreSQL. Delivery / contact details are not part of this projection.
export async function aggregateReports(db,args){
  if(args.length===5)args=[...args,null];
  const [report]=await rows(db,`WITH selected AS (
    SELECT id,created_at,total,payment_status,
      CASE WHEN status='cancelled' AND data->>'cancellationReason'='Перенос на другую точку'
        THEN 'transferred' ELSE status END AS state,
      status IN ('completed','closed') AS complete,
      COALESCE((data->>'refunded')::bigint,0) AS refunded,
      COALESCE((data->>'delivery')::bigint,(data->>'deliveryFeeMinor')::bigint,0) AS delivery,
      data->>'brandName' AS brand,data->>'branchName' AS branch,
      data->>'methodName' AS method,data->>'fulfillment' AS fulfillment,
      CASE WHEN status IN ('completed','closed') THEN data->'lines' END AS lines
      ${filtered}
    ), chart AS (
      SELECT dimension,label,sum(amount) AS value,min(created_at) AS first_seen
      FROM selected CROSS JOIN LATERAL (VALUES
        ('byDay',to_char(created_at AT TIME ZONE 'Europe/Moscow','YYYY-MM-DD'),total),
        ('byHour',to_char(created_at AT TIME ZONE 'Europe/Moscow','HH24'),1),
        ('hourlyValue',to_char(created_at AT TIME ZONE 'Europe/Moscow','HH24'),total),('byBranchCount',branch,1),('byBrand',brand,total),('byBranch',branch,total),('byStatus',state,1),
        ('byPayment',method,1),('byFulfillment',fulfillment,1)
      ) dimensions(dimension,label,amount)
      GROUP BY dimension,label
    ), series AS (
      SELECT dimension,jsonb_agg(jsonb_build_object('label',label,'value',value)
        ORDER BY CASE WHEN dimension='byDay' THEN label END,value DESC,first_seen,label) AS items
      FROM chart GROUP BY dimension
    ), products AS (
      SELECT line->>'productId' AS product_id,
        (array_agg(line->>'name' ORDER BY created_at,id))[1] AS label,
        sum((line->>'quantity')::numeric) AS quantity,sum((line->>'sum')::numeric) AS value
      FROM selected CROSS JOIN LATERAL jsonb_array_elements(lines) AS line
      WHERE complete GROUP BY line->>'productId'
    )
    SELECT jsonb_build_object('orders',count(*),'completed',count(*) FILTER(WHERE complete),
      'cancelled',count(*) FILTER(WHERE state='cancelled'),'transferred',count(*) FILTER(WHERE state='transferred'),
      'orderValue',COALESCE(sum(total),0),'paid',COALESCE(sum(total) FILTER(WHERE payment_status='paid'),0),
      'refunds',COALESCE(sum(refunded),0),'average',COALESCE(round(avg(total) FILTER(WHERE complete)),0),
      'delivery',COALESCE(sum(delivery) FILTER(WHERE complete),0)) AS summary,
      (SELECT jsonb_object_agg(dimension,items) FROM series) AS charts,
      (SELECT jsonb_agg(jsonb_build_object('productId',product_id,'label',label,
        'quantity',quantity,'value',value) ORDER BY value DESC,product_id) FROM products) AS products
    FROM selected`,args);
  return {...metadata,summary:report.summary,byDay:[],byHour:[],hourlyValue:[],byBranchCount:[],byBrand:[],byBranch:[],byStatus:[],
    byPayment:[],byFulfillment:[],...report.charts,products:report.products||[]};
}
export function registerReports(app,db){
  app.get('/api/admin/:tenant/reports',async(req,reply)=>{
    const tenant=await app.scope(req,['owner','manager','analyst']),q=query.parse(req.query);
    const from=q.from||'2020-01-01',to=q.to||new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});need(from<=to,400,'Начало периода позже окончания');
    const args=[tenant,q.mode,from,to,q.brandId||null,q.branch||null];
    if(q.format!=='csv')return {from,to,mode:q.mode,...await aggregateReports(db,args)};
    const result=await rows(db,`SELECT id,created_at,status,payment_status,total,mode,
      jsonb_build_object('brandName',data->>'brandName','branchName',data->>'branchName',
        'cancellationReason',data->>'cancellationReason') AS data
      ${filtered} ORDER BY created_at`,args);
    reply.header('content-type','text/csv; charset=utf-8').header('content-disposition','attachment; filename="orders.csv"');
    return csv(['ID','Дата','Бренд','Точка','Статус','Оплата','Сумма ₽','Режим'],result.map(o=>
      [o.id,new Date(o.created_at).toISOString(),o.data.brandName,o.data.branchName,businessStatus(o),o.payment_status,(o.total/100).toFixed(2),o.mode]));
  });
}
