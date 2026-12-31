import {one,record} from './db.js';
import {need,seal,unseal} from './security.js';
import {event} from './audit.js';
import {tbank} from './providers.js';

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
export async function startBank(tx,config,{customer,key,digest,total,data,body,sbp}){
  const c=await terminal(tx,config);
  const id=body.order.id;
  let init,url;
  try{
    init=await tbank('Init',{Amount:total,OrderId:id,PayType:'O',Description:'Заказ UNAGI',
      RedirectDueDate:new Date(Date.now()+1800000).toISOString().slice(0,19)+'+00:00'},c);
    need(init.PaymentId&&init.OrderId===id&&Number(init.Amount)===total&&init.Status==='NEW',502,'Ошибка платежа');
    url=sbp?(await tbank('GetQr',{PaymentId:init.PaymentId,DataType:'PAYLOAD'},c)).Data:init.PaymentURL;
    const link=new URL(url);
    need(link.protocol==='https:'&&(sbp?link.hostname==='qr.nspk.ru':
      ['pay.tbank-online.com','securepay.tinkoff.ru','pay.tbank.ru'].includes(link.hostname)),502,'Ошибка ссылки');
  }catch{
    need(false,409,'Не удалось открыть оплату. Выберите другой способ или попробуйте позже.');
  }
  await tx.query(`INSERT INTO bank_checkout(id,customer_id,idem,digest,amount,provider_id,payload,status)
    VALUES($1,$2,$3,$4,$5,$6,$7,'pending')`,[id,customer,key,digest,total,String(init.PaymentId),
    seal({body,data,url,terminal:c.terminalKey},config.key)]);
  return waiting(url,total);
}

const ended=['CANCELED','REJECTED','DEADLINE_EXPIRED','REVERSED','REFUNDED'];
async function state(b,c){
  const s=await tbank('GetState',{PaymentId:b.provider_id},c);
  need(String(s.PaymentId)===b.provider_id&&s.OrderId===b.id&&s.TerminalKey===c.terminalKey&&
    Number(s.Amount)===b.amount,502,'Проверьте платёж с рестораном');
  return s.Status;
}

// Serialize bank reads and the handoff to iiko across the app and background worker.
// Only the transaction that creates the paid order can initiate delivery.
export async function checkBank(db,config,key,dispatch,cancel=false,digest){
  const action=await db.transaction(async tx=>{
    const b=await one(tx,'SELECT * FROM bank_checkout WHERE idem=$1 FOR UPDATE',[key]);
    if(!b)return null;
    need(!digest||digest===b.digest,409,'Состав заказа изменён');
    if(b.status==='cancelled')return {status:'cancelled'};
    if(b.status!=='pending')return {status:'sending'};
    const {body,data,url,terminal:expected}=unseal(b.payload,config.key);
    const c=await terminal(tx,config);
    need(c?.terminalKey===expected,503,'Проверка оплаты временно недоступна');
    let status=await state(b,c);
    if(cancel&&status==='NEW'){
      await tbank('Cancel',{PaymentId:b.provider_id},c);
      status=await state(b,c);
    }
    if(ended.includes(status)){
      await tx.query("UPDATE bank_checkout SET status='cancelled',payload=NULL,updated_at=now() WHERE id=$1",[b.id]);
      return {status:'cancelled'};
    }
    if(status!=='CONFIRMED'){
      await tx.query('UPDATE bank_checkout SET updated_at=now() WHERE id=$1',[b.id]);
      return waiting(status==='NEW'?url:null,b.amount);
    }
    const integration=await record(tx,'unagi','integration','iiko_unagi-1');
    const credentials=unseal(integration.data.secret,config.key);
    const row=await one(tx,`INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,request_hash,status,payment_status,mode,data,total)
      VALUES($1,'unagi','unagi-1','point-1',$2,$3,$4,'sending','paid','live',$5::jsonb,$6) RETURNING *`,
      [b.id,b.customer_id,key,b.digest,JSON.stringify(data),b.amount]);
    await tx.query("UPDATE bank_checkout SET status='submitted',payload=NULL,updated_at=now() WHERE id=$1",[b.id]);
    await event(tx,'unagi',row.id,'iiko.sending');
    return {row,body,credentials};
  });
  return action?.row?dispatch(db,config,action.row,action.body,action.credentials):action;
}

async function refundRejected(db,config,key){
  await db.transaction(async tx=>{
    const b=await one(tx,`SELECT b.* FROM bank_checkout b JOIN orders o ON b.id=o.id
      WHERE b.idem=$1 AND b.status='submitted' AND o.status='rejected' AND o.payment_status='paid' FOR UPDATE`,[key]);
    if(!b)return;
    const c=await terminal(tx,config);
    let status=await state(b,c);
    if(status==='CONFIRMED'){
      await tbank('Cancel',{PaymentId:b.provider_id,Amount:b.amount},c);
      status=await state(b,c);
    }
    if(!['REFUNDED','REVERSED'].includes(status))return;
    await tx.query("UPDATE bank_checkout SET status='refunded',updated_at=now() WHERE id=$1",[b.id]);
    await tx.query("UPDATE orders SET payment_status='refunded',updated_at=now() WHERE id=$1",[b.id]);
    await event(tx,'unagi',b.id,'payment.refunded');
  });
}

export async function pollBank(db,config,dispatch){
  const {rows}=await db.query(`SELECT b.idem,b.status FROM bank_checkout b LEFT JOIN orders o ON b.id=o.id
    WHERE b.status='pending' OR (b.status='submitted' AND o.status='rejected' AND o.payment_status='paid')
    ORDER BY b.updated_at LIMIT 8`);
  for(const b of rows){
    try{
      if(b.status==='pending')await checkBank(db,config,b.idem,dispatch);
      else await refundRejected(db,config,b.idem);
    }catch{
      await db.query('UPDATE bank_checkout SET updated_at=now() WHERE idem=$1',[b.idem]);
      console.warn('Bank reconciliation unavailable');
    }
  }
}
