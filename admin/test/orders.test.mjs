import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';

const order={id:'sample',status:'cancelled',payment_status:'unpaid',total:0,mode:'live',
  customer:{name:'Тест <img>',phone:'+70000000000'},created_at:'2027-01-01T10:00:00Z',
  data:{number:14,brandName:'Бренд',branchName:'Точка',fulfillment:'pickup',lines:[],
    source:'iiko-import',originalTotalMinor:12345,originalTotalSource:'gross'},events:[]};

for(const role of ['owner','platform'])test('Orders and filters as '+role,async t=>{
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1218,height:909}});
  page.setDefaultTimeout(5000);
  const errors=[],queries=[],segments=[],updates=[];
  async function shot(key){
    if(process.env.UNAGI_UI_PREVIEWS&&role==='platform'){
      await page.screenshot({path:process.env.UNAGI_UI_PREVIEWS+'/'+key+'.png',animations:'disabled'});
    }
  }
  async function checkWindow(){
    const body=page.locator('#modal .dialog-body');
    assert.ok(await body.evaluate(el=>el.scrollWidth<=el.clientWidth));
    const footer=await page.locator('#modal .dialog-footer').boundingBox();
    assert.ok(footer.y+footer.height<=page.viewportSize().height);
  }
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    if(url.hostname!=='unagi.test')return route.abort();
    if(path==='/business'||path.startsWith('/assets/')){
      const file=path==='/business'?'index.html':path.slice(8);
      const contentType={js:'application/javascript',css:'text/css',html:'text/html',png:'image/png'}[file.split('.').at(-1)];
      const body=await readFile(new URL('../../backend/public/'+file,import.meta.url));
      return route.fulfill({body,contentType,headers:{'Content-Security-Policy':"default-src 'self';script-src 'self';style-src 'self';img-src 'self' data:"}});
    }
    let json=[];
    if(path.endsWith('/published-menu/unagi-1'))json={revision:1,products:[{id:'p',name:'Ролл',priceMinor:12000}]};
    if(path.endsWith('/catalog-quote/unagi-1'))json={subtotalMinor:12000};
    if(path.endsWith('/mango/order'))errors.push('Demo submitted an order');
    if(path.endsWith('/mango/calls'))json={enabled:true,calls:[{id:'one',entry:'first',state:'Appeared',number:'+79000000011',name:'Тест звонка',orders:[]}]};
    if(path.endsWith('/mango/settings'))json={users:[{id:'u',name:'Имя'}],extensions:{u:'101'},configured:true,url:'https://unagi.test/api/mango/demo'};
    if(path==='/api/auth/me')json={id:'u',tenantId:'demo',role,name:'Тест',csrf:'test'};
    if(path==='/api/platform/tenants')json=[{id:'demo',name:'Тест'}];
    if(path.endsWith('/couriers/directory'))json=[{name:'Анна',id:'6a27dd4b-f648-4ac2-8e0d-d78e6a675e77'}];
    if(path.endsWith('/couriers'))json=route.request().method()==='POST'?{id:'a'}:[{id:'a',name:'Курьер Иван',branch_id:'point',active:true,jobs:2,balance:12300,position:{lon:37,lat:55,at:Date.now()},pending:[{id:'p',kind:'incident',number:25,note:'Нет ответа'}]}];
    if(path.endsWith('/overview'))json={integrations:[],brands:[{id:'brand',data:{name:'Бренд',active:true}}],branches:[{id:'point',data:{name:'Точка',active:true,brandId:'brand',modes:{}}}],capabilities:{orders:'live'}};
    if(path.endsWith('/reports'))json={summary:{},byDay:[{label:'2027-01-01',value:1}],byBrand:[],byBranch:[{label:'Точка',value:1}],byStatus:[],byPayment:[],byFulfillment:[],byHour:[],products:[],unavailable:[]};
    if(path.endsWith('/reports'))Object.assign(json,{from:'2027-01-01',to:'2027-01-03',summary:{orderValue:18644000,orders:126,average:154000,completed:100,cancelled:11,transferred:6},byFulfillment:[{label:'delivery',value:79},{label:'pickup',value:47}],hourlyValue:[{label:'12',value:250000},{label:'13',value:300000}]});
    if(path.endsWith('/published-menu/brand')||path.endsWith('/menu-preview/brand'))json={revision:1,publishedRevision:1,categories:[['a','Роллы']],products:[{id:'one',name:'Ролл',category:'a',priceMinor:path.includes('published-menu')?40000:45000,canAddToCart:true}]};
    if(path.endsWith('/guest-segments')){
      if(request.method()==='POST'){
        const s={...request.postDataJSON(),id:'seg-'+(segments.length+1),revision:1};
        segments.push(s);json={id:s.id};
      }else json={segments,sync:null};
    }
    if(path.endsWith('/guest-segments/search'))json={guests:[],count:0,registered:0,overall:0};
    if(path.endsWith('/guest-segments/sync/settings'))json={minutes:15,added:0};
    if(path.endsWith('/themes/brand'))json={data:{draft:{secondary:'#ffffff'},history:[]}};
    if(path.endsWith('/app-icons'))json={revision:2,rules:[],manual:[]};
    if(path.endsWith('/customer-auth'))json={telegramDirect:{},telegram:{},whatsapp:{}};
    const purchases={created:2,completed:1,cancelled:1,buyers:1,revenue:12345,average:12345},indirect={...purchases,created:1};
    if(path.endsWith('/push'))json={hours:Number(url.searchParams.get('hours')||24),jobs:[{kind:'marketing',id:'promo',purchases,indirect,title:'Тестовая рассылка',segment:'VIP',guests:2,total:3,received:2,reached:1,sent:3,clicked:1,opened:1,failed:0,skipped:0,expanded:true,due:'2027-01-01T10:00:00Z'}],enabled:true,segments,kind:url.searchParams.get('kind')||'marketing',summary:{purchases,indirect,jobs:1,opened:1,received:2,sent:3,failed:0}};
    if(path.endsWith('/push/preview'))json=request.postDataJSON().definition?.rules[0]?.value===500?{matched:4,guests:0,devices:0}:{matched:8,guests:1,devices:2};
    if(path.endsWith('/order-import-status'))json=[{synced:'2027-01-01T10:00:00Z',warning:false}];
    if(path.endsWith('/branch'))json=[{id:'point',revision:3,data:{name:'Точка',active:true,brandId:'brand',modes:{}}}];
    if(path.endsWith('/branch/point')&&request.method()==='PUT'){
      updates.push(request.postDataJSON());
      if(updates.length===1)return route.fulfill({status:400,json:{message:'Проверьте название'}});
    }
    if(path.endsWith('/delays'))json=[{id:order.id,number:14,branch:'Точка',attention:'Проверить возврат оплаты'}];
    if(path.endsWith('/orders/sample'))json={...order,payment_status:'paid',total:12345,
      paymentReview:{kind:'manual',title:'Проверить возврат оплаты'},data:{...order.data,cancellationReason:'По просьбе клиента'}};
    if(path.endsWith('/push/promo/orders'))json={...purchases,orders:[{id:'sample',number:14,name:'Анна',phone:'+70000000000',branch:'Центр',status:'closed',items:[{name:'Ролл',quantity:2}],total:12345,net:12345,at:'2027-01-01T10:00:00Z',created:'2027-01-01T10:17:00Z'}]};
    else if(path.endsWith('/orders')||path.endsWith('/orders/search')){
      const q=request.method()==='POST'?request.postDataJSON():Object.fromEntries(url.searchParams);
      queries.push({q,path});
      json=q.page?{orders:[order],counts:{all:166,active:18,preorders:8,byStatus:{ready:4,preparing:8}},page:Number(q.page),total:166,pages:9}:[order];
    }
    return route.fulfill({json});
  });
  await page.goto('https://unagi.test/business');
  await page.locator('#recent-orders tbody tr').waitFor();
  const switcher=page.locator('#appearance-toggle');
  const theme=()=>page.locator('html').getAttribute('data-appearance');
  async function checkToggle(){
    await page.evaluate(()=>window.scrollTo(0,0));
    assert.ok(await switcher.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) && r.top+scrollY<=32 && r.right<=innerWidth && innerWidth-r.right<=56 &&
        ![...document.querySelectorAll('.side-bottom,.page-head .actions,.order-strip button,.alert-fold summary')].some(other=>{
          const b=other.getBoundingClientRect();
          return b.width && b.bottom>r.top && b.right>r.left && b.top<r.bottom && b.left<r.right;
        });
    }));
  }
  assert.equal(await theme(),'light');
  await switcher.click();
  assert.equal(await theme(),'graphite');
  await shot('graphite-overview');
  const badge=page.locator('#recent-orders .pill.bad').first();
  assert.ok(await badge.evaluate(el=>getComputedStyle(el).color!==getComputedStyle(el.closest('tr').querySelector('.pill.warn')).color));
  await switcher.press('Enter');
  assert.equal(await theme(),'light');
  if(role==='platform')await switcher.click();
  await page.locator('.sidebar [data-page="orders"]').click();
  const phone=page.locator('#order-filters [name=search]');
  const row=page.locator('#order-results tbody tr');
  await row.waitFor();
  await checkToggle();
  await page.locator('#incoming-mango').getByText('Тест звонка').waitFor();
  assert.equal(await page.locator('#modal dialog').count(),0);
  await page.locator('#incoming-mango button').click();
  await page.locator('[data-action=mango-settings]').click();
  assert.equal(await page.locator('#dialog-form [name=extension]').inputValue(),'101');
  await page.keyboard.press('Escape');
  await page.locator('[data-action=mango-demo]').click();
  await page.locator('#mango-test .primary').click();
  await page.locator('#dialog-form [name=name]').fill('Тест');
  await page.locator('#call-menu button').first().click();
  await page.getByText('Проверить сумму',{exact:true}).click();
  await page.getByText('Завершить тест',{exact:true}).click();
  await page.locator('#dialog-form').waitFor({state:'hidden'});
  await shot('graphite-orders');
  for(const width of [761,1024,1218]){
    await page.setViewportSize({width,height:909});
    await checkToggle();
  }
  const review=page.getByRole('region',{name:'Заказы, требующие внимания'}).getByRole('button',{name:/Проверить возврат оплаты/});
  await review.click();
  await page.locator('#modal .dialog').waitFor();
  assert.match(await page.locator('#modal .dialog').innerText(),/По просьбе клиента/);
  assert.match(await page.locator('#modal .dialog').innerText(),/вручную/);
  assert.equal(await page.locator('#modal button[type=submit]').count(),0);
  await checkWindow();
  await shot('order-form');
  await page.keyboard.press('Escape');
  await page.locator('#modal .dialog').waitFor({state:'hidden'});
  assert.match(await row.innerText(),/До скидок/);
  assert.equal(await row.locator('img').count(),0);
  assert.equal(await row.locator('td').count(),6);
  assert.match(await page.locator('#order-tabs').innerText(),/166/);
  assert.match(await page.locator('[data-status=ready]').innerText(),/4/);
  assert.equal(await page.locator('.register').evaluate(t=>t.scrollWidth<=t.clientWidth+1),true);
  await phone.fill('0000');
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/orders/search')),
    phone.press('Enter')]);
  await page.locator('[data-status="ready"]').click();
  await page.locator('.order-statuses [aria-expanded]').click();
  await page.locator('[data-status="accepted"]').click();
  await page.locator('.orders-pagination [data-page="3"]').click();
  await page.locator('[data-page="3"][aria-current="page"]').waitFor();
  assert.equal(queries.at(-1).path,'/api/admin/demo/orders/search');
  assert.equal(queries.at(-1).q.search,'0000');
  assert.equal(queries.at(-1).q.statuses,'ready,accepted');
  await page.reload();
  assert.equal(await theme(),role==='platform'?'graphite':'light');
  await page.locator('[data-page="3"][aria-current="page"]').waitFor();
  assert.equal(await phone.inputValue(),'0000');
  assert.equal(await page.locator('.order-statuses [aria-pressed=true]').count(),2);
  await row.press('Enter');
  await page.locator('#modal .dialog').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.order-statuses [data-action=orders-reset]').click();
  await page.locator('.orders-pagination [data-page="1"][aria-current="page"]').waitFor();
  assert.equal(await phone.inputValue(),'');
  await page.locator('#order-tabs [data-view=preorders]').click();
  await page.locator('#order-tabs [data-view=preorders][aria-pressed=true]').waitFor();
  assert.equal(await page.locator('select[name=dateBy]').inputValue(),'delivery');
  assert.match(await page.locator('#order-sync').innerText(),/13:00/);
  const waitQuery=()=>page.waitForResponse(r=>r.url().includes('/orders?')||r.url().endsWith('/orders/search'));
  const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
  await Promise.all([waitQuery(),page.getByLabel('Период',{exact:true}).selectOption(today)]);
  assert.equal(queries.at(-1).q.from,today);
  assert.equal(queries.at(-1).q.to,today);
  await Promise.all([waitQuery(),page.getByLabel('Точка',{exact:true}).selectOption('point')]);
  assert.equal(queries.at(-1).q.branch,'point');
  await Promise.all([waitQuery(),page.locator('#order-tabs [data-view=all]').click()]);
  assert.equal(queries.at(-1).q.branch,'point');
  await Promise.all([waitQuery(),page.locator('[data-action=orders-sort]').click()]);
  assert.equal(queries.at(-1).q.sort,'due');
  await page.locator('.filter-toggle').click();
  await page.locator('#order-advanced [name=payment]').selectOption('paid');
  await Promise.all([waitQuery(),page.locator('#order-advanced button[type=submit]').click()]);
  assert.equal(queries.at(-1).q.payment,'paid');
  await page.setViewportSize({width:390,height:844});
  await checkToggle();
  await shot('graphite-mobile');
  await switcher.click();
  assert.equal(await theme(),role==='platform'?'light':'graphite');
  await shot('light-mobile');
  await switcher.click();
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),390);
  await page.setViewportSize({width:1218,height:909});
  await page.locator('#order-advanced select[aria-label="Искать по"]').selectOption('split');
  await page.locator('#order-advanced input[name=phone]').fill('1234');
  await page.locator('#order-advanced input[name=number]').fill('14');
  await Promise.all([waitQuery(),page.locator('#order-advanced button[type=submit]').click()]);
  assert.equal(queries.at(-1).q.phone,'1234');
  assert.equal(queries.at(-1).q.number,'14');
  const nav=page.locator('.sidebar [data-action=nav]');
  const pages=await nav.evaluateAll(links=>links.map(el=>el.dataset.page));
  assert.equal(pages.includes('guestSync'),role==='platform');
  for(const key of pages.filter(p=>p!=='orders'&&p!=='reports').concat('reports')){
    await page.locator('.sidebar [data-page="'+key+'"]').dispatchEvent('click');
    await page.waitForFunction(()=>document.querySelector('#content h1')||!document.querySelector('#content .loading'));
    assert.deepEqual(errors,[],key+' '+errors.join(', '));
    const title=await page.locator('#content h1').textContent();
    assert.doesNotMatch(title,/Не удалось/,key);
    for(const width of [390,800,1218]){
      await page.setViewportSize({width,height:909});
      await checkToggle();
      assert.equal(await page.evaluate(()=>document.body.scrollWidth),width,key+' at '+width);
    }
    if(process.env.UNAGI_UI_PREVIEWS&&role==='platform')await page.screenshot({path:process.env.UNAGI_UI_PREVIEWS+'/'+key+'.png'});

    if(key==='couriers'){
      assert.equal(await page.locator('.sidebar [data-page="couriers"] svg').count(),1);
      await page.getByText('Курьер Иван').first().waitFor();
      await page.locator('#content .notice').filter({hasText:'Нет ответа'}).waitFor();
      assert.equal(await page.locator('[data-action=courier-resolve]').count(),3);
      await page.locator('[data-action=courier-new]').click();
      await page.locator('#dialog-form select[name=iiko]').selectOption({label:'Анна'});
      await page.locator('#dialog-form [name=phone]').fill('+79000000001');
      await page.locator('#dialog-form [name=password]').fill('example-only-123');
      const created=page.waitForRequest(r=>r.url().endsWith('/couriers')&&r.method()==='POST');
      await page.locator('#dialog-form').getByText('Создать',{exact:true}).click();
      assert.equal((await created).postDataJSON().phone,'+79000000001');
      await page.locator('#dialog-form').waitFor({state:'hidden'});
      await page.locator('[data-action=courier-login]').click();
      await page.locator('#dialog-form [name=password]').waitFor();
      await page.keyboard.press('Escape');
    }
    if(key==='brands'){
      const form=page.locator('#dialog-form'),name=form.locator('input[name=name]');
      const create=page.locator('[data-action=create][data-kind=branch]');
      await create.click();
      await name.fill('Новая точка');
      assert.equal(await form.locator('input,select').count(),20);
      for(const width of [1218,390]){
        await page.setViewportSize({width,height:820});
        await form.locator('[name=priceCategoryId]').scrollIntoViewIfNeeded();
        await checkWindow();
        await form.locator('.dialog-body').evaluate(el=>el.scrollTop=0);
        await shot('point-'+width);
      }
      await page.keyboard.press('Escape');
      await page.locator('.decision').waitFor();
      await shot('discard');
      await page.keyboard.press('Escape');
      await page.locator('.decision').waitFor({state:'hidden'});
      assert.equal(await name.inputValue(),'Новая точка');
      await form.locator('.dialog-footer [data-action=close]').click();
      await page.locator('.decision .destructive').click();
      await form.waitFor({state:'hidden'});
      await page.setViewportSize({width:1218,height:909});
      assert.ok(await create.evaluate(el=>document.activeElement===el));
      await page.locator('[data-action=edit][data-kind=branch]').click();
      await name.fill('Черновик');
      await form.locator('[data-action=branch-payments]').click();
      await form.locator('[data-action=branch-payment-create]').click();
      await form.locator('[name=instructions]').waitFor();
      await shot('payment');
      await page.keyboard.press('Escape');
      await form.locator('[data-action=branch-payment-back]').waitFor();
      await page.keyboard.press('Escape');
      await form.locator('[name=opening]').waitFor();
      assert.equal(await name.inputValue(),'Черновик');
      await name.press('Enter');
      await page.locator('#dialog-error').getByText('Проверьте название').waitFor();
      await shot('form-error');
      await name.fill('Север');
      await form.locator('[type=submit]').click();
      await form.waitFor({state:'hidden'});
      assert.equal(updates.length,2);
      assert.equal(updates[1].data.minimum,70000);
      assert.equal(updates[1].data.name,'Север');
      assert.equal(updates[1].revision,3);
    }
    if(key==='catalog'){
      await page.getByRole('button',{name:'Показать изменения'}).click();
      assert.match(await page.locator('#record-info').innerText(),/450/);
      await page.locator('.find input').fill('другое');
      await page.getByText('Ничего не найдено').waitFor();
      await page.reload();
      await page.getByText('Ничего не найдено').waitFor();
      assert.equal(await page.locator('.find input').inputValue(),'другое');
      await page.locator('.find input').clear();
    }
    if(key==='push'){
      const reach=page.locator('.push-reach');
      await page.getByRole('button',{name:'Мои сегменты',exact:true}).waitFor();
      assert.equal(await page.locator('.push-target [name=metric]').count(),0);
      assert.equal(await page.locator('#pushForm [type=submit]').isDisabled(),true);
      await page.locator('.push-saved-list').getByRole('button',{name:'Мой новый сегмент'}).click();
      await reach.getByText('Гостей с подпиской').waitFor();
      assert.match(await reach.innerText(),/В сегменте\s*8/);
      if(process.env.UNAGI_UI_PREVIEWS&&role==='platform')await page.screenshot({path:process.env.UNAGI_UI_PREVIEWS+'/audience.png'});
      await page.getByRole('button',{name:'Создать сегмент',exact:true}).click();
      await page.locator('.push-target [name=segmentName]').fill('VIP');
      await page.getByRole('button',{name:'Сохранить в «Мои сегменты»'}).click();
      await page.getByText('Выбран сегмент «VIP»').waitFor();
      await page.reload();
      await page.locator('.push-saved-list').getByRole('button',{name:'VIP'}).click();
      await page.getByRole('button',{name:'Изменить для рассылки'}).click();
      await page.locator('.push-target [name=value]').fill('500');
      await reach.getByText(/Нет доступных получателей/).waitFor();
      assert.equal(await page.locator('#pushForm [type=submit]').isDisabled(),true);
      await page.getByRole('button',{name:'Без заказов',exact:true}).click();
      await page.locator('.push-target [name=match]').selectOption('any');
      await page.getByRole('button',{name:'+ Условие',exact:true}).click();
      await page.locator('.push-target [name=metric]').last().selectOption('branch');
      await page.locator('#pushForm [name=title]').fill('Первый заказ');
      await page.locator('#pushForm [name=body]').fill('Сообщение для сегмента');
      const inline=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/push'));
      await page.locator('#pushForm [type=submit]').click();
      await page.locator('dialog.decision .primary').waitFor();
      await shot('push-confirm');
      await page.keyboard.press('Escape');
      await page.locator('dialog.decision').waitFor({state:'hidden'});
      assert.equal(await page.locator('#pushForm [name=title]').inputValue(),'Первый заказ');
      await page.locator('#pushForm [type=submit]').click();
      await page.locator('dialog.decision .primary').click();
      const request=(await inline).postDataJSON();
      assert.equal(request.audience,'segment');
      assert.deepEqual(request.definition,{match:'any',rules:[{field:'orders',op:'eq',value:0},{field:'branch',value:'point'}]});
      await page.waitForFunction(()=>document.querySelector('#pushForm [name=title]').value==='');
      await page.locator('#pushForm [name=title]').fill('Проверка');
      assert.match(await page.locator('.notification-phone').innerText(),/Проверка/);
      await page.locator('#pushForm [name=body]').fill('Фото в сообщении');
      await page.locator('.push-saved-list').getByRole('button',{name:'VIP'}).click();
      await page.locator('#pushForm input[type=file]').setInputFiles({name:'roll.png',mimeType:'image/png',buffer:await readFile(new URL('../../backend/public/unagi-roll.png',import.meta.url))});
      await page.locator('.push-picture').waitFor();
      const check=page.waitForRequest('**/push/preview');
      const sent=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/push'));
      await page.locator('#pushForm [type=submit]').click();
      await page.locator('dialog.decision img').waitFor();
      await shot('push-image');
      await page.locator('dialog.decision .primary').click();
      assert.equal((await check).postDataJSON().revision,1);
      const message=(await sent).postDataJSON();
      assert.equal(message.segmentId,'seg-2');assert.equal(message.audience,'segment');
      assert.match(message.image,/^data:image\/jpeg/);
      assert.match(await page.locator('.push-stats').innerText(),/50/);
      const sales=page.locator('.push-sales');
      await page.getByLabel('Период после уведомления').selectOption('48');
      await page.waitForFunction(()=>document.querySelector('.sales-window select')?.value==='48');
      await sales.scrollIntoViewIfNeeded();
      if(process.env.UNAGI_UI_PREVIEWS&&role==='platform')await page.screenshot({path:process.env.UNAGI_UI_PREVIEWS+'/sales.png'});
      const opened=page.waitForRequest(r=>r.url().includes('/push/promo/orders?hours=48&via=tap'));
      await sales.getByRole('button',{name:/После нажатия/}).click();
      await opened;
      await sales.getByText('Через 17 мин').waitFor();
      assert.match(await sales.innerText(),/Ролл × 2/);
      await sales.locator('[data-action=order]').click();
      await page.locator('#order-details').waitFor();
      await page.keyboard.press('Escape');
      await sales.getByText('К рассылкам').click();
      await sales.getByRole('button',{name:/Без нажатия/}).click();
      await sales.getByText(/Возможное влияние/).waitFor();
      await sales.getByText('Анна').waitFor();
    }
    if(key==='segments'){
      await page.getByRole('button',{name:'Постоянные',exact:true}).click();
      assert.equal(await page.locator('#guest-rules [name=value]').inputValue(),'3');
      await page.locator('#guest-rules [name=metric]').selectOption('registered');
      assert.equal(await page.locator('#guest-rules select[name=value]').inputValue(),'true');
      await page.locator('#guest-search [name=name]').fill('Мой новый сегмент');
      await page.getByRole('button',{name:'Сохранить и подготовить рассылку'}).click();
      await page.getByText('Выбран сегмент «Мой новый сегмент»').waitFor();
      assert.equal(await page.locator('.push-saved-list button[aria-pressed=true]').innerText(),'Мой новый сегмент');
      assert.equal(await page.locator('#pushForm [name=title]').inputValue(),'');
    }
    if(key==='appSettings'){
      await page.locator('#add-segment').click();
      await page.locator('#segments [name=icon]').selectOption('roll12');
      await page.locator('#add-threshold').click();
      const request=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/app-icons'));
      await page.locator('#thresholds input').fill('7');
      await page.locator('.icon-stage .sample-sun').waitFor();
      await page.locator('#icon-settings button[type=submit]').click();
      assert.deepEqual((await request).postDataJSON(),{revision:2,rules:[{days:7,icon:'sun'}],manual:[{segment:'new',icon:'roll12'}]});
    }
  }
  await page.locator('button[data-kind=branch]').click();
  await row.waitFor();
  assert.equal(queries.at(-1).q.branchName,'Точка');
  let release;
  const paused=new Promise(resolve=>{release=resolve;});
  await page.route('**/users',async route=>{
    await paused;
    await route.fulfill({status:503,json:{message:'unavailable'}});
  });
  const slow=page.waitForRequest('**/users');
  await page.locator('.sidebar [data-page=team]').click();
  await slow;
  await page.locator('.sidebar [data-page=security]').click();
  await page.locator('#content h1').waitFor();
  const response=page.waitForResponse('**/users');
  release();
  await (await response).finished();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.equal(await page.locator('#content h1').textContent(),'Безопасность');
  assert.deepEqual(errors,[]);
});
