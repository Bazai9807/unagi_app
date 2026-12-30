import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateCatalogCart,canAddToCart} from '../src/catalog-cart.js';
const menu={revision:3,data:{products:[{id:'a',name:'A',priceMinor:19999},{id:'mod',priceMinor:100,modifierGroups:[{name:'Choose'}]}]}};
test('catalog quote uses authoritative minor units and never enables live orders',()=>{
 const q=calculateCatalogCart(menu,[['a',3]],3);assert.equal(q.subtotalMinor,59997);assert.equal(q.liveOrdersAvailable,false);assert.equal(q.deliveryFeeMinor,null);assert.equal(q.availabilityChecked,false);
});
test('catalog quote rejects stale publication, missing products, duplicate lines and unresolved modifiers',()=>{
 assert.throws(()=>calculateCatalogCart(menu,[['a',1]],2),/Меню обновилось/);
 assert.throws(()=>calculateCatalogCart(menu,[['foreign',1]],3),/не входит/);
 assert.throws(()=>calculateCatalogCart(menu,[['mod',1]],3),/добавок/);
 assert.throws(()=>calculateCatalogCart(menu,[['a',1],['a',2]],3),/повторяться/);
 assert.equal(canAddToCart({priceMinor:NaN}),false);assert.equal(canAddToCart(menu.data.products[1]),false);
});
test('catalog quote validates modifier counts and adds prices per serving',()=>{
 const group={restrictions:{minQuantity:1,maxQuantity:2},items:[{priceMinor:1500,restrictions:{maxQuantity:1}},{priceMinor:0}]};
 const m={revision:1,data:{products:[{id:'p',priceMinor:10000,modifierGroups:[group]}]}};
 for(const options of [[],[[0,0,2]],[[0,0,1],[0,0,1]],[[0,2,1]],[[0,0,-1]],[[0,1,3]]])
   assert.throws(()=>calculateCatalogCart(m,[['p',1,options]],1));
 assert.equal(calculateCatalogCart(m,[['p',2,[[0,0,1]]]],1).subtotalMinor,23000);
});
