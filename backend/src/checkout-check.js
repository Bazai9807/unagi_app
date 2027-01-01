import { z } from 'zod';
import { one, record } from './db.js';
import { need, unseal } from './security.js';
import { iikoRead } from './providers.js';
import { calculateCatalogCart, catalogItems } from './catalog-cart.js';
import { normalizeMenu } from './menu-publication.js';

const id=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const request=z.object({brandId:id,branchId:id,revision:z.number().int().positive(),items:catalogItems}).strict();

// Match the exact organization and terminal group. An incomplete response is not an empty stop list.
export function stopListItems(response,organizationId,terminalGroupId){
  need(Array.isArray(response?.terminalGroupStopLists),502,'iiko не вернула стоп-лист точки','stop_list_unavailable');
  const organizations=response.terminalGroupStopLists.filter(x=>x.organizationId===organizationId);
  need(organizations.length===1&&Array.isArray(organizations[0].items),502,'Не удалось проверить организацию в iiko','stop_list_unavailable');
  const groups=organizations[0].items.filter(x=>x.terminalGroupId===terminalGroupId);
  need(groups.length===1&&Array.isArray(groups[0].items),502,'Не удалось проверить стоп-лист точки','stop_list_unavailable');
  const entries=groups[0].items;
  need(entries.every(x=>typeof x.productId==='string'&&x.productId&&Number.isFinite(x.balance)&&
    (x.sizeId==null||typeof x.sizeId==='string')),502,'iiko вернула некорректный стоп-лист','stop_list_unavailable');
  return entries;
}

export function checkStopList(menu,items,stops){
  // Sum repeated iiko products before comparing the available balance.
  const quantities=new Map(),owners=new Map();
  function add(productId,size,amount,id){
    const key=JSON.stringify([productId,size||null]);
    quantities.set(key,(quantities.get(key)||0)+amount);
    if(!owners.has(key))owners.set(key,new Set());
    owners.get(key).add(id);
  }
  for(const [id,quantity,selection] of items){
    const product=menu.data.products.find(p=>p.id===id);
    need(product&&typeof product.productId==='string'&&product.productId,409,'Не указан идентификатор блюда iiko','catalog_mapping_missing');
    add(product.productId,product.sizeId,quantity,id);
    for(const [gi,mi,count] of selection||[]){
      const mod=product.modifierGroups?.[gi]?.items?.[mi];
      need(mod?.id&&z.string().guid().safeParse(mod.id).success,409,'Нет идентификатора добавки iiko','modifier_availability_unverified');
      add(mod.id,null,count*quantity,id);
    }
  }
  const unavailable=[];
  for(const [key,quantity] of quantities){
    const [productId,sizeId]=JSON.parse(key);
    const matching=stops.filter(x=>x.productId===productId&&(!x.sizeId||x.sizeId===sizeId||!sizeId));
    const allSizes=[...quantities].reduce((sum,[other,n])=>sum+(JSON.parse(other)[0]===productId?n:0),0);
    if(matching.some(x=>(!x.sizeId?allSizes:quantity)>Math.max(0,x.balance))){
      for(const id of owners.get(key))if(!unavailable.includes(id))unavailable.push(id);
    }
  }
  return unavailable;
}

export function checkCurrentMenu(published,current,items){
  for(const [id,,selection] of items){
    const old=published.data.products.find(p=>p.id===id),fresh=current.products.find(p=>p.id===id);
    need(old&&fresh&&old.productId===fresh.productId&&(old.sizeId||null)===(fresh.sizeId||null),409,
      'Состав меню изменился. Обновите корзину.','menu_changed');
    if(selection){
      const oldGroups=old.modifierGroups||[],newGroups=fresh.modifierGroups||[];
      need(oldGroups.length===newGroups.length&&oldGroups.every((g,i)=>g.id===newGroups[i]?.id&&
        g.items.length===newGroups[i]?.items.length&&g.items.every((item,j)=>item.id===newGroups[i]?.items[j]?.id)),
        409,'Добавки изменились. Обновите корзину.','menu_changed');
    }
  }
  const updated=calculateCatalogCart({revision:published.revision,data:current},items,published.revision);
  const prior=calculateCatalogCart(published,items,published.revision);
  need(updated.lines.every((line,i)=>line.unitPriceMinor===prior.lines[i].unitPriceMinor),409,
    'Цены изменились. Обновите корзину.','menu_changed');
  return updated;
}

