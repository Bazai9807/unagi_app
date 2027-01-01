import {z} from 'zod';
import {need,id} from './security.js';
import {paymentMappingId} from './payment-mappings.js';
import {catalogItems} from './catalog-cart.js';

export const tenant='unagi',brandId='unagi-1',method='unagi-1-cash';
const liftProduct='2362c534-dc2a-49e4-a2a5-841caeff426a';
export const liftPriceMinor=5000;
export function liftService(mode,requested,stops){
  if(!requested)return null;
  need(mode==='delivery',400,'Подъём доступен только при доставке');
  need(!stops.some(s=>s.productId===liftProduct&&s.balance<1),409,'Подъём временно недоступен');
  return {
    item:{type:'Product',productId:liftProduct,positionId:id(),amount:1,price:liftPriceMinor/100},
    line:{id:liftProduct,productId:liftProduct,name:'Подъем',quantity:1,unitPriceMinor:liftPriceMinor,totalMinor:liftPriceMinor,sum:liftPriceMinor}
  };
}
export const input=z.object({
  branchId:z.enum(['point-1','point-2','point-3']),revision:z.number().int().positive(),
  items:catalogItems,mode:z.enum(['pickup','delivery']),totalMinor:z.number().int().positive().max(100000000),
  addressId:z.string().regex(/^[a-f0-9]{16}$/).optional(),flat:z.string().trim().max(20).optional(),
  cutlery:z.number().int().min(0).max(10),comment:z.string().trim().max(250).optional(),
  methodId:z.enum([method,'unagi-1-card','unagi-1-sbp']).optional(),lift:z.boolean().optional(),
  scheduledAt:z.string().datetime({offset:true}).optional(),key:z.string().uuid()
}).strict();
export const eligible=(config,customer,branch)=>branch==='point-1'&&!!customer&&config.liveOrders===true;
export function appPayments(branch,methods,mappings,live,online=[]){
  const result=[];
  for(const {id,data:m} of methods){
    if(!m.enabled||m.brandId!==branch.data.brandId)continue;
    const map=mappings.find(r=>r.id===paymentMappingId(branch.id,id))?.data;
    if(!map?.enabled||!map.app||!map.iikoPaymentTypeId||map.organizationId!==branch.data.organizationId)continue;
    const modes=['pickup','delivery'].filter(mode=>map[mode]&&branch.data.modes?.[mode]);
    if(!modes.length)continue;
    const ready=!!(live&&branch.id==='point-1'&&branch.data.acceptingOrders);
    const cash=id===method&&m.type==='cash'&&map.iikoKind==='Cash';
    const bank=online.includes(m.type)&&id===brandId+'-'+m.type&&map.iikoKind==='Card';
    const reason=!ready?'Заказы через приложение на этой точке недоступны':cash||bank?null:
      ['card','sbp'].includes(m.type)?'Онлайн-оплата пока не подключена':'Этот способ пока недоступен';
    result.push({id,name:m.name,type:m.type,modes,available:!reason,reason});
  }
  return result.sort((a,b)=>Number(b.available)-Number(a.available)||a.name.localeCompare(b.name,'ru'));
}

export function openNow(point,now=new Date()){
  const time=new Intl.DateTimeFormat('en-GB',{timeZone:point.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  const {opening:a,closing:b}=point;
  return !!a&&!!b&&(a<b?time>=a&&time<b:time>=a||time<b);
}

export function schedule(point,scheduledAt,minutes,now=Date.now()){
  if(!scheduledAt)return null;
  need(point.modes.scheduled,409,'Предзаказ для этой точки отключён');
  const at=Date.parse(scheduledAt);
  need(Number.isFinite(at)&&at%600000===0,400,'Выберите время с шагом 10 минут');
  need(at>=now+minutes*60000&&at>now,409,'Выберите более позднее время. Нужно минимум '+minutes+' мин.');
  need(openNow(point,new Date(at)),409,'Выберите время в пределах работы точки '+point.opening+'–'+point.closing);
  // All supported branches use Europe/Moscow. iiko expects local wall time.
  return {at,completeBefore:new Date(at+10800000).toISOString().slice(0,23).replace('T',' ')};
}
