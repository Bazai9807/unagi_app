import {z} from 'zod';
import {rows,one} from './db.js';
import {unseal,need,keyedHash} from './security.js';

export const businessStatus=o=>o.status==='cancelled'&&o.data.cancellationReason==='Перенос на другую точку'?'transferred':o.status;
const statuses=['new','sending','unconfirmed','accepted','preparing','ready','delivering','delivered','closed','completed','cancelled','transferred','rejected','review'];
const query=z.object({
  phone:z.string().trim().max(40).default(''),
  preorders:z.enum(['yes']).optional(),dateBy:z.enum(['created','delivery']).optional(),
  mode:z.enum(['live','sandbox']).default('live'),page:z.coerce.number().int().min(1).max(1000000).default(1),number:z.string().trim().max(30).default(''),branch:z.string().max(100).default(''),from:z.string().date().optional(),to:z.string().date().optional(),fulfillment:z.enum(['delivery','pickup','']).default(''),payment:z.enum(['paid','unpaid','refunded','']).default(''),statuses:z.string().max(250).default(''),brandName:z.string().max(200).optional(),branchName:z.string().max(200).optional(),methodName:z.string().max(200).optional(),hour:z.string().regex(/^(0[0-9]|1[0-9]|2[0-3])$/).optional(),productId:z.string().max(200).optional(),refunds:z.enum(['yes']).optional()});
function orderPhone(guest,encrypted,key){
  return guest.phone||(encrypted?unseal(encrypted,key):'');
}
const digits=value=>String(value).replace(/\D/g,'').replace(/^8(?=\d{10}$)/,'7');

async function matchingPhones(db,where,args,input,key){
  const search=digits(input);
  need(/^\+?[\d\s()\-]+$/.test(input)&&search.length>=3&&search.length<=11,400,'Введите от 3 до 11 цифр телефона');
  const ids=[];
  let after='';
  // Imported Russian numbers already have the tenant-scoped lookup used to
  // link profiles. Never index clear numbers or short, guessable fragments.
  if(/^7\d{10}$/.test(search)){
    const matches=await rows(db,`SELECT o.id FROM orders o WHERE ${where.join(' AND ')}
      AND o.data->>'phoneHash'=$${args.length+1}`,[...args,keyedHash('+'+search,key)]);
    for(const row of matches)ids.push(row.id);
    where=[...where,"COALESCE(o.data->>'phoneHash','')=''"];
  }
  // Only decrypt the relevant fields, in bounded batches, before pagination.
  for(;;){
    const batch=await rows(db,`SELECT o.id,o.data->>'guestDetails' AS guest,c.phone_encrypted
      FROM orders o LEFT JOIN customers c ON c.tenant_id=o.tenant_id AND c.id=o.customer_id
      WHERE ${where.join(' AND ')} AND o.id > $${args.length+1} ORDER BY o.id LIMIT 500`,[...args,after]);
    for(const row of batch){
      const guest=row.guest?unseal(row.guest,key):{};
      if(digits(orderPhone(guest,row.phone_encrypted,key)).includes(search))ids.push(row.id);
    }
    if(batch.length<500)return ids;
    after=batch.at(-1).id;
  }
}

export function paymentReview(row) {
  if(row.mode!=='live'||row.payment_status!=='paid'||row.bank_status!=='submitted')return null;
  switch(businessStatus(row)){
    case 'cancelled':return {kind:'manual',title:'Проверить возврат оплаты'};
    case 'transferred':return {kind:'transfer',title:'Сверить оплату при переносе'};
    case 'rejected':return {kind:'automatic',title:'Проверить автоматический возврат'};
    default:return null;
  }
}

