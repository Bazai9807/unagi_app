import {one,record} from './db.js';
import {need,seal,unseal,hash} from './security.js';
import {event} from './audit.js';
import {tbank} from './providers.js';
import {enqueueSubmission} from './order-submission.js';

async function terminal(db,config){
  const secret=(await record(db,'unagi','integration','tbank_unagi-1'))?.data.secret;
  const c=secret&&unseal(secret,config.key);
  if(c?.password&&c.terminalKey&&!/DEMO$/i.test(c.terminalKey))return c;
}
export async function bankModes(db,config){
  if(!config.livePayments||!await terminal(db,config))return [];
  return config.sbp?['card','sbp']:['card'];
}

const waiting=(paymentUrl,totalMinor)=>({status:'awaiting_payment',paymentUrl,totalMinor});

// The customer lock covers only the reservation. No provider request runs
// inside a DB transaction. A URL may only be exposed once it is durable.
export async function reserveBank(tx,config,{customer,key,digest,total,data,body,sbp}){
  const c=await terminal(tx,config);
  need(c,409,'Онлайн-оплата временно недоступна');
  const id=body.order.id;
  await tx.query(`INSERT INTO bank_checkout(id,customer_id,idem,digest,amount,terminal_hash,status)
    VALUES($1,$2,$3,$4,$5,$6,'initializing')`,[id,customer,key,digest,total,hash(c.terminalKey)]);
  return {initialize:true,id,c,total,body,data,sbp};
}

export async function startBank(db,config,{id,c,total,body,data,sbp}){
  let init,url;
  try{
    init=await tbank('Init',{Amount:total,OrderId:id,PayType:'O',Description:'Заказ UNAGI',
      RedirectDueDate:new Date(Date.now()+1800000).toISOString().slice(0,19)+'+00:00'},c);
    need(init.PaymentId&&init.OrderId===id&&Number(init.Amount)===total&&init.Status==='NEW'&&
      (!init.TerminalKey||init.TerminalKey===c.terminalKey),502,'Ошибка платежа');
    url=sbp?(await tbank('GetQr',{PaymentId:init.PaymentId,DataType:'PAYLOAD'},c)).Data:init.PaymentURL;
    const link=new URL(url);
    need(link.protocol==='https:'&&(sbp?link.hostname==='qr.nspk.ru':
      ['pay.tbank-online.com','securepay.tinkoff.ru','pay.tbank.ru'].includes(link.hostname)),502,'Ошибка ссылки');
  }catch{
    await db.query("UPDATE bank_checkout SET status='cancelled',updated_at=now() WHERE id=$1 AND status='initializing'",[id]);
    need(false,409,'Не удалось открыть оплату. Выберите другой способ или попробуйте позже.');
  }
  const saved=await one(db,`UPDATE bank_checkout SET provider_id=$2,payload=$3,status='pending',updated_at=now()
    WHERE id=$1 AND status='initializing' RETURNING id`,[id,String(init.PaymentId),
    seal({body,data,url,terminal:c.terminalKey},config.key)]);
  return saved?waiting(url,total):{status:'cancelled'};
}

const ended=['CANCELED','REJECTED','DEADLINE_EXPIRED','REVERSED','REFUNDED'];
async function state(b,c){
  need(c&&(!b.terminal_hash||hash(c.terminalKey)===b.terminal_hash),503,'Проверка оплаты временно недоступна');
  const s=await tbank('GetState',{PaymentId:b.provider_id},c);
  need(String(s.PaymentId)===b.provider_id&&s.OrderId===b.id&&s.TerminalKey===c.terminalKey&&
    Number(s.Amount)===b.amount,502,'Проверьте платёж с рестораном');
  return s.Status;
}

function previous(b){
  if(b.status==='cancelled')return {status:'cancelled'};
  if(b.status==='initializing')return waiting(null,b.amount);
  return {status:'sending'};
}

