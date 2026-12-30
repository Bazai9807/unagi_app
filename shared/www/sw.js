// Only handle storefront navigation. Prices, availability and checkout always require the server.
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.mode!=='navigate'||request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==location.origin||!['/shop/','/shop/index.html'].includes(url.pathname))return;
  event.respondWith(fetch(request).catch(()=>new Response(
    '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>UNAGI</title><body><main><h1>UNAGI</h1><p>Нет связи с рестораном. Проверьте подключение к интернету.</p><a href="/shop/">Попробовать снова</a></main></body></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}
  )));
});
