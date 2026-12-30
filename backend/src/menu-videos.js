import { randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile, rm, rename } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { root } from './config.js';
import { record, list, insert, update, one } from './db.js';
import { need } from './security.js';
import {optimizedImageUrls} from './menu-images.js';
import { audit } from './audit.js';
const run=promisify(execFile);
export const videoDirectory=path.join(root,'.data/menu-videos');
const key=(brand,product)=>createHash('sha256').update(JSON.stringify([brand,product])).digest('hex');
export async function videoProducts(db,tenant,brand,products,origin) {
  const media=await list(db,tenant,'menuVideo');
  return products.map(p=>{const v=media.find(v=>v.id===key(brand,p.id));
    return {...p,video:v?.data.file?origin+'/media/videos/'+v.data.file:null};});
}
function slides(entry){
  return entry?.data.slides??(entry?.data.file?[{file:entry.data.file,title:''}]:[]);
}
function slideIndex(items,file){
  const i=items.findIndex(item=>item.file===file);
  need(i>=0,409,'Ролик удалён или заменён. Обновите список.');
  return i;
}
function title(value){
  need(typeof value==='string'&&value.length<=100,400,'Заголовок должен быть не длиннее 100 символов');
  return value.trim();
}
export async function coverVideo(db,tenant,brand,origin){
  const entry=await record(db,tenant,'menuCover',brand);
  const coverVideos=slides(entry).map(({file,title,productId})=>({video:origin+'/media/videos/'+file,title,productId:productId||null}));
  return {coverConfigured:!!entry,coverVideo:coverVideos[0]?.video||null,coverVideos};
}
export async function prepareVideo(input,output,silent=false) {
  let info;
  try {const r=await run('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,webm','-show_streams','-show_format','-of','json',input],{timeout:15000,maxBuffer:1024*1024});info=JSON.parse(r.stdout);}catch {need(false,422,'Не удалось прочитать видео. Загрузите MP4, MOV или WebM.');}
  const stream=info.streams?.find(s=>s.codec_type==='video');
  need(stream&&Number(info.format?.duration)>0&&Number(info.format.duration)<=60&&stream.width<=3840&&stream.height<=3840,422,'Видео должно быть не длиннее 60 секунд, с разрешением до 3840 × 3840.');
  try {await run('ffmpeg',['-v','error','-nostdin','-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,webm','-i',input,'-map','0:v:0',...(silent?['-an']:['-map','0:a:0?','-c:a','aac','-b:a','96k','-ac','2']),'-t','60','-sn','-dn','-vf',"scale=w='min(1080,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",'-r','24','-c:v','libx264','-pix_fmt','yuv420p','-preset','veryfast','-crf','21','-maxrate','3500k','-bufsize','7000k','-threads','2','-movflags','+faststart','-y',output],{timeout:120000,maxBuffer:1024*1024});}catch {need(false,422,'Не удалось обработать видео. Попробуйте другой файл.');}
}
export function registerMenuVideos(app,db,config) {
  let processing=false;
  app.addContentTypeParser('application/octet-stream',{parseAs:'buffer',bodyLimit:30*1024*1024},(req,body,done)=>done(null,body));
  const base='/api/admin/:tenant/menu-videos/:brand';
  app.get(base,async req=>{
    const tenant=await app.scope(req,['owner','manager']);
    const menu=await record(db,tenant,'publishedMenu',req.params.brand);
    need(menu,404,'Сначала опубликуйте меню');
    return {...await coverVideo(db,tenant,req.params.brand,config.origin),products:await videoProducts(db,tenant,req.params.brand,await optimizedImageUrls(menu.data,config.origin),config.origin)};
  });
  const authorize=async req=>{await app.scope(req,['owner','manager']);};
  app.patch(base,{onRequest:authorize},async req=>{
    const {tenant,brand}=req.params;
    const value=title(req.body?.title);
    await db.transaction(async tx=>{
      await one(tx,"SELECT id FROM records WHERE tenant_id=$1 AND kind='brand' AND id=$2 FOR UPDATE",[tenant,brand]);
      const old=await record(tx,tenant,'menuCover',brand),items=slides(old);
      const index=slideIndex(items,req.body.file),productId=req.body.productId||null;
      if(productId){const menu=await record(tx,tenant,'publishedMenu',brand);need(menu?.data.products.some(p=>p.id===productId),400,'Блюдо не входит в опубликованное меню');}
      items[index]={...items[index],title:value,productId};
      await update(tx,tenant,'menuCover',brand,{brandId:brand,slides:items},old.revision);
      await audit(tx,tenant,req.user.id,'menu.cover.renamed',brand,{brandId:brand});
    });
    return {saved:true};
  });
  for(const route of [base,base+'/:product']){
    app.put(route,{bodyLimit:30*1024*1024,onRequest:authorize},async req=>{
      need(Buffer.isBuffer(req.body)&&req.body.length>0,400,'Выберите видеофайл');
      need(!processing,429,'Сейчас обрабатывается другое видео. Повторите через минуту.');
      const {tenant,brand,product}=req.params;
      const cover=product===undefined,kind=cover?'menuCover':'menuVideo',id=cover?brand:key(brand,product);
      const menu=await record(db,tenant,'publishedMenu',brand);
      need(menu&&(cover||menu.data.products.some(p=>p.id===product)),404,'Позиция не найдена в опубликованном меню');
      processing=true;
      const token=randomUUID().replaceAll('-',''),input=path.join(videoDirectory,token+'.upload'),output=path.join(videoDirectory,token+'.tmp.mp4'),file=token+'.mp4';
      try {
        await mkdir(videoDirectory,{recursive:true});await writeFile(input,req.body);await prepareVideo(input,output,cover);
        await run('ffmpeg',['-v','error','-nostdin','-i',output,'-frames:v','1','-q:v','3','-y',path.join(videoDirectory,token+'.jpg')],{timeout:15000});
        await rename(output,path.join(videoDirectory,file));
        await db.transaction(async tx=>{
          await one(tx,"SELECT id FROM records WHERE tenant_id=$1 AND kind='brand' AND id=$2 FOR UPDATE",[tenant,brand]);
          const current=await record(tx,tenant,'publishedMenu',brand);
          need(current&&(cover||current.data.products.some(p=>p.id===product)),409,'Меню изменилось. Откройте список заново.');
          const old=await record(tx,tenant,kind,id),data={brandId:brand,productId:product,file};
          if(cover){
            const items=slides(old);
            const i=req.query.append==='1'?items.length:req.query.file?slideIndex(items,req.query.file):0;
            const productId=req.query.productId||items[i]?.productId||null;
            if(productId){const menu=await record(tx,tenant,'publishedMenu',brand);need(menu?.data.products.some(p=>p.id===productId),400,'Блюдо не входит в опубликованное меню');}
            items[i]={file,title:title(req.query.title??items[i]?.title??''),productId};
            data.slides=items;
            delete data.file;
          }
          if(old)await update(tx,tenant,kind,id,data,old.revision);else await insert(tx,tenant,kind,id,data);
          await audit(tx,tenant,req.user.id,cover?'menu.cover.uploaded':'menu.video.uploaded',product??brand,{brandId:brand});
        });
        return {video:config.origin+'/media/videos/'+file};
      } catch(error) {await rm(path.join(videoDirectory,token+'.jpg'),{force:true});await rm(path.join(videoDirectory,file),{force:true});throw error;}
      finally {processing=false;await Promise.all([rm(input,{force:true}),rm(output,{force:true})]);}
    });
    app.delete(route,{onRequest:authorize},async req=>{
      const {tenant,brand,product}=req.params;
      const cover=product===undefined,kind=cover?'menuCover':'menuVideo',id=cover?brand:key(brand,product);
      await db.transaction(async tx=>{
        await one(tx,"SELECT id FROM records WHERE tenant_id=$1 AND kind='brand' AND id=$2 FOR UPDATE",[tenant,brand]);
        if(cover){
          const old=await record(tx,tenant,kind,id);
          const items=slides(old);
          items.splice(req.query.file?slideIndex(items,req.query.file):0,1);
          if(old)await update(tx,tenant,kind,id,{brandId:brand,slides:items},old.revision);
        }else await tx.query("DELETE FROM records WHERE tenant_id=$1 AND kind=$3 AND id=$2",[tenant,id,kind]);
        await audit(tx,tenant,req.user.id,cover?'menu.cover.removed':'menu.video.removed',product??brand,{brandId:brand});
      });return {removed:true};
    });
  }
}
