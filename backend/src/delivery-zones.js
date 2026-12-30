import {readFile} from 'node:fs/promises';
import {root} from './config.js';
import {list,one,record,rows,insert,update} from './db.js';
import {need,unseal} from './security.js';
import {iikoRead} from './providers.js';
import {quoteDeliveryDiscount} from './delivery-discounts.js';

const interval=15*60*1000;
let directory;
async function addresses(){
  if(!directory){
    const data=JSON.parse(await readFile(root+'/.data/addresses.json','utf8'));
    const points=new Map(),streets=new Map(),labels=new Map();
    for(const [id,city,street,house,lat,lon] of data){
      points.set(id,[lon,lat]);labels.set(id,[city,street,house]);
      const name=city+', '+street;
      if(!streets.has(name))streets.set(name,[]);
      streets.get(name).push([house,id]);
    }
    directory={points,labels,streets:[...streets]};
  }
  return directory;
}

export function contains(ring,[x,y]){
  let odd=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[j],[c,d]=ring[i];
    if(Math.abs((x-a)*(d-b)-(y-b)*(c-a))<1e-12&&x>=Math.min(a,c)&&x<=Math.max(a,c)&&y>=Math.min(b,d)&&y<=Math.max(b,d))return true;
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)odd=!odd;
  }
  return odd;
}

function amount(value){
  need(Number.isFinite(value)&&value>=0,502,'iiko не вернула сумму для зоны');
  return Math.round(value*100);
}
export function normalizeZones(org,terminal,menu){
  need(org?.deliveryZones?.length&&Array.isArray(org.restrictions)&&!org.useExternalAssignationService,502,'В iiko нет доступных зон для расчёта');
  const services=new Map();
  for(const item of menu.itemsGroups.flatMap(g=>g.items||[])){
    const prices=services.get(item.productId)||new Set();
    for(const size of item.sizePrices||[])prices.add(size.price);
    services.set(item.productId,prices);
  }
  const rules=org.restrictions.filter(r=>r.terminalGroupId===terminal&&r.organizationId===org.organizationId);
  const names=new Set(org.deliveryZones.map(z=>z.name));
  need(names.size===org.deliveryZones.length&&rules.length&&rules.every(r=>names.has(r.zone)),502,'Проверьте зоны и терминал в iiko');
  return org.deliveryZones.map(zone=>{
    const ring=zone.coordinates.map(p=>[p.longitude,p.latitude]);
    need(ring.length>=3&&ring.every(([x,y])=>Number.isFinite(x)&&Math.abs(x)<=180&&Number.isFinite(y)&&Math.abs(y)<=90),502,'Некорректная граница зоны');
    const tiers=rules.filter(r=>r.zone===zone.name).map(r=>{
      const service=org.useSameDeliveryServiceProduct?org.defaultDeliveryServiceProductId:r.deliveryServiceProductId;
      const prices=services.get(service);
      const fee=org.addDeliveryServiceCost?(prices?.size===1?amount([...prices][0]):null):0;
      const minutes=org.useSameDeliveryDuration?org.defaultDeliveryDurationInMinutes:r.deliveryDurationInMinutes;
      const from=org.useSameWorkTimeInterval?org.defaultFrom:r.from;
      const to=org.useSameWorkTimeInterval?org.defaultTo:r.to;
      return {min:amount(org.useSameMinSum?org.defaultMinSum:r.minSum),service,fee,minutes,priority:r.priority,
        supported:(r.weekMap===127||org.useSameRestrictionsOnAllWeek===true)&&from==null&&to==null&&Number.isFinite(minutes)&&minutes>0};
    });
    return {name:zone.name,ring,tiers};
  }).filter(z=>z.tiers.length);
}

const branchKey=b=>[b.id,b.data.organizationId,b.data.terminalGroupId,b.data.priceCategoryId].join('|');
const deliveryBranches=async(db,tenant,brand)=>(await list(db,tenant,'branch')).filter(b=>b.data.active&&b.data.brandId===brand&&b.data.modes?.delivery);
const running=new Map();
export async function syncZones(db,config,tenant,brand){
  const key=JSON.stringify([tenant,brand]);
  if(running.has(key))return running.get(key);
  async function run(){
    const [link,b,branches]=await Promise.all([record(db,tenant,'integration','iiko_'+brand),record(db,tenant,'brand',brand),deliveryBranches(db,tenant,brand)]);
    need(link&&b?.data.active&&b.data.menuId&&branches.length&&branches.every(x=>x.data.terminalGroupId&&x.data.organizationId),409,'Проверьте подключение iiko, внешнее меню и терминалы точек');
    const auth=unseal(link.data.secret,config.key);
    const organizationIds=[...new Set(branches.map(x=>x.data.organizationId))];
    const response=await iikoRead('/api/1/delivery_restrictions',{organizationIds},auth);
    const points=[];
    for(const branch of branches){
      const {organizationId,terminalGroupId}=branch.data;
      const priceCategoryId=branch.data.priceCategoryId||b.data.priceCategoryId;
      const org=response.deliveryRestrictions?.find(o=>o.organizationId===organizationId);
      const menu=await iikoRead('/api/menu/v3/by_id',{externalMenuId:b.data.menuId,organizationId,...(priceCategoryId?{priceCategoryId}:{})},auth);
      points.push({id:branch.id,key:branchKey(branch),name:branch.data.name,zones:normalizeZones(org,terminalGroupId,menu)});
    }
    const data={points,at:Date.now(),linkRevision:link.revision,menuId:b.data.menuId,priceCategoryId:b.data.priceCategoryId||''};
    await db.transaction(async tx=>{
      const old=await record(tx,tenant,'deliveryZones',brand);
      if(old)need(await update(tx,tenant,'deliveryZones',brand,data,old.revision),409,'Зоны уже обновлены');
      else await insert(tx,tenant,'deliveryZones',brand,data);
    });
    return data;
  }
  running.set(key,run().finally(()=>running.delete(key)));
  return running.get(key);
}

