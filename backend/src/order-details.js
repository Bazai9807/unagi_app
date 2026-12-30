import {seal,unseal} from './security.js';

export function destination(address){
  if(!address)return '';
  const line=address.line1?.trim()||[address.street?.city?.name||address.street?.city,address.street?.name,address.house,
    address.building&&'корп. '+address.building].filter(x=>typeof x==='string'&&x.trim()).join(', ');
  if(!line)return '';
  return [line,address.flat&&'кв. '+address.flat,address.entrance&&'подъезд '+address.entrance,
    address.floor&&'этаж '+address.floor].filter(Boolean).join(', ');
}

export function orderDetails(data,key){
  if(!data.guestDetails||!key)return {};
  return unseal(data.guestDetails,key);
}

export function refreshDetails(data,order,key){
  const prior=orderDetails(data,key);
  const address=data.fulfillment==='delivery'?destination(order.deliveryPoint?.address):'';
  const cutlery=prior.cutlery??Number(/^Приборы:\s*(\d+)/u.exec(order.comment||'')?.[1]);
  const next={...prior};
  if(address)next.address=address;
  if(Number.isInteger(cutlery))next.cutlery=cutlery;
  if(JSON.stringify(prior)===JSON.stringify(next))return {};
  return {guestDetails:seal(next,key)};
}
