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
  const errors=[],queries=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    if(url.hostname!=='unagi.test')return route.abort();
    if(path==='/business'||path.startsWith('/assets/')){
      const file=path==='/business'?'index.html':path.slice(8);
      const contentType={js:'application/javascript',css:'text/css',html:'text/html',png:'image/png'}[file.split('.').at(-1)];
      const body=await readFile(new URL('../../backend/public/'+file,import.meta.url));
      return route.fulfill({body,contentType,headers:{'Content-Security-Policy':"default-src 'self';script-src 'self';style-src 'self'"}});
    }
    let json=[];
    if(path==='/api/auth/me')json={id:'u',tenantId:'demo',role,name:'Тест',csrf:'test'};
    if(path==='/api/platform/tenants')json=[{id:'demo',name:'Тест'}];
    if(path.endsWith('/overview'))json={integrations:[],brands:[{id:'brand',data:{name:'Бренд',active:true}}],branches:[{id:'point',data:{name:'Точка',brandId:'brand',modes:{}}}],capabilities:{orders:'live'}};
    if(path.endsWith('/reports'))json={summary:{},byDay:[{label:'2027-01-01',value:1}],byBrand:[],byBranch:[{label:'Точка',value:1}],byStatus:[],byPayment:[],byFulfillment:[],byHour:[],products:[],unavailable:[]};
    if(path.endsWith('/guest-segments'))json={segments:[],sync:null};
    if(path.endsWith('/guest-segments/search'))json={guests:[],count:0,registered:0,overall:0};
    if(path.endsWith('/guest-segments/sync/settings'))json={minutes:15,added:0};
    if(path.endsWith('/themes/brand'))json={data:{draft:{secondary:'#ffffff'},history:[]}};
    if(path.endsWith('/app-icons'))json={revision:2,rules:[],manual:[]};
    if(path.endsWith('/customer-auth'))json={telegramDirect:{},telegram:{},whatsapp:{}};
    if(path.endsWith('/push'))json={jobs:[],enabled:false};
    if(path.endsWith('/delays'))json=[{id:order.id,number:14,branch:'Точка',attention:'Проверить возврат оплаты'}];
    if(path.endsWith('/orders/sample'))json={...order,payment_status:'paid',total:12345,
      paymentReview:{kind:'manual',title:'Проверить возврат оплаты'},data:{...order.data,cancellationReason:'По просьбе клиента'}};
    if(path.endsWith('/orders')||path.endsWith('/orders/search')){
      const q=request.method()==='POST'?request.postDataJSON():Object.fromEntries(url.searchParams);
      queries.push({q,path});
      json=q.page?{orders:[order],page:Number(q.page),total:166,pages:9}:[order];
    }
    return route.fulfill({json});
  });
  await page.goto('https://unagi.test/business');
  await page.locator('#recent-orders tbody tr').waitFor();
  await page.locator('.sidebar [data-page="orders"]').click();
  const phone=page.locator('#order-filters [name=phone]');
  const row=page.locator('#order-results tbody tr');
  await row.waitFor();
  const review=page.getByRole('region',{name:'Заказы, требующие внимания'}).getByRole('button',{name:/Проверить возврат оплаты/});
  await review.click();
  await page.locator('#modal .dialog').waitFor();
  assert.match(await page.locator('#modal .dialog').innerText(),/По просьбе клиента/);
  assert.match(await page.locator('#modal .dialog').innerText(),/вручную/);
  assert.equal(await page.locator('#modal button[type=submit]').count(),0);
  await page.keyboard.press('Escape');
  await page.locator('#modal .dialog').waitFor({state:'hidden'});
  assert.match(await row.innerText(),/До скидок/);
  assert.equal(await row.locator('img').count(),0);
  assert.equal(await row.locator('td').count(),10);
  await phone.fill('0000');
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/orders/search')),
    page.locator('#order-filters button[type=submit]').click()]);
  await page.locator('[data-status="ready"]').click();
  await page.locator('[data-status="accepted"]').click();
  await page.locator('.orders-pagination [data-page="3"]').click();
  await page.locator('[data-page="3"][aria-current="page"]').waitFor();
  assert.equal(queries.at(-1).path,'/api/admin/demo/orders/search');
  assert.equal(queries.at(-1).q.statuses,'ready,accepted');
  await page.reload();
  await page.locator('[data-page="3"][aria-current="page"]').waitFor();
  assert.equal(await phone.inputValue(),'0000');
  assert.equal(await page.locator('.order-statuses [aria-pressed=true]').count(),2);
  await row.press('Enter');
  await page.locator('#modal .dialog').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-action="orders-reset"]').click();
  await page.locator('.orders-pagination [data-page="1"][aria-current="page"]').waitFor();
  assert.equal(await phone.inputValue(),'');
  await page.locator('.order-statuses [data-action="orders-view"]').click();
  await page.locator('.order-statuses [data-action="orders-view"][aria-pressed=true]').waitFor();
  assert.equal(await page.locator('select[name=dateBy]').inputValue(),'delivery');
  const nav=page.locator('.sidebar [data-action=nav]');
  const pages=await nav.evaluateAll(links=>links.map(el=>el.dataset.page));
  assert.equal(pages.includes('guestSync'),role==='platform');
  for(const key of pages.filter(p=>p!=='orders'&&p!=='reports').concat('reports')){
    await page.locator('.sidebar [data-page="'+key+'"]').dispatchEvent('click');
    await page.waitForFunction(()=>document.querySelector('#content h1')||!document.querySelector('#content .loading'));
    assert.deepEqual(errors,[],key+' '+errors.join(', '));
    const title=await page.locator('#content h1').textContent();
    assert.doesNotMatch(title,/Не удалось/,key);
    if(key==='segments'){
      await page.getByRole('button',{name:'Постоянные',exact:true}).click();
      assert.equal(await page.locator('#guest-rules [name=value]').inputValue(),'3');
      await page.locator('#guest-rules [name=metric]').selectOption('registered');
      assert.equal(await page.locator('#guest-rules select[name=value]').inputValue(),'true');
    }
    if(key==='appSettings'){
      await page.locator('#add-segment').click();
      await page.locator('#segments [name=icon]').selectOption('roll12');
      await page.locator('#add-threshold').click();
      const request=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/app-icons'));
      await page.locator('#thresholds input').fill('7');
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
