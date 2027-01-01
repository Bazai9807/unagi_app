import {z} from 'zod';
import {one,rows} from './db.js';
import {seal,unseal,need} from './security.js';
import {audit} from './audit.js';

const location=z.object({lat:z.number().min(-90).max(90),lon:z.number().min(-180).max(180),at:z.number().int()});
export function lastFix(cipher,key,order){
  if(!cipher)return null;
  const p=unseal(cipher,key);
  if(Math.abs(Date.now()-p.at)>90000||(order&&(p.orders.length!==1||!p.orders.includes(order))))return null;
  return {lat:p.lat,lon:p.lon,at:p.at};
}
export function etaMinutes(p,destination){
  if(!p||!destination)return;
  const {latitude:lat,longitude:lon}=destination;
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;
  const km=111.2*Math.hypot(lat-p.lat,(lon-p.lon)*Math.cos(lat*Math.PI/180));
  if(km>50)return;
  // Approximation only, without traffic or road routing.
  return Math.max(3,Math.ceil(km*1.3*60/22)+2);
}
export async function summary(tx,c,key){
  const balance=await one(tx,`SELECT COALESCE(sum(CASE WHEN kind='cash' THEN amount WHEN kind='deposit' AND decision='confirm' THEN -amount ELSE 0 END),0) AS cash FROM courier_operations WHERE courier_id=$1`,[c.id]);
  const pending=await rows(tx,`SELECT p.id,p.kind,p.amount,p.note_encrypted,p.order_id,o.data->>'number' AS number
    FROM courier_operations p LEFT JOIN orders o ON p.order_id=o.id
    WHERE p.courier_id=$1 AND p.decision IS NULL AND p.kind<>'cash' ORDER BY p.created_at`,[c.id]);
  return {balance:Number(balance.cash),pending:pending.map(({note_encrypted,...p})=>({...p,note:note_encrypted?unseal(note_encrypted,key).note:''}))};
}
export async function resolve(tx,c,body,actor){
  const {operation,decision}=z.object({operation:z.string().uuid(),decision:z.enum(['confirm','reject','continue','transfer','return'])}).parse(body);
  const p=await one(tx,'SELECT * FROM courier_operations WHERE courier_id=$1 AND id=$2 AND decision IS NULL FOR UPDATE',[c.id,operation]);
  need(p&&p.kind!=='cash'&&((p.kind==='deposit')===['confirm','reject'].includes(decision)),409,'Заявка уже обработана или недоступна');
  if(['transfer','return'].includes(decision)){
    const o=await one(tx,'SELECT status,data FROM orders WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[c.tenant_id,p.order_id]);
    need(o&&(decision==='return'?o.status==='cancelled':o.data.assignedCourierId&&o.data.assignedCourierId!==c.iiko_id),409,'Сначала подтвердите изменение в iiko Front');
  }
  await tx.query('UPDATE courier_operations SET decision=$2,decided_at=now() WHERE id=$1',[operation,decision]);
  await audit(tx,c.tenant_id,actor,'courier.'+decision,operation);
}
export async function operations(tx,c,body,jobs,key){
  const {action}=body;
  const fresh=o=>Math.abs(Date.now()-o.data.checkedAt)<90000;
  const moving=jobs.filter(o=>fresh(o)&&o.status==='delivering');
  if(body.position!==undefined||!moving.length){
    const fix=body.position&&moving.length?location.parse(body.position):null;
    const value=fix&&Math.abs(Date.now()-fix.at)<60000?seal({...fix,orders:moving.map(o=>o.id)},key):null;
    await tx.query('UPDATE courier_accounts SET position_encrypted=$2 WHERE id=$1',[c.id,value]);
    c.position_encrypted=value;
  }
  if(['incident','cash','deposit'].includes(action)){
    const id=z.string().uuid().parse(body.operation);
    const previous=await one(tx,'SELECT * FROM courier_operations WHERE id=$1',[id]);
    if(previous){
      need(previous.courier_id===c.id&&previous.kind===action&&previous.order_id===(body.order??null)&&previous.amount===(body.amount??0),409,'Другая операция');
    }else{
      const o=jobs.find(v=>v.id===body.order);
      let amount=0,note=null;
      if(action==='deposit'){
        amount=z.number().int().positive().max(2147483647).parse(body.amount);
        need(amount<=(await summary(tx,c,key)).balance,409,'Недостаточно наличных');
      }else{
        need(o&&fresh(o),409,'Проверьте назначение');
        if(action==='incident')note=seal({note:z.string().trim().min(1).max(300).parse(body.note)},key);
        else{
          const locked=await one(tx,'SELECT * FROM orders WHERE id=$1 FOR UPDATE',[o.id]);
          need(locked&&locked.revision===o.revision&&locked.status==='delivering'&&locked.data.cashOnly===true&&locked.payment_status==='unpaid'&&locked.total>0&&locked.total===body.amount,409,'Проверьте расчёт в iiko');
          need(!await one(tx,"SELECT 1 FROM courier_sbp WHERE order_id=$1 AND state<>'cancelled'",[o.id]),409,'Сначала проверьте СБП');
          amount=locked.total;
        }
      }
      need(await one(tx,`INSERT INTO courier_operations(id,courier_id,order_id,kind,amount,note_encrypted)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,[id,c.id,action==='deposit'?null:o.id,action,amount,note]),409,'Операция уже зарегистрирована');
      await audit(tx,c.tenant_id,c.id,'courier.'+action,id);
    }
  }
  const history=await rows(tx,`SELECT kind,amount,decision,created_at FROM courier_operations WHERE courier_id=$1 ORDER BY created_at DESC LIMIT 20`,[c.id]);
  const paid=await rows(tx,"SELECT order_id FROM courier_operations WHERE kind='cash' AND order_id=ANY($1::text[])",[jobs.map(o=>o.id)]);
  return {...await summary(tx,c,key),history,paid:paid.map(x=>x.order_id),position:lastFix(c.position_encrypted,key)};
}
