import {kitchenStatus} from '../src/order-status.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {database,insert,one} from '../src/db.js';
import {seal,id} from '../src/security.js';
import {normalizeMenu} from '../src/menu-publication.js';
import {paymentMappingId} from '../src/payment-mappings.js';
import {checkStopList} from '../src/checkout-check.js';
import {liftService,liftPriceMinor,appPayments,openNow,schedule} from '../src/checkout-rules.js';
import {place} from '../src/checkout.js';
import {prepare} from '../src/checkout-quote.js';

test('lift is one receipt item and one matching iiko product only for delivery',()=>{
  assert.equal(liftService('delivery',undefined,[]),null);
  assert.equal(liftService('delivery',false,[]),null);
  assert.throws(()=>liftService('pickup',true,[]),/доставке/);
  const {item,line}=liftService('delivery',true,[]);
  assert.equal(item.amount,1);
  assert.equal(line.quantity,1);
  assert.equal(line.productId,item.productId);
  assert.equal(line.sum,liftPriceMinor);
  assert.equal(item.price*100,line.sum);
  assert.throws(()=>liftService('delivery',true,[{productId:item.productId,balance:0}]),/недоступен/);
});

test('pickup needs kitchen completion for the whole order',()=>{
  const ready={status:'CookingCompleted'}, cooking={status:'CookingStarted'};
  const order={...cooking,items:[ready,cooking]};
  assert.equal(kitchenStatus(order,'pickup'),'preparing');
  assert.equal(kitchenStatus({...order,items:[]},'pickup'),'preparing');
  assert.equal(kitchenStatus({...order,items:[ready]},'pickup'),'ready');
  assert.equal(kitchenStatus({...order,items:[ready]},'delivery'),'preparing');
  assert.equal(kitchenStatus({...order,whenCookingCompleted:'2026-12-31 12:44:00'},'pickup'),'ready');
  assert.equal(kitchenStatus({status:'Waiting'},'pickup'),'ready');
  assert.equal(kitchenStatus({status:'Closed',items:[ready]},'pickup'),'closed');
});
test('only app mappings for the branch are shown and online payments cannot become cash',async()=>{
  const point={id:'point-1',data:{brandId:'unagi-1',organizationId:'org',acceptingOrders:true,modes:{pickup:true,delivery:true}}};
  const methods=['cash','card','sbp','qr','manual'].map(type=>({id:'unagi-1-'+type,data:{type,name:type,enabled:type!=='qr',brandId:'unagi-1'}}));
  const mappings=methods.map(({id,data})=>({id:paymentMappingId(point.id,id),data:{enabled:true,app:data.type!=='manual',pickup:true,delivery:data.type!=='sbp',organizationId:'org',iikoPaymentTypeId:'internal',iikoKind:data.type==='cash'?'Cash':'Card'}}));
  const options=appPayments(point,methods,mappings,true);
  assert.deepEqual(options.map(x=>x.type),['cash','card','sbp']);
  assert.deepEqual(options.filter(x=>x.available).map(x=>x.type),['cash']);
  assert.deepEqual(options[2].modes,['pickup']);
  assert(!JSON.stringify(options).includes('internal'));
  assert(!appPayments(point,methods,mappings,false).some(x=>x.available));
  assert.deepEqual(appPayments({...point,id:'point-2'},methods,mappings,true),[]);
});


test('preorders use Moscow time, branch rules, lead time and ten-minute slots',()=>{
  const p={timezone:'Europe/Moscow',opening:'10:00',closing:'23:00',modes:{scheduled:true}};
  const now=Date.parse('2026-01-01T10:00:00+03:00');
  const check=time=>schedule(p,'2026-01-01T'+time+':00+03:00',30,now);
  assert.equal(check('10:30').completeBefore,'2026-01-01 10:30:00.000');
  for(const time of ['09:00','10:20','11:05','23:00'])assert.throws(()=>check(time));
  p.modes.scheduled=false;
  assert.throws(()=>check('13:00'));
});

test('overnight hours and shared modifier stock',()=>{
  const point={timezone:'UTC',opening:'21:00',closing:'02:00'};
  assert(openNow(point,new Date('2026-01-01T01:00Z')));
  assert(!openNow(point,new Date('2026-01-01T02:00Z')));
  const mod=id(),products=['a','b'].map(productId=>({id:productId,productId,modifierGroups:[{items:[{id:mod}]}]}));
  assert.deepEqual(checkStopList({data:{products}},[['a',2,[[0,0,1]]],['b',1,[[0,0,1]]]],[{productId:mod,balance:2}]),['a','b']);
});

