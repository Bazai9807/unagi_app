import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMenu } from '../src/menu-publication.js';

test('menu publication preserves variant prices, stable IDs and blocks incomplete checkout',()=>{
  const item={productId:'dish',menuItemId:'item',name:'Pizza',modifierGroups:[{restrictions:{minQuantity:1}}],sizePrices:[
    {sizeId:'small',price:199.5,buttonImageUrl:'https://images.selstorage.ru/a.jpg'},
    {sizeId:'large',price:399}, {sizeId:'broken',price:null}
  ]};
  const payload={itemsGroups:[{id:'pizzas',name:'Pizza',items:[item,{...item,isHidden:true}]}]};
  const menu=normalizeMenu(payload);
  assert.equal(menu.products.length,2);assert.equal(menu.products[0].priceMinor,19950);
  assert.notEqual(menu.products[0].id,menu.products[1].id);
  assert.equal(normalizeMenu(payload).products[0].id,menu.products[0].id);
  assert.equal(menu.products[0].available,false);assert.equal(menu.products[0].modifierGroups.length,1);
  assert.equal(menu.warnings.length,1);
  item.sizePrices[0].buttonImageUrl='https://attacker.invalid/image';
  assert.equal(normalizeMenu(payload).products[0].image,'');
  assert.throws(()=>normalizeMenu({itemsGroups:[]}),/нет видимых/);
});
