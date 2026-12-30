import {canAddToCart} from './catalog-cart.js';
import { videoProducts, coverVideo } from './menu-videos.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { one, record, insert, update } from './db.js';
import { need } from './security.js';
import { audit } from './audit.js';
import { optimizedImageUrls } from './menu-images.js';

const text = value => typeof value === 'string' ? value : '';
const photo = value => {
  try { const url=new URL(value);return url.protocol==='https:'&&url.hostname.endsWith('.selstorage.ru')?url.href:''; }
  catch { return ''; }
};
export function normalizeMenu(payload) {
  need(Array.isArray(payload?.itemsGroups),422,'Снимок не содержит меню iiko v3. Получите новый снимок.');
  const categories=[['all','Всё меню']],products=[],warnings=[];
  const modifiers=new Map((payload.modifiers||[]).map(m=>[m.id,m]));
  const seen=new Set();
  for(const group of payload.itemsGroups) {
    if(group.isHidden)continue;
    const category='iiko-'+createHash('sha256').update(text(group.id)).digest('hex').slice(0,24);
    categories.push([category,text(group.name)]);
    for(const item of group.items||[]) {
      if(item.isHidden)continue;
      for(const size of item.sizePrices||[]) {
        if(size.isHidden)continue;
        if(typeof size.price!=='number'||!Number.isFinite(size.price)||size.price<0||!item.productId) {
          warnings.push('Пропущена позиция без корректной цены: '+text(item.name));continue;
        }
        const id='iiko-'+createHash('sha256').update(JSON.stringify([group.id,item.menuItemId||item.productId,size.menuItemSizeId||size.sizeId||null])).digest('hex').slice(0,32);
        if(seen.has(id)) {warnings.push('Повтор варианта: '+text(item.name));continue;}seen.add(id);
        products.push({id,productId:item.productId,sizeId:size.sizeId||null,category,
          name:text(item.name)+(size.sizeName?' · '+text(size.sizeName):''),
          price:Math.round(size.price*100)/100,priceMinor:Math.round(size.price*100),
          weight:typeof size.weight==='number'?size.weight:null,description:text(item.description),
          image:photo(size.buttonImageUrl||item.buttonImageUrl),art:'salmon',
          nutritions:size.nutritions||null,
          modifierGroups:(item.modifierGroups||[]).map(g=>({...g,items:(g.items||[]).map(ref=>{
            const m=modifiers.get(ref.id);
            const price=m?.sizePrices?.length===1?m.sizePrices[0].price:null;
            return {...ref,name:text(m?.name),isHidden:!m||!!m.isHidden,
              restrictions:ref.restrictions||m?.restrictions,
              priceMinor:Number.isFinite(price)&&price>=0?Math.round(price*100):null};
          })})),ingredients:'',allergens:'Уточняйте у ресторана',
          // Publishing a storefront does not enable checkout or silently omit modifiers.
          available:false,viewOnly:true});
      }
    }
  }
  need(products.length>0,422,'В снимке нет видимых позиций с ценами. Публикация отменена.');
  return {categories,products,warnings,source:'iiko',mode:'catalog',liveOrdersAvailable:false};
}
const parentsBody=z.object({
  revision:z.number().int().nonnegative(),
  menuRevision:z.number().int().positive(),
  parents:z.array(z.object({
    id:z.string().uuid(),
    name:z.string().trim().min(1).max(48),
    categoryIds:z.array(z.string().min(1).max(180)).min(1).max(500)
  }).strict()).max(60)
}).strict();

function parentSettings(menu,saved){
  const categories=menu.data.categories.filter(([id])=>id!=='all');
  const ids=new Set(categories.map(([id])=>id));
  const parents=(saved?.data.parents||[]).map(parent=>({
    ...parent,categoryIds:parent.categoryIds.filter(id=>ids.has(id))
  }));
  return {categories,parents,menuRevision:menu.revision,revision:saved?.revision||0};
}

