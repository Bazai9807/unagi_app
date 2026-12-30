const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../shared/www/domain.js');
test('Welcome is connected before the menu and uses the bundled video',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const root=path.resolve(__dirname,'../shared/www');
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const intro=html.indexOf('src="intro.js"');
  assert.ok(intro>=0&&intro<html.indexOf('src="menu.js"'));
  assert.match(fs.readFileSync(path.join(root,'intro.js'),'utf8'),/unagi-intro\.mp4/);
  assert.ok(fs.statSync(path.join(root,'unagi-intro.mp4')).size>0);
});
const menu = [{id:'a', price:590, available:true}, {id:'b',price:150,available:true},{id:'gone',price:10,available:false}];
test('stale/unavailable items and invalid quantities cannot enter a cart',()=>{
  assert.deepEqual(D.normalizeCart({a:999,b:-1,gone:3,unknown:5},menu),{a:30});
  assert.deepEqual(D.normalizeCart({a:1.5,b:'2'},menu),{b:2});
  assert.deepEqual(D.normalizeCart(null,menu),{});
});
test('Russian phones normalize and malformed ones fail',()=>{
  assert.equal(D.normalizePhone('8 (900) 123-45-67'),'+79001234567');
  assert.equal(D.normalizePhone('+7 900 123 45 67'),'+79001234567');
  for(const input of ['123','+44 900 123 45 67','790012345678','',null]) assert.equal(D.normalizePhone(input),null);
});

test('catalog drafts keep quantities but cannot enter demo checkout or invent delivery fees',()=>{
 const catalog=[{id:'a',price:199.99,available:false,canAddToCart:true,catalogPreview:true}];
 const q=D.totals({a:3},catalog,'delivery');assert.equal(q.subtotal,599.97);assert.equal(q.delivery,0);assert.equal(q.canOrder,false);assert.equal(q.count,3);
 assert.deepEqual(D.normalizeCart({a:3},[{...catalog[0],canAddToCart:false}]),{});
});

test('Vladikavkaz theme tracks sunrise and sunset across seasons',()=>{
  const mode=t=>D.daylightTheme(Date.parse(t+'+03:00'),43.029139,44.646854);
  assert.equal(mode('2026-06-21T04:00'),'dark');
  assert.equal(mode('2026-06-21T05:00'),'light');
  assert.equal(mode('2026-06-21T19:40'),'light');
  assert.equal(mode('2026-06-21T19:50'),'dark');
  assert.equal(mode('2026-12-21T07:00'),'dark');
  assert.equal(mode('2026-12-21T08:00'),'light');
  assert.equal(mode('2026-12-21T16:00'),'light');
  assert.equal(mode('2026-12-21T17:00'),'dark');
});

test('client totals never invent delivery fees or authorize a real order',()=>{for(const mode of [null,'delivery','pickup']){const q=D.totals({a:1},menu,mode);assert.equal(q.delivery,0);assert.equal(q.total,590);assert.equal(q.canOrder,false);}assert.equal(D.totals({},menu,'delivery').total,0);});
