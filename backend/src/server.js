import {slowRequest} from './monitoring.js';
import {registerOrderImport} from './order-import.js';
import {registerMessengerAuth,startBotWorker} from './messenger-auth.js';
import {registerZones,startZoneSync} from './delivery-zones.js';
import {registerCatalogCart} from './catalog-cart.js';
import {registerCheckoutCheck} from './checkout-check.js';
import {registerPaymentMappings} from './payment-mappings.js';
import { registerMenuVideos, videoDirectory } from './menu-videos.js';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import staticFiles from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { configuration,root } from './config.js';
import { database,one } from './db.js';
import {registerGuestSegments} from './guest-segments.js';
import {registerIcons} from './app-icons.js';
import { registerAuth } from './auth.js';
import { registerInvitations } from './invitations.js';
import { registerMenuPublication } from './menu-publication.js';
import { imageDirectory } from './menu-images.js';
import { mkdir } from 'node:fs/promises';
import {reconcile} from './courier-sbp.js';
import {registerMango} from './mango.js';
import {registerCouriers} from './couriers.js';
import { registerAdmin } from './admin.js';
import { registerOrders } from './orders.js';
import { registerReports } from './reports.js';
import { registerBilling,queueReminders,deliverOne } from './billing.js';
import { ZodError } from 'zod';
import { registerAccountDeletion } from './account-deletion.js';