export function registerMenuPublication(app,db,config) {
  const parentsRoute='/api/admin/:tenant/menu-parents/:brand';
  app.get(parentsRoute,async req=>{
    const tenant=await app.scope(req,['owner','manager']);
    const menu=await record(db,tenant,'publishedMenu',req.params.brand);
    need(menu,404,'Сначала опубликуйте меню бренда');
    return parentSettings(menu,await record(db,tenant,'menuParents',req.params.brand));
  });
  app.put(parentsRoute,async req=>{
    const tenant=await app.scope(req,['owner','manager']),brand=req.params.brand;
    const {parents,revision,menuRevision}=parentsBody.parse(req.body);
    return db.transaction(async tx=>{
      need(await one(tx,"SELECT id FROM records WHERE tenant_id=$1 AND kind='brand' AND id=$2 FOR UPDATE",[tenant,brand]),404,'Бренд не найден');
      const menu=await record(tx,tenant,'publishedMenu',brand);
      const old=await record(tx,tenant,'menuParents',brand);
      need(menu?.revision===menuRevision&&(old?.revision||0)===revision,409,'Меню или разделы изменились. Откройте настройки заново.');
      const categories=new Set(menu.data.categories.map(([id])=>id).filter(id=>id!=='all'));
      const names=new Set(['все']),ids=new Set();
      for(const parent of parents){
        const name=parent.name.toLocaleLowerCase('ru');
        need(!names.has(name)&&!ids.has(parent.id),422,'Названия разделов должны быть уникальными. «Все» уже используется.');
        names.add(name);ids.add(parent.id);
        for(const id of parent.categoryIds){
          need(categories.delete(id),422,'Категория отсутствует в меню или выбрана несколько раз.');
        }
      }
      const saved=old?await update(tx,tenant,'menuParents',brand,{parents},revision):await insert(tx,tenant,'menuParents',brand,{parents});
      await audit(tx,tenant,req.user.id,'menu.parents.updated',brand,{revision:saved.revision,count:parents.length});
      return {revision:saved.revision};
    });
  });
  app.get('/api/admin/:tenant/menu-preview/:brand',async req=>{
    const tenant=await app.scope(req,['owner','manager']);
    need(await record(db,tenant,'brand',req.params.brand),404,'Бренд не найден');
    const snapshot=await one(db,"SELECT id,data FROM records WHERE tenant_id=$1 AND kind='menuSnapshot' AND data->>'brandId'=$2 ORDER BY created_at DESC,id DESC LIMIT 1",[tenant,req.params.brand]);
    need(snapshot,409,'Сначала получите снимок меню в разделе интеграций');
    const published=await record(db,tenant,'publishedMenu',req.params.brand);
    return {...normalizeMenu(snapshot.data.payload),snapshotId:snapshot.id,publishedRevision:published?.revision||0,publishedSnapshotId:published?.data.snapshotId||null};
  });
  app.post('/api/admin/:tenant/menu-publish/:brand',async req=>{
    const tenant=await app.scope(req,['owner','manager']);
    const body=z.object({snapshotId:z.string().uuid(),revision:z.number().int().min(0)}).strict().parse(req.body);
    return db.transaction(async tx=>{
      const brand=await one(tx,"SELECT id,data FROM records WHERE tenant_id=$1 AND kind='brand' AND id=$2 FOR UPDATE",[tenant,req.params.brand]);
      need(brand,404,'Бренд не найден');
      const snapshot=await record(tx,tenant,'menuSnapshot',body.snapshotId);
      need(snapshot&&snapshot.data.brandId===brand.id,404,'Снимок этого бренда не найден');
      const old=await record(tx,tenant,'publishedMenu',brand.id);
      if(old?.data.snapshotId===snapshot.id)return {revision:old.revision,published:true};
      need((old?.revision||0)===body.revision,409,'Публикация изменилась. Откройте предпросмотр заново.');
      const data={...normalizeMenu(snapshot.data.payload),snapshotId:snapshot.id,brandName:brand.data.name,publishedAt:new Date().toISOString()};
      const saved=old?await update(tx,tenant,'publishedMenu',brand.id,data,body.revision):await insert(tx,tenant,'publishedMenu',brand.id,data);
      await audit(tx,tenant,req.user.id,'menu.published',brand.id,{snapshotId:snapshot.id,revision:saved.revision});
      return {revision:saved.revision,published:true};
    });
  });
  app.get('/api/public/:tenant/published-menu/:brand',async req=>{
    const brand=await record(db,req.params.tenant,'brand',req.params.brand);
    need(brand?.data.active,404,'Бренд недоступен');
    const menu=await record(db,req.params.tenant,'publishedMenu',req.params.brand);
    need(menu,404,'Меню ещё не опубликовано');
    const {snapshotId,...data}=menu.data;
    const {parents}=parentSettings(menu,await record(db,req.params.tenant,'menuParents',req.params.brand));
    return {...data,parents:parents.filter(p=>p.categoryIds.length),...await coverVideo(db,req.params.tenant,req.params.brand,config.origin),products:await videoProducts(db,req.params.tenant,req.params.brand,(await optimizedImageUrls(menu.data,config.origin)).map(p=>({...p,canAddToCart:canAddToCart(p),catalogPreview:true})),config.origin),revision:menu.revision};
  });
}
