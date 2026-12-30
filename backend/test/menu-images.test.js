import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { thumbnail,imageKey } from '../src/menu-images.js';

test('menu thumbnails use bounded WebP dimensions and publication-specific cache keys',async()=>{
  const original=await sharp({create:{width:2400,height:1200,channels:3,background:'#ff8833'}}).png().toBuffer();
  const output=await thumbnail(original),meta=await sharp(output).metadata();
  assert.equal(meta.format,'webp');assert.equal(meta.width,960);assert.equal(meta.height,480);
  assert.ok(output.length<original.length);
  assert.notEqual(imageKey('https://x.selstorage.ru/a','v1'),imageKey('https://x.selstorage.ru/a','v2'));
  assert.equal(imageKey('a','v1'),imageKey('a','v1'));
  await assert.rejects(thumbnail(Buffer.from('not an image')));
});
