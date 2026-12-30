import {randomUUID} from 'node:crypto';
import {need} from './security.js';

// Only called after calculateCatalogCart has validated quantities and selections.
export function loyaltyItems(menu,items) {
  return items.map(([id,amount,selection=[]])=>{
    const p=menu.data.products.find(p=>p.id===id);
    need(p?.productId,409,'Не указан товар iiko');
    const modifiers=selection.map(([gi,mi,n])=>{
      const group=p.modifierGroups[gi],item=group.items[mi];
      need(item.id,409,'Не указан модификатор iiko');
      const paid=Math.max(0,n-(item.restrictions?.freeQuantity||0));
      return {productId:item.id,...(group.id?{productGroupId:group.id}:{}),
        amount:n*amount,price:item.priceMinor*paid/n/100};
    });
    return {type:'Product',productId:p.productId,positionId:randomUUID(),
      amount,price:p.priceMinor/100,...(p.sizeId?{productSizeId:p.sizeId}:{}),
      ...(modifiers.length?{modifiers}:{})};
  });
}

function discountForService(result,positionId,base) {
  need(Array.isArray(result?.loyaltyProgramResults)&&
    !result.validationWarnings?.length&&!result.warnings?.length&&!result.Warnings?.length,502,'Неполный расчёт iikoCard');
  let discount=0;
  for(const program of result.loyaltyProgramResults){
    for(const entry of program.discounts??[]){
      // Discounts on dishes and order-wide promotions must not lower the delivery fee.
      if((entry.positionId||entry.orderItemId)?.toLowerCase()!==positionId)continue;
      need(Number.isFinite(entry.discountSum)&&entry.discountSum>=0,502,'Некорректная скидка iikoCard');
      discount+=Math.round(entry.discountSum*100);
    }
  }
  need(discount<=base,502,'Скидка iikoCard превышает стоимость доставки');
  return discount;
}

export async function quoteDeliveryDiscount(baseFeeMinor,service,branch,menu,items,calculate,forOrder=false) {
  const price={baseFeeMinor,feeMinor:baseFeeMinor,discountMinor:0};
  if(!baseFeeMinor)return {...price,discountStatus:'not_needed'};
  try{
    need(service,409,'Для зоны не указана услуга доставки');
    const positionId=randomUUID();
    const orderItems=loyaltyItems(menu,items);
    orderItems.push({type:'Product',productId:service,amount:1,price:baseFeeMinor/100,positionId});
    const result=await calculate({organizationId:branch.organizationId,terminalGroupId:branch.terminalGroupId,
      order:{orderServiceType:'DeliveryByCourier',customer:{type:'one-time',name:'Гость'},phone:'',items:orderItems}});
    const discountMinor=discountForService(result,positionId,baseFeeMinor);
    const quote={baseFeeMinor,feeMinor:baseFeeMinor-discountMinor,discountMinor,discountStatus:'checked'};
    if(forOrder&&discountMinor){
      const discounts=[];
      for(const program of result.loyaltyProgramResults){
        const discountItems=(program.discounts||[]).filter(e=>(e.positionId||e.orderItemId)?.toLowerCase()===positionId&&e.discountSum>0)
          .map(e=>({positionId,sum:Math.round(e.discountSum*100)/100,amount:e.amount}));
        if(!discountItems.length)continue;
        need(program.marketingCampaignId&&program.name&&discountItems.every(d=>d.amount>0&&d.amount<=1),502,'Неполная скидка доставки');
        discounts.push({type:'iikoCard',programId:program.marketingCampaignId,programName:program.name,discountItems});
      }
      quote.discountsInfo={fixedLoyaltyDiscounts:true,discounts};
      quote.servicePosition=positionId;
    }
    return quote;
  }catch(error){
    // This is a preview only. Never promise a discount if the provider cannot verify it.
    console.warn('Delivery discount unavailable',error.code||'invalid_response');
    return {...price,discountStatus:'unavailable'};
  }
}
