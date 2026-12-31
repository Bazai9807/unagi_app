import test from 'node:test';
import assert from 'node:assert/strict';
import {rank} from '../src/for-you.js';
test('frequency counts distinct orders, resolves archive names, skips unknowns',()=>{
 assert.deepEqual(rank({products:[{id:'a',name:'A'},{id:'b',name:'B',productId:'bb'}]},[
 {id:1,name:'A'},{id:1,name:'A'},{id:2,product:'bb'},{id:3,name:' b '},{id:4,name:'other'}
 ]),['b','a']);
});