export function registerCheckoutCheck(app,db,config){
  app.post('/api/admin/:tenant/menu-availability',{config:{rateLimit:{max:15,timeWindow:'1 minute'}}},async req=>{
    const tenant=await app.scope(req,['owner','manager']);
    const {brandId,branchId,revision,product}=z.object({brandId:id,branchId:id,revision:z.number().int().positive(),product:id}).strict().parse(req.body);
    const [branch,menu,integration]=await Promise.all([record(db,tenant,'branch',branchId),record(db,tenant,'publishedMenu',brandId),record(db,tenant,'integration','iiko_'+brandId)]);
    need(branch?.data.active&&branch.data.brandId===brandId&&integration,409,'Нет подключения точки');
    need(menu?.revision===revision&&menu.data.products.some(p=>p.id===product),409,'Обновите меню');
    const {organizationId,terminalGroupId}=branch.data;
    need(organizationId&&terminalGroupId,409,'Не указан терминал точки');
    const result=await iikoRead('/api/1/stop_lists',{organizationIds:[organizationId],terminalGroupsIds:[terminalGroupId],returnSize:true},unseal(integration.data.secret,config.key));
    const unavailable=checkStopList(menu,[[product,1]],stopListItems(result,organizationId,terminalGroupId));
    return {blocked:unavailable.includes(product)};
  });
  // Limited to restaurant staff until checkout and ordering are ready for customers.
  app.post('/api/admin/:tenant/checkout-check',{config:{rateLimit:{max:15,timeWindow:'1 minute'}}},async req=>{
    const tenant=await app.scope(req,['owner','manager']);
    const input=request.parse(req.body);
    const {estimate,unavailable}=await verifyBasket(db,config,tenant,input);
    return {...estimate,availabilityChecked:true,unavailable,checkedAt:new Date().toISOString(),
      message:unavailable.length?'Некоторые блюда недоступны в нужном количестве.':'Цены и стоп-лист проверены. Заказ не создан.'};
  });
}
export async function verifyBasket(db,config,tenant,input){
    const [business,brand,branch,menu,integration]=await Promise.all([
      one(db,'SELECT accepting_orders FROM tenants WHERE id=$1',[tenant]),record(db,tenant,'brand',input.brandId),
      record(db,tenant,'branch',input.branchId),record(db,tenant,'publishedMenu',input.brandId),
      record(db,tenant,'integration','iiko_'+input.brandId)]);
    need(business?.accepting_orders&&brand?.data.active&&branch?.data.active&&branch.data.acceptingOrders,409,'Точка сейчас не принимает заказы','branch_unavailable');
    need(branch.data.brandId===input.brandId,400,'Точка принадлежит другому бренду');
    need(menu&&integration,409,'Меню или подключение iiko не настроено','integration_missing');
    // A second organization must match the published items and prices against its own menu.
    need(branch.data.organizationId&&branch.data.terminalGroupId&&(branch.data.organizationId===brand.data.organizationId||z.string().guid().safeParse(branch.data.organizationId).success),
      409,'Меню этой точки ещё не проверено','branch_menu_unverified');
    calculateCatalogCart(menu,input.items,input.revision);
    need(brand.data.menuId,409,'Внешнее меню iiko не настроено','integration_missing');
    const credentials=unseal(integration.data.secret,config.key);
    const payload=await iikoRead('/api/menu/v3/by_id',{externalMenuId:brand.data.menuId,organizationId:branch.data.organizationId,
      ...((branch.data.priceCategoryId||brand.data.priceCategoryId)?{priceCategoryId:branch.data.priceCategoryId||brand.data.priceCategoryId}:{})},credentials);
    const current=normalizeMenu(payload);
    const estimate=checkCurrentMenu(menu,current,input.items);
    const response=await iikoRead('/api/1/stop_lists',{organizationIds:[branch.data.organizationId],
      terminalGroupsIds:[branch.data.terminalGroupId],returnSize:true},credentials);
    const unavailable=checkStopList(menu,input.items,stopListItems(response,branch.data.organizationId,branch.data.terminalGroupId));
    const [latestMenu,latestBranch,latestBrand,latestIntegration]=await Promise.all([
      record(db,tenant,'publishedMenu',input.brandId),record(db,tenant,'branch',input.branchId),
      record(db,tenant,'brand',input.brandId),record(db,tenant,'integration','iiko_'+input.brandId)]);
    need(latestMenu?.revision===menu.revision&&latestBranch?.revision===branch.revision&&latestBrand?.revision===brand.revision&&
      latestIntegration?.revision===integration.revision,409,'Настройки или меню изменились. Повторите проверку.','menu_changed');
    return {estimate,unavailable,menu,branch,brand,credentials,stops:stopListItems(response,branch.data.organizationId,branch.data.terminalGroupId)};
}
