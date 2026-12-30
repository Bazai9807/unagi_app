import { createHash } from 'node:crypto';
import { mkdir, readdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { root } from './config.js';
import { rows } from './db.js';

export const imageDirectory=path.join(root,'.data','menu-images');
export const imageKey=(url,version)=>createHash('sha256').update(version+'\n'+url+'\n960-webp-v2').digest('hex')+'.webp';
export async function optimizedImageUrls(menu,origin) {
  let files;try{files=new Set(await readdir(imageDirectory));}catch{files=new Set();}
  return menu.products.map(product=>{
    const key=imageKey(product.image||'',menu.snapshotId);
    return {...product,image:files.has(key)?origin+'/media/menu/'+key:product.image};
  });
}
export async function thumbnail(bytes) {
  return sharp(bytes,{limitInputPixels:40000000}).rotate().resize(960,960,{fit:'inside',withoutEnlargement:true}).webp({quality:84,effort:4}).toBuffer();
}
export async function warmMenuImages(db) {
  await mkdir(imageDirectory,{recursive:true});
  const cached=new Set(await readdir(imageDirectory)),queue=new Map();
  for(const row of await rows(db,"SELECT data FROM records WHERE kind='publishedMenu'")) {
    for(const product of row.data.products||[]) {
      if(!product.image)continue;
      const url=new URL(product.image);
      if(url.protocol!=='https:'||!url.hostname.endsWith('.selstorage.ru')||url.username||url.password||url.port)continue;
      const key=imageKey(url.href,row.data.snapshotId);
      if(!cached.has(key))queue.set(key,url.href);
    }
  }
  const jobs=[...queue];let index=0,completed=0,failed=0,originalBytes=0,optimizedBytes=0;
  await Promise.all([0,1,2].map(async()=>{
    while(index<jobs.length) {
      const [key,url]=jobs[index++];
      try {
        const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
        if(!response.ok)throw Error('Image fetch failed');
        const chunks=[];let total=0;
        for await(const chunk of response.body) {total+=chunk.length;if(total>20*1024*1024){throw Error('Image too large');}chunks.push(chunk);}
        const bytes=await thumbnail(Buffer.concat(chunks));
        const temporary=path.join(imageDirectory,key+'.part');
        await writeFile(temporary,bytes);await rename(temporary,path.join(imageDirectory,key));
        completed++;originalBytes+=total;optimizedBytes+=bytes.length;
      }catch{failed++;}
    }
  }));
  return {completed,failed,originalBytes,optimizedBytes};
}
