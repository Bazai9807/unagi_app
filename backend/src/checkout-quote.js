import {one,record} from './db.js';
import {need,id,seal,unseal,keyedHash,phone} from './security.js';
import {bankModes} from './bank-checkout.js';
import {destination} from './order-details.js';
import {paymentMappingId} from './payment-mappings.js';
import {verifyBasket} from './checkout-check.js';
import {deliveryEstimate} from './delivery-zones.js';
import {loyaltyItems} from './delivery-discounts.js';
import {iikoRead} from './providers.js';
import {tenant,brandId,method,input,openNow,schedule,liftService} from './checkout-rules.js';

export async function prepare(db,config,customer,channel,raw,operatorName){
  const x=input.parse(raw);
  const guest=await one(db,'SELECT profile_encrypted,phone_encrypted FROM customers WHERE tenant_id=$1 AND id=$2',[tenant,customer]);
  need(guest&&(operatorName||guest.profile_encrypted),409,'Войдите заново и укажите имя и фамилию.');
  const profile=operatorName?null:unseal(guest.profile_encrypted,config.key);
  const {estimate,unavailable,menu,branch,brand,credentials,stops}=await verifyBasket(db,config,tenant,{...x,brandId});
  const p=branch.data,{organizationId,terminalGroupId}=p;
  need(p.modes[x.mode],409,'Способ получения недоступен');
  need(openNow(p),409,'Точка сейчас закрыта. Время работы '+p.opening+'–'+p.closing);
  need(!unavailable.length,409,'Сейчас недоступны позиции или добавки: '+estimate.lines.filter(l=>unavailable.includes(l.id)).map(l=>l.name).join(', '));
  const chosen=x.methodId??method,online=chosen!==method,kind=online?'Card':'Cash';
  const map=(await record(db,tenant,'paymentMapping',paymentMappingId(x.branchId,chosen)))?.data;
  const payment=(await record(db,tenant,'paymentMethod',chosen))?.data;
  need(payment?.enabled&&chosen===brandId+'-'+payment.type&&
    (!online||(channel==='app'&&(await bankModes(db,config)).includes(payment.type)))&&payment.brandId===brandId&&map?.enabled&&map[channel]&&map[x.mode]&&
    map.organizationId===organizationId&&map.iikoKind===kind,409,'Платежи для этой точки недоступны');
  const [settings,types]=await Promise.all([
    iikoRead('/api/1/organizations/settings',{organizationIds:[organizationId],parameters:['IsConfirmationEnabled','AddressFormatType','MarketingSourceRequiredInDelivery']},credentials),
    iikoRead('/api/1/payment_types',{organizationIds:[organizationId]},credentials)
  ]);
  const org=settings.organizations?.find(o=>o.id===organizationId);
  need(org?.isConfirmationEnabled===true&&!org.marketingSourceRequiredInDelivery,409,'Проверьте подтверждение заказов в iiko.');
  need(types.paymentTypes?.some(t=>t.id===map.iikoPaymentTypeId&&t.paymentTypeKind===kind&&t.isDeleted===false),409,'Сопоставление оплаты в iiko изменилось');
  const items=loyaltyItems(menu,x.items);
  let minutes=p.pickupMinutes||30;
  let fee=0,deliveryPoint,discountsInfo,discountMinor=0;
  if(x.mode==='delivery'){
    need(x.addressId&&org.addressFormatType==='City',409,'Уточните адрес доставки');
    const d=await deliveryEstimate(db,tenant,brandId,x.addressId,estimate.subtotalMinor,x.branchId,{config,menu,items:x.items,forOrder:true});
    need(d.branchId===x.branchId&&d.discountStatus!=='unavailable',409,'Обновите точку и условия доставки');
    need(estimate.subtotalMinor>=p.minimum,409,'Минимальная сумма доставки '+p.minimum/100+' ₽');
    minutes=d.minutes;fee=d.feeMinor;discountMinor=d.discountMinor;discountsInfo=d.discountsInfo;
    deliveryPoint=d.deliveryPoint;
    if(x.flat)deliveryPoint.address.flat=x.flat;
    if(d.service){
      need(!stops.some(s=>s.productId===d.service&&s.balance<1),409,'Услуга доставки временно недоступна');
      items.push({type:'Product',productId:d.service,positionId:d.servicePosition||id(),amount:1,price:d.baseFeeMinor/100});
    }else need(!fee,409,'Отсутствует услуга доставки');
  }
  const lift=liftService(x.mode,x.lift,stops);
  if(lift){
    need(!items.some(i=>i.productId===lift.item.productId),400,'Подъём уже добавлен');
    items.push(lift.item);
  }
  const total=estimate.subtotalMinor+fee+(lift?.line.sum??0);
  need(total===x.totalMinor,409,'Сумма изменилась. Проверьте корзину ещё раз.');
  const sum=items.reduce((s,i)=>s+i.price*i.amount+(i.modifiers||[]).reduce((a,m)=>a+m.price*m.amount,0),0);
  need(Math.abs(sum*100-discountMinor-total)<0.001&&items.every(i=>(i.modifiers||[]).every(m=>Math.abs(m.price*100-Math.round(m.price*100))<0.001)),409,'Не удалось сверить сумму заказа');
  const order={id:id(),phone:unseal(guest.phone_encrypted,config.key),menuId:String(brand.data.menuId),
    orderServiceType:x.mode==='pickup'?'DeliveryByClient':'DeliveryByCourier',
    customer:{type:'one-time',name:operatorName||profile.firstName+' '+profile.lastName},
    comment:['Приборы: '+x.cutlery,x.comment].filter(Boolean).join('. '),items,
    payments:[{paymentTypeKind:kind,paymentTypeId:map.iikoPaymentTypeId,sum:total/100,isProcessedExternally:online}]};
  const planned=schedule(p,x.scheduledAt,minutes);
  if(planned)order.completeBefore=planned.completeBefore;
  if(discountsInfo)order.discountsInfo=discountsInfo;
  if(deliveryPoint)order.deliveryPoint=deliveryPoint;
  if(p.priceCategoryId||brand.data.priceCategoryId)order.priceCategoryId=p.priceCategoryId||brand.data.priceCategoryId;
  const guestDetails=seal({...(operatorName?{name:operatorName,phone:order.phone}:{}),address:deliveryPoint?destination(deliveryPoint.address):p.address||p.name,
    comment:x.comment||'',cutlery:x.cutlery},config.key);
  const data={guestDetails,phoneHash:keyedHash(phone(order.phone),config.key),estimatedAt:minutes?Date.now()+minutes*60000:null,brandName:brand.data.name,branchName:p.name,organizationId,terminalGroupId,fulfillment:x.mode,
    methodName:payment.name||'Наличные',deliveryFeeMinor:fee,deliveryDiscountMinor:discountMinor,lines:estimate.lines.map(l=>({...l,productId:l.id,sum:l.totalMinor}))};
  if(lift)data.lines.push(lift.line);
  if(planned)Object.assign(data,{preorder:true,promisedAt:planned.at,estimatedAt:planned.at,scheduledAt:x.scheduledAt});
  return {total,data,minutes,credentials,body:{organizationId,terminalGroupId,createOrderSettings:{checkStopList:true},order}};
}