export async function checkBank(db,config,key,dispatch,cancel=false,digest){
  const b=await one(db,'SELECT * FROM bank_checkout WHERE idem=$1',[key]);
  if(!b)return null;
  need(!digest||digest===b.digest,409,'Состав заказа изменён');
  if(b.status!=='pending')return previous(b);
  const {body,data,url,terminal:expected}=unseal(b.payload,config.key);
  const c=await terminal(db,config);
  need(c?.terminalKey===expected,503,'Проверка оплаты временно недоступна');
  let status=await state(b,c);
  if(cancel&&status==='NEW'){
    // This is a cancellation of an unpaid checkout. Always read back its final state.
    await tbank('Cancel',{PaymentId:b.provider_id,ExternalRequestId:'stop-'+b.id},c);
    status=await state(b,c);
  }
  const action=await db.transaction(async tx=>{
    await tx.query("SELECT id FROM customers WHERE tenant_id='unagi' AND id=$1 FOR UPDATE",[b.customer_id]);
    const current=await one(tx,'SELECT * FROM bank_checkout WHERE id=$1 FOR UPDATE',[b.id]);
    if(current.status!=='pending')return previous(current);
    need(current.provider_id===b.provider_id&&current.amount===b.amount&&current.digest===b.digest,
      409,'Данные платежа изменились');
    if(ended.includes(status)){
      await tx.query("UPDATE bank_checkout SET status='cancelled',payload=NULL,updated_at=now() WHERE id=$1",[b.id]);
      return {status:'cancelled'};
    }
    if(status!=='CONFIRMED'){
      await tx.query('UPDATE bank_checkout SET updated_at=now() WHERE id=$1',[b.id]);
      return waiting(status==='NEW'?url:null,b.amount);
    }
    const row=await one(tx,`INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,request_hash,status,payment_status,mode,data,total)
      VALUES($1,'unagi','unagi-1','point-1',$2,$3,$4,'sending','paid','live',$5::jsonb,$6) RETURNING *`,
      [b.id,b.customer_id,key,b.digest,JSON.stringify(data),b.amount]);
    await enqueueSubmission(tx,config,row,body);
    await tx.query("UPDATE bank_checkout SET status='submitted',payload=NULL,terminal_hash=$2,updated_at=now() WHERE id=$1",[b.id,hash(c.terminalKey)]);
    return {row};
  });
  return action?.row?dispatch(db,config,action.row):action;
}

const refundEligible=`b.status='submitted' AND o.status IN ('rejected','cancelled') AND o.payment_status='paid'
  AND o.mode='live' AND b.customer_id=o.customer_id AND b.idem=o.idempotency_key AND b.amount=o.total`;

async function reconcileRefund(db,config,key){
  const b=await one(db,`SELECT b.*,o.status AS order_status FROM bank_checkout b JOIN orders o ON b.id=o.id
    WHERE b.idem=$1 AND ${refundEligible}`,[key]);
  if(!b)return;
  const c=await terminal(db,config);
  let status=await state(b,c);
  if(status==='CONFIRMED'){
    // Restaurant cancellations (including transfers) require operator review.
    // A definitive iiko creation failure can use the existing automatic refund.
    if(b.order_status!=='rejected')return;
    // A worker crash or lost response must not start a second refund.
    const claimed=await one(db,`UPDATE bank_checkout b SET refund_requested_at=now(),updated_at=now()
      FROM orders o WHERE o.id=b.id AND b.id=$1 AND o.status='rejected' AND ${refundEligible}
      AND (b.refund_requested_at IS NULL OR b.refund_requested_at<now()-interval '10 minutes')
      RETURNING b.id`,[b.id]);
    if(!claimed)return;
    await tbank('Cancel',{PaymentId:b.provider_id,Amount:b.amount,ExternalRequestId:b.id},c);
    status=await state(b,c);
  }
  if(!['REFUNDED','REVERSED'].includes(status))return;
  await db.transaction(async tx=>{
    const row=await one(tx,`SELECT b.id FROM bank_checkout b JOIN orders o ON b.id=o.id
      WHERE b.id=$1 AND ${refundEligible} FOR UPDATE`,[b.id]);
    if(!row)return;
    await tx.query("UPDATE bank_checkout SET status='refunded',updated_at=now() WHERE id=$1",[b.id]);
    await tx.query(`UPDATE orders SET payment_status='refunded',data=data||$2::jsonb,
      revision=revision+1,updated_at=now() WHERE id=$1`,[b.id,JSON.stringify({refunded:b.amount})]);
    await event(tx,'unagi',b.id,'payment.refunded');
  });
}

export async function pollBank(db,config,dispatch){
  // A crash before publishing a URL leaves an unusable reservation. Never
  // expire a pending, potentially paid checkout on the local clock.
  await db.query(`UPDATE bank_checkout SET status='cancelled',updated_at=now()
    WHERE status='initializing' AND provider_id IS NULL AND created_at<now()-interval '2 minutes'`);
  const {rows}=await db.query(`SELECT b.idem,b.status FROM bank_checkout b LEFT JOIN orders o ON b.id=o.id
    WHERE b.status='pending' OR (${refundEligible}
      AND (o.status='rejected' OR b.updated_at<now()-interval '10 minutes'))
    ORDER BY b.updated_at LIMIT 8`);
  for(const b of rows){
    try{
      if(b.status==='pending')await checkBank(db,config,b.idem,dispatch);
      else {
        await reconcileRefund(db,config,b.idem);
        await db.query('UPDATE bank_checkout SET updated_at=now() WHERE idem=$1',[b.idem]);
      }
    }catch{
      await db.query('UPDATE bank_checkout SET updated_at=now() WHERE idem=$1',[b.idem]);
      console.warn('Bank reconciliation unavailable');
    }
  }
}
