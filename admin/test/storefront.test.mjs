import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';

test('Storefront keeps the cart through a reload and allows removing the last item', async t=>{
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.hostname!=='unagi.test')return route.abort();
    if(path.startsWith('/shop/')){
      const file=path.slice(6)||'index.html';
      const contentType={js:'application/javascript',css:'text/css',html:'text/html',png:'image/png',woff2:'font/woff2'}[file.split('.').at(-1)];
      if(!contentType)return route.abort();
      const body=await readFile(new URL('../../shared/www/'+file,import.meta.url));
      return route.fulfill({body,contentType});
    }
    if(path.endsWith('/published-menu/unagi-1'))return route.fulfill({json:{
      source:'iiko',revision:'test',categories:[['all','Всё меню'],['rolls','Роллы']],
      parents:[{id:'food',name:'Еда',categoryIds:['rolls']}],
      products:[{id:'roll',name:'Ролл',category:'rolls',price:255,available:true,
        canAddToCart:true,image:'unagi-180.png',description:'Состав',modifiers:[]}],
    }});
    if(path.endsWith('/config'))return route.fulfill({json:{brands:[],branches:[]}});
    return route.fulfill({status:401,json:{}});
  });
  const button=page.locator('.add-button[data-id=roll]').first();
  const cart=page.locator('.cart-float');
  await page.goto('https://unagi.test/shop/');
  await button.click();
  await cart.waitFor();
  assert.match(await cart.innerText(),/255/);
  await page.reload();
  await cart.click();
  await page.locator('.basket-head').waitFor();
  assert.match(await page.locator('.basket-row').first().innerText(),/Ролл/);
  await page.reload();
  await cart.click();
  await page.locator('.basket-head').waitFor();
  assert.equal(await page.locator('.basket-row').count(),1);
  await page.locator('[data-action=remove][data-id=roll]').first().click();
  await page.reload();
  await button.waitFor();
  assert.equal(await cart.count(),0);
  assert.deepEqual(errors,[]);
});
