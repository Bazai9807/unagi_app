import {deliveryEstimate} from './delivery-zones.js';
import configuredPrice from '../../shared/www/modifiers.js';
import {z} from 'zod';
import {record} from './db.js';
import {need} from './security.js';
export const canAddToCart=p=>!p.modifierGroups?.length&&Number.isSafeInteger(p.priceMinor)&&p.priceMinor>=0;
const basic=z.tuple([z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),z.number().int().min(1).max(30)]);
export const catalogItems=z.array(z.union([basic,basic.rest(z.array(z.tuple([z.number(),z.number(),z.number()])).max(100)).refine(line=>line.length===3)])).min(1).max(50);
export function calculateCatalogCart(menu,items,revision){
  need(menu.revision===revision,409,'Меню обновилось. Обновите цены в корзине перед проверкой.','menu_changed');
  need(new Set(items.map(i=>i[0])).size===items.length,400,'Позиция не должна повторяться');
  const lines=items.map(([id,quantity,selection])=>{
    const p=menu.data.products.find(p=>p.id===id);
    need(p,409,'Блюдо больше не входит в опубликованное меню. Обновите корзину.','menu_changed');
    const unitPriceMinor=canAddToCart(p)&&!selection?p.priceMinor:configuredPrice(p,selection);
    need(unitPriceMinor!==null,409,'Не удалось проверить состав добавок. Откройте блюдо и выберите их заново.','modifiers_not_ready');
    return {id,name:p.name,quantity,unitPriceMinor,totalMinor:unitPriceMinor*quantity};
  });
  return {mode:'estimate',revision:menu.revision,lines,subtotalMinor:lines.reduce((s,l)=>s+l.totalMinor,0),currency:'RUB',liveOrdersAvailable:false,availabilityChecked:false,deliveryFeeMinor:null,
    message:'Стоимость блюд проверена по опубликованному меню. Наличие на точке, доставка и оплата ещё не проверены. Заказ не создан.'};
}
export function registerCatalogCart(app,db,config){
  app.get('/api/public/:tenant/catalog-quote/:brand',{config:{rateLimit:{max:60,timeWindow:'1 minute'}}},async req=>{
    const query=z.object({revision:z.coerce.number().int().positive(),items:z.string().max(6000),addressId:z.string().regex(/^[a-f0-9]{16}$/).optional(),preferred:z.string().max(80).optional()}).strict().parse(req.query);
    let decoded;try{decoded=JSON.parse(query.items);}catch{need(false,400,'Некорректная корзина');}
    const items=catalogItems.parse(decoded);
    const brand=await record(db,req.params.tenant,'brand',req.params.brand);need(brand?.data.active,404,'Бренд недоступен');
    const menu=await record(db,req.params.tenant,'publishedMenu',req.params.brand);need(menu,404,'Меню не опубликовано');
    const quote=calculateCatalogCart(menu,items,query.revision);
    if(query.addressId){
      const delivery=await deliveryEstimate(db,req.params.tenant,req.params.brand,query.addressId,quote.subtotalMinor,query.preferred,{config,menu,items});
      return {...quote,delivery,deliveryFeeMinor:delivery.feeMinor,totalMinor:quote.subtotalMinor+delivery.feeMinor,
        message:'Предварительный расчёт по зонам iiko. Наличие блюд и возможность доставки в выбранное время ещё не проверены.'};
    }
    return quote;
  });
}
