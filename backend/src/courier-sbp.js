import {one,rows,record} from './db.js';
import {need,seal,unseal,hash,id} from './security.js';
import {tbank} from './providers.js';
import {audit} from './audit.js';

// Existing delivery only. Never submit the order again through online checkout.
export const enabled=(config,c)=>config.courierSbp&&config.sbp&&config.livePayments&&c.tenant_id==='unagi'&&c.branch_id==='point-1';
async function terminal(db,config){
  const packed=(await record(db,'unagi','integration','tbank_unagi-1'))?.data.secret;
  const credentials=packed&&unseal(packed,config.key);
  need(credentials?.terminalKey&&credentials.password&&!/DEMO$/i.test(credentials.terminalKey),409,'Терминал недоступен');
  return credentials;
}
export async function begin(db,config,bearer,body,send=tbank){
  const reserved=await db.transaction(async tx=>{
    const c=await one(tx,'SELECT * FROM courier_accounts WHERE active AND started_at IS NOT NULL AND session_hash=$1 AND session_until>now() FOR UPDATE',[hash(bearer)]);
    need(c&&enabled(config,c),403,'СБП недоступна');
    need((await record(tx,c.tenant_id,'branch',c.branch_id))?.data.active,403,'Точка отключена');
    const order=await one(tx,`SELECT * FROM orders WHERE tenant_id=$1 AND branch_id=$2 AND brand_id='unagi-1' AND id=$3 FOR UPDATE`,[c.tenant_id,c.branch_id,body.order]);
    need(order&&order.mode==='live'&&order.status==='delivering'&&order.data.fulfillment==='delivery'&&
      order.data.assignedCourierId===c.iiko_id&&order.payment_status==='unpaid'&&order.total>0&&order.total===body.amount&&
      order.data.cashOnly===true&&Math.abs(Date.now()-order.data.checkedAt)<90000,409,'Проверьте доставку');
    need(!await one(tx,"SELECT id FROM courier_operations WHERE order_id=$1 AND kind='cash'",[order.id]),409,'Наличные уже учтены');
    if(await one(tx,'SELECT order_id FROM courier_sbp WHERE order_id=$1',[order.id]))return null;
    const credentials=await terminal(tx,config);
    const ref=id();
    await tx.query(`INSERT INTO courier_sbp(order_id,reference,courier_id,amount,terminal_hash,state) VALUES($1,$2,$3,$4,$5,'initializing')`,[order.id,ref,c.id,order.total,hash(credentials.terminalKey)]);
    await audit(tx,c.tenant_id,c.id,'courier.sbp',order.id);
    return {ref,credentials};
  });
  if(!reserved)return;
  const {ref,credentials}=reserved;
  try{
    const init=await send('Init',{Amount:body.amount,OrderId:ref,PayType:'O',Description:'Оплата доставки UNAGI'},credentials);
    if(!init.PaymentId||init.OrderId!==ref||Number(init.Amount)!==body.amount||init.Status!=='NEW'||init.TerminalKey!==credentials.terminalKey)throw Error();
    await db.query("UPDATE courier_sbp SET provider_id=$2,updated_at=now() WHERE reference=$1",[ref,String(init.PaymentId)]);
    const qr=await send('GetQr',{PaymentId:init.PaymentId,DataType:'PAYLOAD'},credentials);
    const url=new URL(qr.Data);
    if(url.origin!=='https://qr.nspk.ru'||url.username||url.password||String(qr.PaymentId)!==String(init.PaymentId))throw Error();
    await db.query("UPDATE courier_sbp SET state='pending',payload=$2,updated_at=now() WHERE reference=$1 AND state='initializing'",[ref,seal({url:url.href},config.key)]);
  }catch{
    await db.query("UPDATE courier_sbp SET state='review',updated_at=now() WHERE reference=$1 AND state='initializing'",[ref]);
  }
}
export async function reconcile(db,config,send=tbank){
  if(!config.courierSbp||!config.livePayments||!config.sbp)return;
  const pending=await rows(db,`SELECT * FROM courier_sbp WHERE provider_id IS NOT NULL AND
    (state IN ('pending','review') OR (state='initializing' AND created_at<now()-interval '2 minutes')) ORDER BY updated_at LIMIT 20`);
  if(!pending.length)return;
  const credentials=await terminal(db,config);
  for(const p of pending){
    if(hash(credentials.terminalKey)!==p.terminal_hash)continue;
    try{
      const result=await send('GetState',{PaymentId:p.provider_id},credentials);
      if(result.TerminalKey!==credentials.terminalKey||String(result.PaymentId)!==p.provider_id||
         result.OrderId!==p.reference||Number(result.Amount)!==p.amount)throw Error();
      const state=result.Status==='CONFIRMED'?'confirmed':['CANCELED','REJECTED','DEADLINE_EXPIRED'].includes(result.Status)?'cancelled':p.state;
      await db.query("UPDATE courier_sbp SET state=$2,updated_at=now() WHERE reference=$1 AND state=$3",[p.reference,state,p.state]);
    }catch{await db.query('UPDATE courier_sbp SET updated_at=now() WHERE reference=$1',[p.reference]);}
  }
}