export function adminOrderView(row,key){
  const {profile_encrypted,phone_encrypted,bank_status,...order}=row;
  const guest=order.data.guestDetails?unseal(order.data.guestDetails,key):{};
  const profile=profile_encrypted?unseal(profile_encrypted,key):{};
  return {...order,...(bank_status?{paymentReview:paymentReview(row)}:{}),status:businessStatus(order),customer:{name:guest.name||[profile.firstName,profile.lastName].filter(Boolean).join(' '),phone:orderPhone(guest,phone_encrypted,key),address:guest.address||''}};
}
export async function adminOrders(db,tenant,input,key){
  const q=query.parse(input),selected=q.statuses.split(',').filter(Boolean);
  need(selected.every(s=>statuses.includes(s)),400,'Некорректный статус');
  need(!q.from||!q.to||q.from<=q.to,400,'Начало периода должно быть раньше окончания');
  const args=[tenant,q.mode],where=['o.tenant_id=$1','o.mode=$2'];
  const add=(sql,value)=>{args.push(value);where.push(sql.replace('?',`$${args.length}`));};
  if(q.number)add("o.data->>'number' = ?",q.number.replace(/^№\s*/,''));
  if(q.branch)add('o.branch_id = ?',q.branch);
  if(q.fulfillment)add("o.data->>'fulfillment' = ?",q.fulfillment);
  if(q.brandName)add("o.data->>'brandName' = ?",q.brandName);
  if(q.branchName)add("o.data->>'branchName' = ?",q.branchName);
  if(q.methodName)add("o.data->>'methodName' = ?",q.methodName);
  if(q.hour)add("to_char(o.created_at AT TIME ZONE 'Europe/Moscow','HH24') = ?",q.hour);
  if(q.productId)add("EXISTS (SELECT 1 FROM jsonb_array_elements(o.data->'lines') line WHERE line->>'productId' = ?)",q.productId);
  if(q.refunds)where.push("COALESCE((o.data->>'refunded')::numeric,0)>0");
  if(q.payment)add('o.payment_status = ?',q.payment);
  if(selected.length)add("(CASE WHEN o.status='cancelled' AND o.data->>'cancellationReason'='Перенос на другую точку' THEN 'transferred' ELSE o.status END) = ANY(?::text[])",selected);
  const due="to_timestamp((o.data->>'promisedAt')::double precision / 1000)";
  const byDelivery=(q.dateBy??(q.preorders?'delivery':'created'))==='delivery';
  const dateColumn=byDelivery?due:'o.created_at';
  if(q.preorders){
    where.push("o.data->>'preorder'='true'");
    if(!selected.length)where.push("o.status NOT IN ('cancelled','delivered','completed','closed','rejected')");
  }
  if(q.from)add(dateColumn+' >= ?::timestamptz',q.from+'T00:00:00+03:00');
  if(q.to)add(dateColumn+" < (?::timestamptz + interval '24 hours')",q.to+'T00:00:00+03:00');
  if(q.phone)add('o.id = ANY(?::text[])',await matchingPhones(db,where,args,q.phone,key));
  const clause=where.join(' AND '),summary=await one(db,`SELECT count(*) AS count,COALESCE(sum(o.total),0) AS total,COALESCE(sum((o.data->>'refunded')::numeric),0) AS refunds FROM orders o WHERE ${clause}`,args),total=Number(summary.count);
  let productTotal=null;
  if(q.productId)productTotal=Number((await one(db,`SELECT COALESCE(sum((line->>'sum')::numeric),0) AS amount FROM orders o CROSS JOIN LATERAL jsonb_array_elements(o.data->'lines') line WHERE ${clause} AND line->>'productId'=$${args.length+1}`,[...args,q.productId])).amount);
  const pageSize=20,pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(q.page,pages);
  const data=await rows(db,`SELECT o.*,c.profile_encrypted,c.phone_encrypted FROM orders o LEFT JOIN customers c ON c.id=o.customer_id AND c.tenant_id=o.tenant_id WHERE ${clause} ORDER BY ${byDelivery?due+' ASC NULLS LAST,':''}o.created_at DESC,o.id DESC LIMIT 20 OFFSET $${args.length+1}`,[...args,(page-1)*pageSize]);
  return {orders:data.map(o=>adminOrderView(o,key)),total,page,pages,pageSize,totalMinor:Number(summary.total),refundMinor:Number(summary.refunds),averageMinor:total?Math.round(Number(summary.total)/total):0,productTotalMinor:productTotal};
}
