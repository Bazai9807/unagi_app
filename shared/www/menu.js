(function (root) {
  root.UnagiMenu = {
    mode: 'loading',
    categories: [['all','Всё меню']],
    async load() {
      try {
        const endpoint=location.hostname==='app.unagi.local'?'/published-menu':'/api/public/unagi/published-menu/unagi-1';
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
        let menu;
        try {
          const response=await fetch(endpoint,{signal:controller.signal,cache:'no-store'});
          if(!response.ok)throw new Error('Menu unavailable');
          menu=await response.json();
        } finally {clearTimeout(timeout);}
        if(menu.source!=='iiko'||!Array.isArray(menu.products)||!Array.isArray(menu.categories))throw new Error('Invalid menu');
        const active=new Set(menu.products.map(p=>p.category));
        root.UnagiMenu.parents=(Array.isArray(menu.parents)?menu.parents:[]).filter(p=>p.categoryIds.some(id=>active.has(id)));
        root.UnagiMenu.coverVideos=Array.isArray(menu.coverVideos)?menu.coverVideos:[];
        root.UnagiMenu.coverConfigured=menu.coverConfigured;
        root.UnagiMenu.coverVideo=menu.coverVideo||null;
        root.UnagiMenu.mode='catalog';root.UnagiMenu.revision=menu.revision;root.UnagiMenu.categories=menu.categories;
        root.UnagiMenu.message='Меню iiko · Корзина для предварительного расчёта. Заказы пока недоступны';
        return menu.products;
      } catch {
        root.UnagiMenu.coverVideos=[];root.UnagiMenu.coverVideo=null;root.UnagiMenu.mode='unavailable';root.UnagiMenu.categories=[['all','Всё меню']];
        root.UnagiMenu.message='Не удалось загрузить опубликованное меню. Проверьте интернет и перезапустите приложение.';
        return [];
      }
    }
  };
})(globalThis);
