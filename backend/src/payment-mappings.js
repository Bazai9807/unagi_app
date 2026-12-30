import { createHash } from 'node:crypto';
import { z } from 'zod';
import { one, record, list, insert, update } from './db.js';
import { need, unseal } from './security.js';
import { iikoRead } from './providers.js';
import { audit } from './audit.js';

const id=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const body=z.object({revision:z.number().int().min(0),iikoPaymentTypeId:z.string().regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i),
  enabled:z.boolean(),delivery:z.boolean(),pickup:z.boolean(),app:z.boolean(),site:z.boolean(),isDefault:z.boolean()}).strict();
export const paymentMappingId=(branch,method)=>createHash('sha256').update(JSON.stringify([branch,method])).digest('hex');

async function context(db,tenant,branchId,methodId){
  const [branch,method]=await Promise.all([record(db,tenant,'branch',branchId),record(db,tenant,'paymentMethod',methodId)]);
  need(branch&&method&&branch.data.brandId===method.data.brandId,404,'Точка или способ оплаты не найдены');
  const integration=await record(db,tenant,'integration','iiko_'+branch.data.brandId);
  need(branch.data.organizationId&&integration,409,'Для точки не подключена организация iiko','integration_missing');
  return {branch,method,integration};
}
async function getTypes(ctx,config){
  const result=await iikoRead('/api/1/payment_types',{organizationIds:[ctx.branch.data.organizationId]},unseal(ctx.integration.data.secret,config.key));
  need(Array.isArray(result?.paymentTypes),502,'iiko не вернула список способов оплаты','provider_error');
  return result.paymentTypes.filter(p=>p&&p.isDeleted===false&&typeof p.id==='string'&&typeof p.name==='string')
    .map(p=>({id:p.id,name:p.name,kind:p.paymentTypeKind||'',processing:p.paymentProcessingType||''}));
}

export function registerPaymentMappings(app,db,config){
  const route='/api/admin/:tenant/payment-mappings/:branch/:method';
  app.get(route,{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async req=>{
    const tenant=await app.scope(req,['owner']);id.parse(req.params.branch);id.parse(req.params.method);
    const ctx=await context(db,tenant,req.params.branch,req.params.method);
    const [types,mapping]=await Promise.all([getTypes(ctx,config),record(db,tenant,'paymentMapping',paymentMappingId(ctx.branch.id,ctx.method.id))]);
    return {branch:{id:ctx.branch.id,name:ctx.branch.data.name},method:{id:ctx.method.id,name:ctx.method.data.name,type:ctx.method.data.type},types,mapping};
  });
  app.put(route,{config:{rateLimit:{max:15,timeWindow:'1 minute'}}},async req=>{
    const tenant=await app.scope(req,['owner']);id.parse(req.params.branch);id.parse(req.params.method);
    const input=body.parse(req.body),ctx=await context(db,tenant,req.params.branch,req.params.method);
    need(!input.enabled||(input.delivery||input.pickup)&&(input.app||input.site),400,'Выберите способ получения и площадку');
    const types=await getTypes(ctx,config),selected=types.find(x=>x.id===input.iikoPaymentTypeId);
    need(selected,409,'Способ оплаты отсутствует или удалён в iiko. Обновите список.','payment_type_unavailable');
    if(ctx.method.data.type==='cash')need(selected.kind==='Cash',409,'Для наличных выберите тип Cash в iiko');
    if(['card','sbp','qr'].includes(ctx.method.data.type))need(selected.kind==='Card',409,'Для этого способа выберите тип Card в iiko');
    return db.transaction(async tx=>{
      await one(tx,'SELECT id FROM tenants WHERE id=$1 FOR UPDATE',[tenant]);
      const current=await context(tx,tenant,ctx.branch.id,ctx.method.id);
      need(current.branch.revision===ctx.branch.revision&&current.method.revision===ctx.method.revision&&current.integration.revision===ctx.integration.revision,409,'Настройки изменились. Обновите страницу.');
      const mappingId=paymentMappingId(ctx.branch.id,ctx.method.id),old=await record(tx,tenant,'paymentMapping',mappingId);
      need((old?.revision||0)===input.revision,409,'Настройки изменились. Обновите страницу.');
      if(input.isDefault&&input.enabled){
        const mappings=await list(tx,tenant,'paymentMapping');
        need(!mappings.some(m=>m.id!==mappingId&&m.data.branchId===ctx.branch.id&&m.data.enabled&&m.data.isDefault&&
          ((input.delivery&&m.data.delivery)||(input.pickup&&m.data.pickup))&&((input.app&&m.data.app)||(input.site&&m.data.site))),
          409,'Для выбранных условий уже назначен способ оплаты по умолчанию.');
      }
      const {revision,...values}=input;
      const data={...values,brandId:ctx.method.data.brandId,branchId:ctx.branch.id,methodId:ctx.method.id,
        organizationId:ctx.branch.data.organizationId,iikoName:selected.name,iikoKind:selected.kind,iikoProcessing:selected.processing};
      const saved=old?await update(tx,tenant,'paymentMapping',mappingId,data,revision):await insert(tx,tenant,'paymentMapping',mappingId,data);
      need(saved,409,'Настройки изменились. Обновите страницу.');
      await audit(tx,tenant,req.user.id,'paymentMethod.mapping',ctx.method.id,{branchId:ctx.branch.id});
      return saved;
    });
  });
}
