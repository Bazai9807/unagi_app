import {iikoRead} from './providers.js';
import {begin,enabled} from './courier-sbp.js';
import {operations,resolve,summary,lastFix} from './courier-operations.js';
import {z} from 'zod';
import {one,rows,record} from './db.js';
import {phone,seal,keyedHash,passwordHash,checkPassword,hash,id,token,need,unseal} from './security.js';
import {audit} from './audit.js';
import {throttle} from './auth.js';
import {orderDetails} from './order-details.js';

const loginPhone=z.string().trim().max(32).regex(/^[+0-9 ()-]+$/).transform(v=>{
  const digits=v.replace(/\D/g,'');
  return phone(digits.length===10?'7'+digits:digits);
});
const credentials=z.object({phone:loginPhone,password:z.string().min(10).max(128).refine(v=>v.trim().length>=10)});
const loginKey=(p,key)=>keyedHash('courier:'+p,key);
async function setLogin(tx,account,b,key){
  await tx.query(`UPDATE courier_accounts SET login_hash=$2,phone_cipher=$3,password_hash=$4,
    activation_hash=NULL,session_hash=NULL,session_until=NULL,position_encrypted=NULL,route=DEFAULT WHERE id=$1`,
    [account,loginKey(b.phone,key),seal(b.phone,key),await passwordHash(b.password)]);
}
const assigned = `o.tenant_id=c.tenant_id AND o.branch_id=c.branch_id
 AND o.data->>'assignedCourierId'=c.iiko_id AND o.mode='live'
 AND o.data->>'fulfillment'='delivery' AND o.status IN ('accepted','preparing','ready','delivering')`;
const freshOrder=o=>Number.isFinite(o.data.checkedAt)&&Math.abs(Date.now()-o.data.checkedAt)<90000;
const admin='/api/admin/:tenant/couriers';
const scope=(app,req)=>app.scope(req,['owner']);

async function issue(tx,account){
  const code=token().slice(0,16);
  await tx.query(`UPDATE courier_accounts SET active=true,route=DEFAULT,position_encrypted=NULL,activation_hash=$2,
    activation_until=now()+interval '15 minutes',session_hash=NULL,session_until=NULL WHERE id=$1`,[account,hash(code)]);
  return {id:account,code};
}