export function startZoneSync(db,config){
  let pending,closing=false;
  async function refresh(){
    const links=await rows(db,"SELECT tenant_id,data->>'brandId' AS brand FROM records WHERE kind='integration' AND data->>'provider'='iiko'");
    for(const {tenant_id:tenant,brand} of links){
      if(closing)return;
      try{await syncZones(db,config,tenant,brand);}
      catch{console.error('Delivery zone refresh failed',tenant,brand);}
    }
  }
  function tick(){
    if(!pending)pending=refresh().catch(()=>console.error('Delivery sync unavailable')).finally(()=>{pending=null;});
  }
  const timer=setInterval(tick,interval);
  tick();
  return async()=>{closing=true;clearInterval(timer);await pending;};
}

export function chooseDelivery(points,location,subtotal,preferred){
  const offers=[];
  let minimum=Infinity,matched=false;
  for(const point of points){
    for(const zone of point.zones){
      if(!contains(zone.ring,location))continue;
      matched=true;
      need(zone.tiers.every(t=>t.supported),409,'Для этого адреса нужно уточнить график доставки у ресторана');
      const min=Math.min(...zone.tiers.map(t=>t.min));
      minimum=Math.min(minimum,min);
      const tier=zone.tiers.filter(t=>subtotal>=t.min).sort((a,b)=>a.priority-b.priority||b.min-a.min)[0];
      if(!tier)continue;
      need(tier.fee!==null,409,'Не удалось определить цену услуги доставки в iiko');
      offers.push({branchId:point.id,branchName:point.name,zone:zone.name,minimumMinor:min,
        service:tier.service,feeMinor:tier.fee,minutes:tier.minutes,priority:tier.priority});
    }
  }
  need(matched,409,'Адрес вне зон доступных ресторанов. Попробуйте самовывоз.','outside_delivery');
  need(offers.length,409,'Минимальная сумма для этого адреса — '+minimum/100+' ₽','delivery_minimum');
  offers.sort((a,b)=>Number(b.branchId===preferred)-Number(a.branchId===preferred)||a.priority-b.priority||a.minutes-b.minutes||a.feeMinor-b.feeMinor);
  return offers[0];
}

export async function deliveryEstimate(db,tenant,brand,id,subtotal,preferred,{config,menu,items,forOrder=false}){
  const coords=(await addresses()).points.get(id);
  need(coords,409,'Выберите дом из актуального списка');
  const [snapshot,branches,b,link,tenantInfo]=await Promise.all([record(db,tenant,'deliveryZones',brand),deliveryBranches(db,tenant,brand),
    record(db,tenant,'brand',brand),record(db,tenant,'integration','iiko_'+brand),one(db,'SELECT accepting_orders FROM tenants WHERE id=$1',[tenant])]);
  const data=snapshot?.data;
  need(data&&Date.now()-data.at<interval*2&&link?.revision===data.linkRevision&&data.menuId===b.data.menuId&&data.priceCategoryId===(b.data.priceCategoryId||''),409,'Зоны доставки обновляются. Попробуйте позже.');
  const points=branches.filter(x=>x.data.acceptingOrders).map(x=>{
    const point=data.points.find(p=>p.key===branchKey(x));
    need(point,409,'Настройки точки изменились. Дождитесь обновления зон.');
    return {...point,name:x.data.name};
  });
  need(tenantInfo?.accepting_orders&&points.length,409,'Доставка сейчас недоступна');
  const {service,...offer}=chooseDelivery(points,coords,subtotal,preferred);
  const branch=branches.find(x=>x.id===offer.branchId);
  const price=await quoteDeliveryDiscount(offer.feeMinor,service,branch.data,menu,items,
    body=>iikoRead('/api/1/loyalty/iiko/calculate',body,unseal(link.data.secret,config.key)),forOrder);
  if(forOrder){
    const [city,street,house]=(await addresses()).labels.get(id);
    return {...offer,...price,service,deliveryPoint:{coordinates:{longitude:coords[0],latitude:coords[1]},
      address:{type:'city',line1:[city,street,house].join(', ')}}};
  }
  return {...offer,...price,updatedAt:data.at};
}

export function registerZones(app,db,config){
  app.get('/api/public/:tenant/addresses/:brand',async req=>{
    const {tenant,brand}=req.params;
    need((await record(db,tenant,'brand',brand))?.data.active,404,'Бренд недоступен');
    return {streets:(await addresses()).streets};
  });
  app.get('/shop/osm-addresses.json',async(req,reply)=>{
    reply.header('content-disposition','attachment; filename="osm-addresses.json"');
    return reply.type('application/json').send(await readFile(root+'/.data/addresses.json'));
  });
  const path='/api/admin/:tenant/delivery-zones/:brand';
  async function status(req,sync){
    const tenant=await app.scope(req,['owner','manager']),brand=req.params.brand;
    const data=sync?await syncZones(db,config,tenant,brand):(await record(db,tenant,'deliveryZones',brand))?.data;
    return {at:data?.at||null,points:data?.points.map(p=>({name:p.name,zones:p.zones.map(({name,tiers})=>({name,tiers}))}))||[]};
  }
  app.get(path,req=>status(req,false));
  app.post(path,{config:{rateLimit:{max:4,timeWindow:'1 minute'}}},req=>status(req,true));
}