export async function createApp(config,db){
  const app=Fastify({logger:false,requestIdHeader:false,bodyLimit:256*1024,trustProxy:config.trustProxy||false});
  await app.register(cookie);
  await app.register(rateLimit,{max:180,timeWindow:'1 minute',allowList:req=>
    ['GET','HEAD'].includes(req.method)&&/^\/media\/(menu\/[a-f0-9]{64}\.webp|videos\/[a-f0-9]{32}\.mp4)$/.test(req.url)});
  app.addHook('onRequest',async(req,reply)=>{
    reply.header('x-content-type-options','nosniff').header('referrer-policy','no-referrer').header('x-frame-options','DENY');
    reply.header('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self'"+(req.url.split('?')[0]==='/business'?" 'sha256-ZzewhgBFITQeUHvM5w6+OEK1cxiNvPd1ERZK8Kga1C8='":"")+"; img-src 'self' https: data:; connect-src 'self'"+(req.url.split('?')[0]==='/business'?" https://api.telegram.org wss://newapp.unagirolls.com":"")+"; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if(req.url.startsWith('/api/'))reply.header('cache-control','no-store');
    if(config.production)reply.header('strict-transport-security','max-age=31536000');
  });
  if(config.production)app.addHook('onResponse',async(req,reply)=>{
    const event=slowRequest(req,reply);
    if(event)process.stderr.write(JSON.stringify({time:new Date().toISOString(),...event})+'\n');
  });
  app.setErrorHandler((error,req,reply)=>{
    if(error instanceof ZodError)return reply.code(400).send({error:'validation',message:'Проверьте заполнение полей',fields:error.issues.map(i=>({path:i.path.join('.'),message:i.message}))});
    if(error.code==='23505')return reply.code(409).send({error:'conflict',message:'Такая запись уже существует'});
    if(error.code==='23503')return reply.code(400).send({error:'reference',message:'Связанная запись не найдена'});
    const status=error.statusCode||500;
    // Never echo SQL, provider bodies, credentials, or personal data into logs/client responses.
    if(status>=500)process.stderr.write(JSON.stringify({time:new Date().toISOString(),event:'request_failed',requestId:req.id,route:req.routeOptions.url,code:error.code||'internal'})+'\n');
    reply.code(status).send({error:error.code||'internal',message:status===500?'Внутренняя ошибка. Код: '+req.id:error.message,requestId:req.id});
  });
  registerAuth(app,db,config);registerCouriers(app,db,config);registerMango(app,db,config);registerIcons(app,db,config);registerGuestSegments(app,db,config);registerPush(app,db,config);registerAccountDeletion(app,db,config);registerMessengerAuth(app,db,config);registerInvitations(app,db,config);registerAdmin(app,db,config);registerMenuPublication(app,db,config);registerCatalogCart(app,db,config);registerZones(app,db,config);registerCheckoutCheck(app,db,config);registerPaymentMappings(app,db,config);registerMenuVideos(app,db,config);registerOrders(app,db,config);registerOrderImport(app,db,config);registerReports(app,db);registerBilling(app,db);
  app.get('/health',async()=>{await one(db,'SELECT 1 AS healthy');return {status:'ok'};});
  await app.register(staticFiles,{root:path.join(root,'public'),prefix:'/assets/',index:false,dotfiles:'deny'});
  await mkdir(videoDirectory,{recursive:true});
  await app.register(staticFiles,{root:videoDirectory,prefix:'/media/videos/',decorateReply:false,index:false,dotfiles:'deny',maxAge:'1y',immutable:true,allowedPath:file=>/^[a-f0-9]{32}\.(?:mp4|jpg)$/.test(path.basename(file))});
  await mkdir(imageDirectory,{recursive:true});
  await app.register(staticFiles,{root:imageDirectory,prefix:'/media/menu/',decorateReply:false,index:false,dotfiles:'deny',maxAge:'1y',immutable:true,allowedPath:file=>/^[a-f0-9]{64}\.webp$/.test(path.basename(file))});
  await app.register(staticFiles,{root:path.join(root,'../shared/www'),prefix:'/shop/',decorateReply:false,index:'index.html',dotfiles:'deny'});
  app.get('/business',async(req,reply)=>reply.sendFile('index.html'));
  app.get('/platform',async(req,reply)=>reply.redirect('/business'));
  app.get('/',async(req,reply)=>reply.redirect('/shop/'));
  return app;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const config=configuration(),db=await database(config),app=await createApp(config,db);
  await app.listen({host:config.host,port:config.port});
  console.log('UNAGI platform: '+config.origin+' — order tracking enabled');
  let pushing=false;
  const pushTimer=setInterval(async()=>{
    if(pushing)return;
    pushing=true;
    try{await dispatch(db,config);}catch{console.error('Push worker failed');}finally{pushing=false;}
  },3000);
  let checkingSbp=false;
  const sbpTimer=setInterval(async()=>{
    if(checkingSbp)return;
    checkingSbp=true;
    try{await reconcile(db,config);}catch{console.error('Courier reconciliation deferred');}finally{checkingSbp=false;}
  },15000);
  const stopBots=startBotWorker(db,config);
  const stopZones=startZoneSync(db,config);
  let busy=false;
  const worker=setInterval(async()=>{if(busy)return;busy=true;try{await db.query("DELETE FROM push_jobs WHERE created_at<now()-interval '90 days' AND due<now()-interval '30 days'");await queueReminders(db);await deliverOne(db,config);await db.query('DELETE FROM rate_buckets WHERE expires_at<now()');await db.query('DELETE FROM sessions WHERE expires_at<now()');await db.query('DELETE FROM customer_sessions WHERE expires_at<now()');await db.query('DELETE FROM messenger_challenges WHERE expires_at<now()');await db.query('DELETE FROM call_challenges WHERE expires_at<now()');}catch{console.error('Background worker failed; inspect configuration');}finally{busy=false;}},60000);
  const shutdown=async()=>{clearInterval(sbpTimer);clearInterval(worker);clearInterval(pushTimer);stopBots();await app.close();await stopZones();while(busy||pushing||checkingSbp)await new Promise(r=>setTimeout(r,25));await db.close();};
  process.once('SIGINT',()=>shutdown().then(()=>process.exit(0)));process.once('SIGTERM',()=>shutdown().then(()=>process.exit(0)));
}

import {registerPush,dispatch} from './push.js';