test('cash pickup: validate before send, no duplicate after concurrent submit, timeout or restart',async t=>{
  const config={key:'ab'.repeat(32),dataDir:'memory://',liveOrders:true};
  const db=await database(config);t.after(()=>db.close());
  const mock={itemsGroups:[{id:'g',name:'Menu',items:[{name:'Dish',productId:'dish',sizePrices:[{price:100}]}]}]};
  const menu=normalizeMenu(mock),branchId='point-1',brandId='unagi-1',method='unagi-1-cash';
  await db.query("INSERT INTO tenants(id,name,email) VALUES('unagi','demo','demo@example.org')");
  await db.query("INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted,profile_encrypted) VALUES ('test','unagi','hash',$1,$2)",[seal('+79000000011',config.key),seal({firstName:'Иван',lastName:'Тестов'},config.key)]);
  const add=(kind,key,data)=>insert(db,'unagi',kind,key,data);
  await add('brand',brandId,{active:true,menuId:'external',organizationId:'org'});
  await add('branch',branchId,{active:true,organizationId:'org',terminalGroupId:'tg',acceptingOrders:true,brandId,modes:{pickup:true,scheduled:true},opening:'00:00',closing:'00:00',timezone:'Europe/Moscow'});
  await add('integration','iiko_'+brandId,{secret:seal({apiLogin:'test'},config.key)});
  await add('publishedMenu',brandId,menu);
  await add('paymentMethod',method,{type:'cash',brandId,enabled:true});
  await add('paymentMapping',paymentMappingId(branchId,method),{enabled:true,site:true,pickup:true,iikoKind:'Cash',organizationId:'org',iikoPaymentTypeId:'cash'});
  const x={key:id(),branchId,revision:1,items:[[menu.products[0].id,2]],mode:'pickup',totalMinor:20000,cutlery:1};
  const calls=[];let confirmed=false,allow=false;
  const prev=global.fetch;t.after(()=>{global.fetch=prev;});
  global.fetch=async (url,options)=>{
    const body=JSON.parse(options.body),ok=Response.json.bind(Response);
    if(url.endsWith('/access_token'))return ok({token:'test'});
    if(url.endsWith('/menu/v3/by_id'))return ok(mock);
    if(url.endsWith('/stop_lists'))return ok({terminalGroupStopLists:[{organizationId:'org',items:[{terminalGroupId:'tg',items:[]}]}]});
    if(url.endsWith('/organizations/settings'))return ok({organizations:[{id:'org',isConfirmationEnabled:allow}]});
    if(url.endsWith('/payment_types'))return ok({paymentTypes:[{id:'online',paymentTypeKind:'Card',isDeleted:false},{id:'cash',paymentTypeKind:'Cash',isDeleted:false}]});
    if(url.endsWith('/deliveries/create')){calls.push(body);throw Error('timeout');}
    if(url.endsWith('/deliveries/by_id'))return ok({orders:confirmed?[{id:body.orderIds[0],organizationId:'org',creationStatus:'Success',order:{status:'Unconfirmed',number:42,sum:200}}]:[]});
    throw Error('Unexpected request');
  };
  const submit=(payload=x)=>place(db,config,'test','site',payload);
  await assert.rejects(place(db,{},'test','site',x),e=>e.statusCode===503);
  await assert.rejects(submit(),/подтверждение/);
  allow=true;
  await assert.rejects(submit({...x,totalMinor:1}),/Сумма/);
  await assert.rejects(submit({...x,phone:'another'}));
  await assert.rejects(submit({...x,methodId:'unagi-1-card'}));
  assert.equal((await prepare(db,config,'test','site',x)).body.order.completeBefore,undefined);
  const byPhone=await prepare(db,config,'test','site',x,'Операторский заказ');
  assert.equal(byPhone.body.order.customer.name,'Операторский заказ');
  const at=Math.ceil(Date.now()/600000)*600000+3600000;
  const planned=await prepare(db,config,'test','site',{...x,scheduledAt:new Date(at).toISOString()});
  assert.equal(planned.data.promisedAt,at);
  assert.equal(planned.data.preorder,true);
  assert.equal(Date.parse(planned.body.order.completeBefore.replace(' ','T')+'+03:00'),at);
  assert.equal(calls.length,0);
  const [a,b]=await Promise.all([submit(),submit()]);
  assert.equal(a.id,b.id);assert.equal(a.status,'sending');
  assert.equal(calls[0].order.id,a.id);assert.equal(calls[0].order.phone,'+79000000011');
  assert.equal(calls[0].order.payments[0].isProcessedExternally,false);
  assert.equal(calls[0].order.orderServiceType,'DeliveryByClient');
  await assert.rejects(submit({...x,key:id()}),/Предыдущий/);
  await assert.rejects(submit({...x,cutlery:3}),/изменён/);
  // A new server instance can reconcile the stored order without repeating create.
  const {place:afterRestart}=await import('../src/checkout.js?restart');
  confirmed=true;
  assert.equal((await afterRestart(db,config,'test','site',x)).status,'unconfirmed');
  assert.equal((await submit()).status,'unconfirmed');
  assert.equal(calls.length,1);
  assert.equal((await one(db,'select count(*)::int as n from orders')).n,1);
  config.livePayments=true;
  await add('integration','tbank_'+brandId,{secret:seal({terminalKey:'test',password:'test'},config.key)});
  for(const type of ['card','sbp']){
    await add('paymentMethod',brandId+'-'+type,{type,brandId,enabled:true});
    await add('paymentMapping',paymentMappingId(branchId,brandId+'-'+type),{enabled:true,app:true,pickup:true,iikoKind:'Card',organizationId:'org',iikoPaymentTypeId:'online'});
  }
  const iiko=global.fetch;
  let bank,seq=0;
  global.fetch=async (url,options)=>{
    if(url.endsWith('/Init')){
      const {Amount,OrderId,TerminalKey}=JSON.parse(options.body);
      bank={Amount,OrderId,TerminalKey,Success:true,PaymentId:String(++seq),Status:'NEW',PaymentURL:'https://pay.tbank-online.com/test'};
      return Response.json(bank);
    }
    if(url.endsWith('/GetQr'))return Response.json({Success:true,Data:'https://qr.nspk.ru/test'});
    if(url.endsWith('/Cancel'))bank.Status=bank.Status==='CONFIRMED'?'REFUNDED':'CANCELED';
    if(url.endsWith('/GetState')||url.endsWith('/Cancel'))return Response.json(bank);
    return iiko(url,options);
  };
  const online={...x,key:id(),methodId:brandId+'-card'};
  const pay=()=>place(db,config,'test','app',online);
  assert.equal((await pay()).status,'awaiting_payment');
  assert.equal((await pay()).paymentUrl,bank.PaymentURL);
  assert.equal(seq,1);
  bank.Status='AUTHORIZED';
  assert.equal((await pay()).paymentUrl,null);
  bank.Status='CONFIRMED';bank.Amount++;
  await assert.rejects(pay(),/платёж/);
  assert.equal(calls.length,1);
  bank.Amount--;
  assert.equal((await pay()).status,'unconfirmed');
  assert.equal((await pay()).status,'unconfirmed');
  assert.equal(calls.length,2);
  assert.equal(calls[1].order.payments[0].isProcessedExternally,true);
  online.key=id();online.methodId=brandId+'-sbp';
  await assert.rejects(pay());
  config.sbp=true;
  assert.equal((await pay()).paymentUrl,'https://qr.nspk.ru/test');
  const {checkBank,pollBank}=await import('../src/bank-checkout.js?restart');
  assert.equal((await checkBank(db,config,'pilot:test:'+online.key,null,true)).status,'cancelled');
  assert.equal(calls.length,2);
  online.key=id();
  await pay();
  bank.Status='CONFIRMED';
  let sent=0;
  const reject=async (db,config,row)=>{
    sent++;
    await db.query("UPDATE orders SET status='rejected' WHERE id=$1",[row.id]);
  };
  await pollBank(db,config,reject);
  await pollBank(db,config,reject);
  await pollBank(db,config,reject);
  assert.equal(sent,1);
  assert.equal(bank.Status,'REFUNDED');
  assert.equal((await one(db,'SELECT payment_status FROM orders WHERE id=$1',[bank.OrderId])).payment_status,'refunded');

  // Crash after the paid transaction commits, before an iiko request is made.
  online.key=id();
  await pay();
  bank.Status='CONFIRMED';
  const key='pilot:test:'+online.key;
  await assert.rejects(checkBank(db,config,key,async()=>{throw Error('restart');}),/restart/);
  const job=()=>one(db,'SELECT * FROM iiko_submission WHERE order_id=$1',[bank.OrderId]);
  assert.equal((await job()).started_at,null);
  assert.ok(!(await job()).payload.includes('79000000011'));
  const {recoverSubmission}=await import('../src/order-submission.js?restart');
  const activeFetch=global.fetch;
  global.fetch=async()=>{throw Error('login failed before create');};
  await recoverSubmission(db,config);
  assert.equal((await job()).started_at,null);
  global.fetch=activeFetch;
  await db.query("UPDATE iiko_submission SET retry_at=now() WHERE order_id=$1",[bank.OrderId]);
  await Promise.all([recoverSubmission(db,config),recoverSubmission(db,config)]);
  assert.equal(calls.length,3);
  assert.equal(calls.at(-1).order.id,bank.OrderId);
  assert.equal((await job()).payload,null);
  await recoverSubmission(db,config);
  assert.equal((await pay()).status,'unconfirmed');
  assert.equal(calls.length,3);

  // A stale worker response cannot overwrite a confirmed payment.
  online.key=id();
  await pay();
  bank.Status='CONFIRMED';
  const key2='pilot:test:'+online.key;
  const before=sent;
  await Promise.all([checkBank(db,config,key2,reject),checkBank(db,config,key2,reject)]);
  assert.equal(sent,before+1);
  let refunds=0;
  global.fetch=async (url,options)=>{
    if(url.endsWith('/Cancel')){
      assert.equal(JSON.parse(options.body).ExternalRequestId,bank.OrderId);
      refunds++;
      bank.Status='REFUNDED';
      throw Error('lost response');
    }
    return activeFetch(url,options);
  };
  await pollBank(db,config,reject);
  await pollBank(db,config,reject);
  await pollBank(db,config,reject);
  assert.equal(refunds,1);
  assert.equal((await one(db,'SELECT data FROM orders WHERE id=$1',[bank.OrderId])).data.refunded,bank.Amount);
  assert.equal((await one(db,"SELECT count(*)::int AS n FROM events WHERE order_id=$1 AND type='payment.refunded'",[bank.OrderId])).n,1);
  global.fetch=activeFetch;

  // No checkout URL was published if Init died before its result was stored.
  await db.query(`INSERT INTO bank_checkout(id,customer_id,idem,digest,amount,status,created_at)
    VALUES('unused','test','unused','hash',123,'initializing',now()-interval '3 minutes')`);
  await pollBank(db,config,reject);
  assert.equal((await checkBank(db,config,'unused',reject)).status,'cancelled');

  const {resolveMissing}=await import('../src/checkout.js');
  const lost=id();
  assert.equal(await resolveMissing(db,'test',lost),null);
  await db.query("UPDATE missing_checkout SET first_seen=now()-interval '3 minutes' WHERE idem=$1",['pilot:test:'+lost]);
  assert.equal((await resolveMissing(db,'test',lost)).reason,'not_submitted');
  await assert.rejects(submit({...x,key:lost}),/Срок отправки/);
  assert.equal((await resolveMissing(db,'test',x.key)).id,a.id);
  assert.equal(calls.length,3);

  online.key=id();
  await pay();
  bank.Status='CONFIRMED';
  const transferred=async(db,config,row)=>{
    await db.query(`UPDATE orders SET status='cancelled',data=data||'{"cancellationReason":"Перенос на другую точку"}'::jsonb WHERE id=$1`,[row.id]);
  };
  await pollBank(db,config,transferred);
  const tick=async()=>{
    await db.query("UPDATE bank_checkout SET updated_at=now()-interval '11 minutes' WHERE id=$1",[bank.OrderId]);
    await pollBank(db,config,transferred);
  };
  await tick();
  assert.equal(bank.Status,'CONFIRMED');
  await db.query("UPDATE orders SET data=data-'cancellationReason' WHERE id=$1",[bank.OrderId]);
  await tick();
  assert.equal(bank.Status,'CONFIRMED','a normal restaurant cancellation is also manual');
  bank.Status='PARTIAL_REFUNDED';
  await tick();
  assert.equal((await one(db,'SELECT payment_status FROM orders WHERE id=$1',[bank.OrderId])).payment_status,'paid');
  bank.Status='REFUNDED';
  await tick();
  assert.equal((await one(db,'SELECT payment_status FROM orders WHERE id=$1',[bank.OrderId])).payment_status,'refunded');
  const contact={entry:'incoming-test',name:'Анна',actor:'test-operator'};
  const basket={...x,key:id()},beforeCall=calls.length;
  const byOperator=()=>place(db,config,'test','site',basket,contact);
  const first=await byOperator();
  assert.equal((await byOperator()).id,first.id);
  assert.equal(calls.length,beforeCall+1);
  assert.equal((await one(db,'SELECT data FROM orders WHERE id=$1',[first.id])).data.source,'mango');
});