export function registerCouriers(app,db,config){
  app.get(admin+'/dispatch',async req=>{
    const tenant=await scope(app,req);
    const orders=await rows(db,`SELECT branch_id,data->>'number' AS number,data->>'promisedAt' AS due,data->>'checkedAt' AS checked
      FROM orders WHERE tenant_id=$1 AND mode='live' AND status='ready' AND data->>'fulfillment'='delivery'
      AND data->>'assignedCourierId' IS NULL ORDER BY data->>'promisedAt',created_at LIMIT 100`,[tenant]);
    const pool=await rows(db,`SELECT c.branch_id,c.name,(SELECT count(*)::int FROM orders o WHERE ${assigned}) AS load
      FROM courier_accounts c WHERE c.tenant_id=$1 AND active AND started_at IS NOT NULL AND session_until>now()
      AND last_seen>now()-interval '2 minutes' ORDER BY c.started_at`,[tenant]);
    return orders.map(o=>{
      const fresh=Math.abs(Date.now()-Number(o.checked))<90000;
      const best=fresh&&pool.filter(c=>c.branch_id===o.branch_id&&c.load<3).sort((a,b)=>a.load-b.load)[0];
      if(best)best.load++;
      return {branch:o.branch_id,number:o.number,due:Number(o.due)||null,fresh,suggested:best?.name||null};
    });
  });
  app.get(admin,async req=>{
    const tenant=await scope(app,req);
    const accounts=await rows(db,`SELECT c.phone_cipher,c.position_encrypted,c.id,c.name,c.branch_id,c.iiko_id,c.active,c.started_at,c.last_seen,
      c.session_until>now() AS linked,
      (SELECT count(*)::int FROM orders o WHERE o.tenant_id=c.tenant_id AND o.branch_id=c.branch_id
        AND o.mode='live' AND o.data->>'fulfillment'='delivery' AND o.data->>'assignedCourierId'=c.iiko_id
        AND o.created_at>=now()-interval '7 days' AND o.status IN ('delivered','closed')) AS completed,
      (SELECT count(*)::int FROM orders o WHERE ${assigned}) AS jobs
      FROM courier_accounts c WHERE c.tenant_id=$1 ORDER BY c.name`,[tenant]);
    const bank=await rows(db,`SELECT p.courier_id,p.reference,p.amount,p.state,o.data->>'number' AS number
      FROM courier_sbp p JOIN orders o ON o.id=p.order_id WHERE o.tenant_id=$1
      AND (p.state IN ('review','initializing','pending') OR (p.state='confirmed' AND o.payment_status<>'paid')) ORDER BY p.created_at`,[tenant]);
    return Promise.all(accounts.map(async ({phone_cipher,position_encrypted,...c})=>({...c,phone:phone_cipher?unseal(phone_cipher,config.key):'',
      bank:bank.filter(p=>p.courier_id===c.id),
      position:c.active&&c.linked&&c.started_at&&c.jobs?lastFix(position_encrypted,config.key):null,
      ...await summary(db,c,config.key)})));
  });
  async function directory(tenant,point){
    const branch=await record(db,tenant,'branch',point);
    need(branch?.data.active,400,'Выберите действующую точку');
    const {brandId,organizationId}=branch.data;
    const link=await record(db,tenant,'integration','iiko_'+brandId);
    need(organizationId&&link?.data.secret,409,'Для точки не настроена связь с iiko');
    const read=config.courierReader||iikoRead;
    const response=await read('/api/1/employees/couriers',{organizationIds:[organizationId]},unseal(link.data.secret,config.key));
    const group=response.employees?.find(x=>x.organizationId===organizationId);
    need(Array.isArray(group?.items),502,'iiko не вернула список курьеров точки');
    const people=group.items.filter(x=>x.isDeleted===false&&z.string().uuid().safeParse(x.id).success)
      .map(x=>({id:x.id.toLowerCase(),name:([x.lastName,x.firstName,x.middleName].filter(Boolean).join(' ').trim()||x.displayName||'').trim().slice(0,100)}))
      .filter(x=>x.name).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
    return {people,revision:branch.revision};
  }
  app.get(admin+'/directory',async req=>{
    const tenant=await scope(app,req);
    const {people}=await directory(tenant,z.string().min(1).parse(req.query.branch));
    const linked=new Set((await rows(db,'SELECT iiko_id FROM courier_accounts WHERE tenant_id=$1',[tenant])).map(x=>x.iiko_id));
    return people.filter(x=>!linked.has(x.id));
  });
  app.post(admin,async req=>{
    const tenant=await scope(app,req);
    const b=z.object({name:z.string().max(100).optional(),branch:z.string().min(1),
      iiko:z.string().trim().uuid().toLowerCase(),...credentials.partial().shape}).strict().refine(v=>!!v.phone===!!v.password).parse(req.body);
    const {people,revision}=await directory(tenant,b.branch);
    const person=people.find(x=>x.id===b.iiko);
    need(person,409,'Курьер отсутствует в списке iiko этой точки');
    return db.transaction(async tx=>{
      const branch=await record(tx,tenant,'branch',b.branch);
      need(branch?.revision===revision,409,'Данные точки изменились. Откройте форму заново.');
      need(branch?.data.active,400,'Выберите действующую точку');
      const account=id();
      need(await one(tx,`INSERT INTO courier_accounts(id,tenant_id,branch_id,name,iiko_id)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id`,
        [account,tenant,b.branch,person.name,b.iiko]),409,'Этот курьер уже зарегистрирован');
      await audit(tx,tenant,req.user.id,'courier.create',account,{branch:b.branch});
      if(b.phone){await setLogin(tx,account,b,config.key);return {id:account};}
      return issue(tx,account);
    });
  });
  app.post(admin+'/:id',async req=>{
    const tenant=await scope(app,req);
    const {action}=z.object({action:z.enum(['disable','issue','close','resolve','login'])}).parse(req.body);
    return db.transaction(async tx=>{
      const c=await one(tx,'SELECT * FROM courier_accounts WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[tenant,req.params.id]);
      need(c,404,'Курьер не найден');
      await audit(tx,tenant,req.user.id,'courier.'+action,c.id);
      if(action==='login'){await setLogin(tx,c.id,credentials.parse(req.body),config.key);return {ok:true};}
      if(action==='resolve'){await resolve(tx,c,req.body,req.user.id);return {ok:true};}
      if(action==='issue')return issue(tx,c.id);
      if(action==='close')await closeShift(tx,c);
      else await tx.query('UPDATE courier_accounts SET active=false,route=DEFAULT,position_encrypted=NULL,session_hash=NULL,activation_hash=NULL,session_until=NULL WHERE id=$1',[c.id]);
      return {ok:true};
    });
  });
  app.post('/api/courier/login',async req=>{
    await throttle(db,'courier-ip:'+hash(req.ip),30);
    const b=credentials.parse(req.body);
    const key=loginKey(b.phone,config.key);
    await throttle(db,'courier-login:'+key,12);
    const account=await one(db,'SELECT id,password_hash FROM courier_accounts WHERE login_hash=$1 AND active',[key]);
    const valid=await checkPassword(b.password,account?.password_hash);
    need(valid&&account,401,'Неверный телефон или пароль');
    const bearer=token();
    const saved=await one(db,`UPDATE courier_accounts SET session_hash=$2,session_until=now()+interval '30 days',
      activation_hash=NULL,position_encrypted=NULL,route=DEFAULT
      WHERE id=$1 AND active AND password_hash=$3 AND login_hash=$4 AND EXISTS(
      SELECT 1 FROM records r WHERE r.tenant_id=courier_accounts.tenant_id AND r.kind='branch'
      AND r.id=courier_accounts.branch_id AND r.data->>'active'='true') RETURNING id`,
      [account.id,hash(bearer),account.password_hash,key]);
    need(saved,401,'Неверный телефон или пароль');
    return {token:bearer};
  });
  app.post('/api/courier/activate',async req=>{
    await throttle(db,'courier:'+hash(req.ip),20);
    const code=z.string().trim().regex(/^[a-f0-9]{16}$/i).parse(req.body?.code);
    const bearer=token();
    const c=await one(db,`UPDATE courier_accounts SET activation_hash=NULL,activation_until=NULL,
      session_hash=$2,session_until=now()+interval '30 days'
      WHERE activation_hash=$1 AND activation_until>now() AND active AND EXISTS (
      SELECT 1 FROM records r WHERE r.tenant_id=courier_accounts.tenant_id AND r.kind='branch'
      AND r.id=courier_accounts.branch_id AND r.data->>'active'='true') RETURNING id`,[hash(code.toLowerCase()),hash(bearer)]);
    need(c,401,'Неверный или просроченный код');
    return {token:bearer};
  });
  app.post('/api/courier/shift',async req=>{
    const {action}=z.object({action:z.enum(['read','start','close','logout','route','cash','deposit','incident','sbp'])}).parse(req.body);
    const bearer=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    need(bearer,401,'Войдите снова');
    if(action==='sbp')await begin(db,config,bearer,req.body);
    return db.transaction(async tx=>{
      const c=await one(tx,`SELECT * FROM courier_accounts WHERE session_hash=$1 AND active AND session_until>now() FOR UPDATE`,[hash(bearer)]);
      need(c,401,'Войдите снова');
      if(action==='logout'){
        await tx.query('UPDATE courier_accounts SET route=DEFAULT,position_encrypted=NULL,session_hash=NULL,session_until=NULL WHERE id=$1',[c.id]);
        return {ok:true};
      }
      const branch=await record(tx,c.tenant_id,'branch',c.branch_id);
      need(branch?.data.active,403,'Точка отключена');
      if(action==='start'&&!c.started_at){
        c.started_at=(await one(tx,'UPDATE courier_accounts SET started_at=now() WHERE id=$1 RETURNING started_at',[c.id])).started_at;
        await audit(tx,c.tenant_id,c.id,'courier.start',c.id);
      }
      if(action==='close'&&c.started_at){
        await closeShift(tx,c);c.started_at=null;
        await audit(tx,c.tenant_id,c.id,'courier.close',c.id);
      }
      await tx.query("UPDATE courier_accounts SET last_seen=now() WHERE id=$1 AND (last_seen IS NULL OR last_seen<now()-interval '1 minute')",[c.id]);
      const jobs=c.started_at?await rows(tx,`SELECT o.* FROM orders o JOIN courier_accounts c ON ${assigned}
        WHERE c.id=$1 ORDER BY o.data->>'promisedAt',o.created_at`,[c.id]):[];
      if(action==='route'){
        const route=z.array(z.string().min(1).max(128)).min(1).max(50).parse(req.body.route);
        need(route.length===jobs.length&&new Set(route).size===route.length&&jobs.every(o=>route.includes(o.id)&&o.status==='delivering'&&freshOrder(o)),409,'Проверьте назначения и статусы в iiko');
        await tx.query('UPDATE courier_accounts SET route=$2::jsonb WHERE id=$1',[c.id,JSON.stringify(route)]);
        c.route=route;
        await audit(tx,c.tenant_id,c.id,'courier.route',c.id,{stops:route.length});
      }
      const extra=await operations(tx,c,req.body,jobs,config.key);
      const payments=await rows(tx,'SELECT * FROM courier_sbp WHERE order_id=ANY($1::text[])',[jobs.map(o=>o.id)]);
      const rank=o=>c.route.includes(o.id)?c.route.indexOf(o.id):Infinity;
      jobs.sort((a,b)=>rank(a)-rank(b));
      return {...extra,name:c.name,branch:branch.data.name,start:c.started_at,jobs:jobs.map(o=>{
        const d=o.data, fresh=freshOrder(o);
        const guest=fresh?orderDetails(d,config.key):{};
        const staff=fresh&&d.staffDetails?unseal(d.staffDetails,config.key):{};
        const pay=payments.find(p=>p.order_id===o.id);
        const payable=fresh&&d.cashOnly===true&&o.status==='delivering'&&o.payment_status==='unpaid'&&o.total>0&&!extra.paid.includes(o.id);
        const link=enabled(config,c)&&payable&&pay?.state==='pending'&&pay.courier_id===c.id&&pay.amount===o.total?unseal(pay.payload,config.key).url:null;
        return {cashAllowed:payable&&(!pay||pay.state==='cancelled'),sbpAllowed:!!enabled(config,c)&&payable&&!pay,sbp:pay?.state,link,id:o.id,number:String(d.number??o.id.slice(0,8)),status:o.status,due:d.promisedAt??null,
          checked:d.checkedAt??null,fresh,totalMinor:o.total,paid:o.payment_status==='paid',
          address:guest.address||'',phone:guest.phone||'',comment:staff.deliveryComment||''};
      })};
    });
  });
}

async function closeShift(tx,c){
  need(!await one(tx,`SELECT 1 FROM orders o JOIN courier_accounts c ON ${assigned} WHERE c.id=$1 LIMIT 1`,[c.id]),409,'Остались назначения в iiko Front');
  await tx.query('UPDATE courier_accounts SET started_at=NULL,route=DEFAULT,position_encrypted=NULL WHERE id=$1',[c.id]);
}
