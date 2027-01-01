import {seal,unseal,phone} from './security.js';

export function courierContact(order,mode,key,previous){
  const courier=order.courierInfo?.courier;
  if(mode!=='delivery'||order.status!=='OnWay'||!courier?.id||!courier.phone||order.cancelInfo)return null;
  const raw=String(courier.phone).trim();
  if(!/^[+\d ().-]+$/.test(raw))return null;
  const digits=raw.replace(/\D/g,'');
  let number;
  try{number=phone(digits.length===10?'7'+digits:digits);}catch{return null;}
  if(number==='+70000000000')return null;
  if(previous){
    const old=unseal(previous,key);
    if(old.id===courier.id&&old.number===number)return previous;
  }
  return seal({id:courier.id,number},key);
}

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
  const patch={};
  if(order.deliveryPoint?.coordinates)next.coordinates=order.deliveryPoint.coordinates;
  if(data.cashOnly&&!(Math.round(order.sum*100)===data.cashTotalMinor&&order.payments?.length===1&&order.payments[0].paymentType?.kind==='Cash'&&order.payments[0].sum===order.sum&&order.processedPaymentsSum===0))patch.cashOnly=false;
  const assigned=order.courierInfo?.courier?.id?.toLowerCase()||null;
  if(assigned!==(data.assignedCourierId??null))patch.assignedCourierId=assigned;
  const contact=courierContact(order,data.fulfillment,key,data.courierContact);
  if(contact!==(data.courierContact??null))patch.courierContact=contact;
  if(JSON.stringify(prior)!==JSON.stringify(next))patch.guestDetails=seal(next,key);
  return patch;
}
