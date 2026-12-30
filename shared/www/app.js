(async function () {

  'use strict';

  const D = UnagiDomain;

  const $ = (selector) => document.querySelector(selector);

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  const money = value => new Intl.NumberFormat('ru-RU').format(value) + ' ₽';

  const isSite=location.hostname!=='app.unagi.local'&&location.protocol==='https:';

  let installPrompt=null;

  let installed=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;

  if(isSite){

    if('serviceWorker' in navigator){

      navigator.serviceWorker.register('/shop/sw.js',{scope:'/shop/'}).catch(()=>{});

    }

    window.addEventListener('beforeinstallprompt',event=>{

      event.preventDefault();

      installPrompt=event;

    });

    window.addEventListener('appinstalled',()=>{

      installed=true;

      installPrompt=null;

      document.querySelector('[data-action="install-site"]')?.remove();

    });

  }

  async function installSite(){

    if(installPrompt){

      const prompt=installPrompt;

      installPrompt=null;

      try{

        await prompt.prompt();

        await prompt.userChoice;

        return;

      }catch{/* Fall back to the browser menu. */}

    }

    const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);

    const yandex=/YaBrowser/.test(navigator.userAgent);

    let steps;

    if(apple){

      steps='Откройте сайт в Safari и нажмите «Поделиться». Выберите «На экран Домой». Если есть переключатель «Открыть как веб-приложение», включите его. Нажмите «Добавить».';

    }else if(yandex){

      steps='В меню Яндекс Браузера выберите «Добавить ярлык на рабочий стол». Если ярлык открывает вкладку, откройте сайт в Chrome и выберите «Установить приложение».';

    }else{

      steps='В меню браузера выберите «Установить приложение» или «Добавить на главный экран» и подтвердите установку. Если такого пункта нет, откройте сайт в Chrome.';

    }

    infoSheet('Установить UNAGI','<p>'+steps+'</p>');

  }

  const paths = {

    install: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',

    delivery: '<circle cx="5" cy="17" r="3"/><circle cx="19" cy="17" r="3"/><path d="M5 17h8l4-7h-5m7 7-3-12h-3M2 7h6v5H2zM5 12v2m3-2h2l2 5"/>',

    pickup: '<path d="M4 8h16l1 13H3L4 8zm4 1V6a4 4 0 0 1 8 0v3"/>',

    menu: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',

    bag: '<path d="M5,7h14l2,14H3Z"/><path d="M8,8V6a4,4 0 0 1 8,0v2"/>',

    user: '<circle cx="12" cy="7" r="4"/><path d="M4,21v-2a8,8 0 0 1 16,0v2"/>',

    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M16,16l5,5"/>',

    pin: '<path d="M20,10c0,6 -8,12 -8,12S4,16 4,10a8,8 0 0 1 16,0Z"/><circle cx="12" cy="10" r="2.5"/>',

    right: '<path d="M9,5l7,7 -7,7"/>', down: '<path d="M5,9l7,7 7,-7"/>',

    arrow: '<path d="M4,12h16m-6,-6l6,6 -6,6"/>', back: '<path d="M20,12H4m6,-6l-6,6 6,6"/>',

    plus: '<path d="M12,5v14M5,12h14"/>', minus: '<path d="M5,12h14"/>',

    check: '<path d="M5,12l4,4L20,5"/>',

    leaf: '<path d="M20,3c-17,-2 -21,16 -10,17C20,21 21,8 20,3ZM5,20L17,7"/>',

    clock: '<circle cx="12" cy="12" r="9"/><path d="M12,7v5l4,2"/>',

    info: '<circle cx="12" cy="12" r="9"/><path d="M12,11v6M12,7v.2"/>',

    receipt: '<path d="M5,3l3,2 4,-2 4,2 3,-2v19l-3,-2 -4,2 -4,-2 -3,2Z"/><path d="M9,9h6M9,13h6M9,17h3"/>',

    card: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2,9h20M6,15h4"/>',

    trash: '<path d="M3,6h18M9,6V3h6v3M6,6l1,15h10l1,-15M10,10v7M14,10v7"/>',

    shield: '<path d="M12,2l9,4v6c0,6 -9,10 -9,10S3,18 3,12V6Z"/><path d="M8,12l3,3 5,-6"/>',

    refresh: '<path d="M20,7V2m0,5h-5M4,17v5m0,-5h5M20,7A9,9 0 0 0 4,6M4,17A9,9 0 0 0 20,18"/>'

  };

  const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.info}</svg>`;

  let storageFailed = false;

  function read(key, fallback) {

    try { const value = localStorage.getItem('unagi.' + key); return value ? JSON.parse(value) : fallback; }

    catch (_) { storageFailed = true; return fallback; }

  }

  function save(key, value) {

    try { localStorage.setItem('unagi.' + key, JSON.stringify(value)); return true; }

    catch (_) { storageFailed = true; toast('Не удалось сохранить данные на устройстве'); return false; }

  }

  const themeKey='theme.unagi-1';

  const themeVars={background:'paper',card:'white',text:'ink',muted:'muted',primary:'accent',onPrimary:'button-text',secondary:'green',price:'price-color'};

  const preference=read('appearance','auto');

  let appearance=['light','dark'].includes(preference)?preference:'auto';

  // UNAGI, Vladikavkaz. Public branch records do not yet include coordinates.

  const resolvedAppearance=()=>appearance==='auto'

    ?D.daylightTheme(Date.now(),43.029139,44.646854):appearance;

  function refreshDaylight(){

    if(!document.hidden&&appearance==='auto'&&document.documentElement.dataset.appearance!==resolvedAppearance())

      applyTheme(brandTheme);

  }

  let brandTheme;

  function applyTheme(theme){

    brandTheme=theme;

    const mode=resolvedAppearance(),dark=mode==='dark';

    if(dark)theme={primary:theme?.primary||'#ea582e',onPrimary:theme?.onPrimary||'#ffffff',

      secondary:'#303034',background:'#161920',card:'#141517',text:'#f7f7f8',muted:'#b6b6bd',price:'#fafafa'};

    const root=document.documentElement;

    for(const [field,variable] of Object.entries(themeVars)){

      const color=theme?.[field];

      if(/^#[a-f0-9]{6}$/i.test(color))root.style.setProperty('--'+variable,color);

      else root.style.removeProperty('--'+variable);

    }

    if(/^#[a-f0-9]{6}$/i.test(theme?.secondary)){

      const [r,g,b]=theme.secondary.slice(1).match(/../g).map(x=>parseInt(x,16));

      root.style.setProperty('--secondary-text',r*.299+g*.587+b*.114>150?'#191919':'#ffffff');

    }

    if(root.dataset.appearance!==mode||!root.dataset.appearanceSent){

      root.dataset.appearanceSent="1";

      root.dataset.appearance=mode;

      if(location.hostname==='app.unagi.local')fetch('/appearance/'+mode).catch(()=>{});

    }

    root.classList.toggle('branded',!!theme);

    document.querySelector('meta[name=theme-color]').content=root.style.getPropertyValue('--paper')||'#f7f5f0';

  }

  applyTheme(read(themeKey,null));

  document.addEventListener('visibilitychange',refreshDaylight);

  window.addEventListener('pageshow',refreshDaylight);

  setInterval(refreshDaylight,30000);

  let products;

  try {

    products=await UnagiMenu.load();

    if(UnagiMenu.mode==='unavailable')throw new Error('Menu unavailable');

  } catch {

    $('#app').innerHTML='<main class="boot-screen"><strong>UNAGI</strong><p role="alert">Не удалось загрузить меню. Проверьте подключение к интернету.</p><a href="">Попробовать снова</a></main>';

    return;

  }

  const storedCart=read('cart',{}),storedPrices=read('cartPrices',{});

  const savedOptions=read('modifiers',null);

  let optionRevision=UnagiMenu.revision;

  let selections=savedOptions?.revision===optionRevision?savedOptions?.items||{}:{};

  function configuredProducts(){

    return products.map(p=>{

      if(!p.modifierGroups?.length)return p;

      const options=selections[p.id],price=configuredPrice(p,options);

      if(price===null)return p;

      const names=options.map(([g,i,n])=>p.modifierGroups[g].items[i].name+(n>1?' × '+n:''));

      return {...p,price:price/100,canAddToCart:true,modifierNames:names.join(', ')};

    });

  }

  let cart = D.normalizeCart(storedCart, configuredProducts());

  try { localStorage.removeItem('unagi.favorites'); } catch {}

  // Legacy values could be automatic defaults. Only restore an explicit choice for this cart.

  const savedMode=read('fulfillment',null)?.choice;

  let fulfillment=Object.keys(cart).length&&['delivery','pickup'].includes(savedMode)?savedMode:null;

  let page = 'menu', category = 'all', search = '', modal = null, lastFocus = null;

  let cutlery = Math.max(0,Math.min(10,parseInt(read('cutlery',1),10)||0));

  let cartQuote=null,quoteBusy=false,cartNotice='',quoteGeneration=0;

  if(UnagiMenu.mode==='catalog'){

    const removed=Object.keys(storedCart||{}).filter(id=>!cart[id]).length;

    const changed=configuredProducts().some(p=>cart[p.id]&&storedPrices?.[p.id]!=null&&storedPrices[p.id]!==p.price);

    cartNotice=(removed?'Из корзины убраны позиции, которые больше нельзя рассчитать: '+removed+'. ':'')+(changed?'Цены в меню изменились. Проверьте обновлённую сумму перед продолжением.':'');

    queueMicrotask(persistCart);

  }

  const summary = () => D.totals(cart, configuredProducts(), fulfillment);

  const meta = p => p.weight == null || !Number.isFinite(Number(p.weight)) ? '' : `${Math.round(Number(p.weight))} ${p.category === 'drinks' ? 'мл' : 'г'}${p.pieces ? ' · ' + p.pieces + ' шт' : ''}`;

  let toastTimer;

  function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 2500); }

  let branches=[],branchId=read('branch.unagi-1',null);

  function availableBranches(){

    return branches.filter(b=>b.acceptingOrders&&(fulfillment?b.modes?.[fulfillment]:b.modes?.pickup||b.modes?.delivery));

  }

  function selectedBranch(){

    const choices=availableBranches();

    return choices.find(b=>b.id===branchId)||(choices.length===1?choices[0]:null);

  }

  function branchLabel(){

    const current=selectedBranch();

    return current?(current.address?.trim()||current.name):'Выбрать точку';

  }

  function branchSheet(){

    const current=selectedBranch();

    infoSheet('Точка заказа',availableBranches().map(b=>

      `<button class="list-button" data-action="select-branch" data-id="${esc(b.id)}" aria-pressed="${current?.id===b.id}">${icon('pin')}<span>${esc(b.address?.trim()||b.name)}</span>${current?.id===b.id?'✓':''}</button>`

    ).join(''));

  }

  let configLoading=false;

  async function loadBranches(){

    if(configLoading||document.hidden)return;

    configLoading=true;

    try{

      const response=await fetch(location.hostname==='app.unagi.local'?'/branch-config':'/api/public/unagi/config',{cache:'no-store',signal:AbortSignal.timeout(12000)});

      if(!response.ok)return;

      const config=await response.json();

      const brand=config.brands?.find(b=>b.id==='unagi-1');

      if(brand){

        const theme=brand.theme?Object.fromEntries(Object.keys(themeVars).map(k=>[k,brand.theme[k]])):null;

        applyTheme(theme);

        if(JSON.stringify(theme)!==JSON.stringify(read(themeKey,null)))save(themeKey,theme);

      }

      const previous=JSON.stringify(branches);

      branches=config.branches.filter(b=>b.brandId==='unagi-1');

      if(previous===JSON.stringify(branches))return;

      const bar=$('.topbar');

      if(bar&&page==='menu')bar.outerHTML=header();

      if(page==='cart'&&fulfillment==='pickup')render();

    }catch{ /* Keep the last published palette offline. */ }

    finally{configLoading=false;}

  }

  function header() {

    const action=page==='menu'

      ? `<button class="round profile-link" data-action="nav" data-page="profile" aria-label="Профиль">${icon('user')}</button>`

      : page==='orders' ? `<button class="round" data-action="history-back" aria-label="Назад">${icon('back')}</button>`

      : `<button class="round" data-action="to-menu" aria-label="Вернуться в меню">${icon('back')}</button>`;

    const locationButton=page==='menu'&&availableBranches().length

      ? `<button class="branch-link" data-action="branches" aria-label="Точка заказа: ${esc(branchLabel())}">${icon('pin')}<span>${esc(branchLabel())}</span>${icon('down')}</button>`:'';

    return `<header class="topbar"><div class="brand"><img src="unagi-logo.png" alt="UNAGI"></div>${locationButton}${action}</header>`;

  }

  function floatingCart() { const s = summary(); return s.count && ['menu','profile','orders'].includes(page) ? `<button class="cart-float" aria-live="polite" data-action="nav" data-page="cart"><span>${icon('bag')}Корзина <b>${s.count}</b></span><strong>${money(s.subtotal)}</strong></button>` : ''; }

  function stepper(id) { return `<div class="stepper"><button data-action="remove" data-id="${id}" aria-label="Уменьшить количество ${esc(products.find(p=>p.id===id)?.name)}">${icon('minus')}</button><output aria-live="polite">${cart[id]}</output><button data-action="add" data-id="${id}" aria-label="Увеличить количество ${esc(products.find(p=>p.id===id)?.name)}" ${cart[id] >= D.RULES.maxQuantity ? 'disabled' : ''}>${icon('plus')}</button></div>`; }

  function soundIcon(on){return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4Z"/>${on?'<path d="M15 8c3 2 3 6 0 8m3-11c5 4 5 10 0 14"/>':'<path d="m16 9 5 6m0-6-5 6"/>'}</svg>`;}

  let videoSoundEnabled=true;

  const videoTimers=new WeakMap(),visibleVideos=new Map();

  function revealVideoControls(frame){

    frame.classList.remove('controls-hidden');clearTimeout(videoTimers.get(frame));

    if(!frame.querySelector('video').paused)videoTimers.set(frame,setTimeout(()=>frame.classList.add('controls-hidden'),2000));

  }

  function setVideoMuted(video,muted){

    video.muted=muted;const button=video.closest('.video-frame').querySelector('.video-sound');

    button.innerHTML=soundIcon(!muted);button.setAttribute('aria-label',muted?'Включить звук':'Выключить звук');button.setAttribute('aria-pressed',String(!muted));

  }

  document.addEventListener('click',async e=>{

    const frame=e.target.closest('.video-frame');if(!frame)return;

    const video=frame.querySelector('video'),button=e.target.closest('[data-video-control]');

    revealVideoControls(frame);if(!button){if(video.paused){delete video.dataset.userPaused;try{await video.play();}catch{frame.querySelector('.video-error').textContent='Не удалось загрузить видео. Коснитесь ещё раз.';}}return;}

    if(button.dataset.videoControl==='sound'){videoSoundEnabled=video.muted;setVideoMuted(video,!videoSoundEnabled);}

    else if(video.paused){delete video.dataset.userPaused;try{frame.querySelector('.video-error').textContent='';await video.play();}catch{frame.querySelector('.video-error').textContent='Не удалось загрузить видео. Нажмите ещё раз.';}}

    else {video.dataset.userPaused='true';video.pause();}

    revealVideoControls(frame);

  });

  document.addEventListener('focusin',e=>{const frame=e.target.closest('.video-frame');if(frame)revealVideoControls(frame);});

  for(const event of ['playing','pause'])document.addEventListener(event,e=>{

    if(!e.target.matches('.menu-video'))return;

    if(event==='playing'){

      const video=e.target;

      const reveal=()=>video.closest('.sheet-video')?.classList.add('has-frame');

      if(video.requestVideoFrameCallback)video.requestVideoFrameCallback(reveal);

      else requestAnimationFrame(reveal);

    }

    const frame=e.target.closest('.video-frame');revealVideoControls(frame);

  },true);

  function selectVisibleVideo(){

    let best=null,score=0;

    for(const [video,entry]of visibleVideos){

      if(!video.isConnected){visibleVideos.delete(video);continue;}

      const vertical=entry.intersectionRect.height/Math.max(1,Math.min(entry.boundingClientRect.height,entry.rootBounds?.height||innerHeight));

      const horizontal=entry.intersectionRect.width/Math.max(1,entry.boundingClientRect.width);

      const coverage=horizontal>=0.65?vertical*horizontal:0;

      if(coverage>=0.55&&coverage>score){best=video;score=coverage;}

    }

    const opening=document.querySelector('.product-sheet.is-opening .menu-video');

    if(opening)best=opening;

    if(document.hidden||(modal&&best&&!best.closest('.sheet')))best=null;

    for(const video of document.querySelectorAll('.menu-video')){

      if(video!==best){video.pause();continue;}

      if(video.paused&&!video.dataset.userPaused&&!video.dataset.starting){

        video.dataset.starting='true';setVideoMuted(video,!videoSoundEnabled);

        video.play().catch(async error=>{

          if(error.name!=='NotAllowedError'){revealVideoControls(video.closest('.video-frame'));return;}

          if(!video.isConnected||document.hidden||(modal&&!video.closest('.sheet'))||(!video.closest(".is-opening")&&!visibleVideos.get(video)?.isIntersecting))return;

          setVideoMuted(video,true);try{await video.play();}catch{revealVideoControls(video.closest('.video-frame'));}

        }).finally(()=>{delete video.dataset.starting;});

      }

    }

  }

  const videoObserver=new IntersectionObserver(entries=>{

    for(const entry of entries){visibleVideos.set(entry.target,entry);if(!entry.isIntersecting)delete entry.target.dataset.userPaused;}

    selectVisibleVideo();

  },{threshold:Array.from({length:21},(_,i)=>i/20),rootMargin:'0px 0px -80px 0px'});

  function observeVideos(){syncCover();visibleVideos.clear();videoObserver.disconnect();document.querySelectorAll('.menu-video').forEach(v=>videoObserver.observe(v));}

  document.addEventListener('play',e=>{if(e.target.tagName==='VIDEO'&&!e.target.closest('#launch-intro'))document.querySelectorAll('#app video,#modal-root video').forEach(v=>{if(v!==e.target)v.pause();});},true);

  document.addEventListener('visibilitychange',selectVisibleVideo);



  function firstFrame(p){return p.video?.replace(/\.mp4$/i,'.jpg');}

  function productVideo(p){return `<div class="video-frame sheet-video"><img class="first-frame" alt="" src="${esc(firstFrame(p))}"><video class="menu-video" loop playsinline preload="auto" poster="${esc(firstFrame(p))}" src="${esc(p.video)}" aria-label="Видео: ${esc(p.name)}"></video><button class="video-sound" data-video-control="sound" aria-label="${videoSoundEnabled?'Выключить звук':'Включить звук'}" aria-pressed="${videoSoundEnabled}">${soundIcon(videoSoundEnabled)}</button><span class="video-error" role="status"></span></div>`;}

  function productCard(p) { return `<article class="product">${p.video?`<img loading="lazy" class="frame-cache" alt="" src="${esc(firstFrame(p))}">`: ''}<button class="product-image" data-action="product" data-id="${p.id}" aria-label="Подробнее: ${esc(p.name)}">${(p.image?`<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" decoding="async" class="menu-photo">`:UnagiArt(p.art))}${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}</button><div class="product-info"><button class="product-title" data-action="product" data-id="${p.id}">${esc(p.name)}</button><div class="product-meta">${meta(p)}</div><div class="buy-row ${cart[p.id] ? 'has-count' : ''}"><span class="price">${money(p.price)}</span>${(p.viewOnly&&!p.canAddToCart) ? `<button class="view-dish" data-action="product" data-id="${p.id}" aria-label="Подробнее: ${esc(p.name)}">${icon('right')}</button>` : cart[p.id] ? stepper(p.id) : `<button class="add-button" data-action="add" data-id="${p.id}" aria-label="Добавить ${esc(p.name)}">${icon('plus')}</button>`}</div></div></article>`; }

  function visibleProducts() { return products.filter(p => (!search || (p.name + ' ' + (p.ingredients||'')).toLocaleLowerCase('ru').includes(search.toLocaleLowerCase('ru')))); }

  let parentId='all';

  function menuParents(){

    return UnagiMenu.parents||[];

  }

  function menuGroups(){

    const groups=UnagiMenu.categories.filter(([id])=>id!=='all').map(([id,name])=>({id,name,items:products.filter(p=>p.category===id)})).filter(g=>g.items.length);

    const known=new Set(groups.flatMap(g=>g.items.map(p=>p.id))),remaining=products.filter(p=>!known.has(p.id));

    if(remaining.length)groups.push({id:'other',name:'Меню',items:remaining});

    const parents=menuParents(),selected=parents.find(p=>p.id===parentId)||parents[0];

    parentId=selected?.id||'all';

    if(!selected?.categoryIds)return groups;

    const allowed=new Set(selected.categoryIds);

    return groups.filter(g=>allowed.has(g.id));

  }

  function productGrid() {

    const list=visibleProducts();

    if(!list.length)return empty('search','Ничего не нашлось','Попробуйте другое название или ингредиент.','Сбросить поиск','reset-search');

    if(page!=='menu'||search)return `<div class="grid storefront-grid">${list.map(productCard).join('')}</div>`;

    return menuGroups().map(g=>{

      return `<section class="store-section" id="section-${esc(g.id)}" data-section="${esc(g.id)}" aria-label="${esc(g.name)}"><div class="store-section-head"><h2>${esc(g.name)}</h2></div><div class="grid storefront-grid">${g.items.map(productCard).join('')}</div></section>`;

    }).join('');

  }

  function empty(symbol, title, description, button, action = 'to-menu') { return `<div class="empty"><div class="empty-symbol">${icon(symbol)}</div><h2>${title}</h2><p>${description}</p><button class="primary" data-action="${action}">${button}</button></div>`; }

  // Local preview only, until an administrator configures the first cover.

  let previewEnded=false,coverIndex=0;

  function covers(){

    if(UnagiMenu.coverVideos?.length)return UnagiMenu.coverVideos;

    if(UnagiMenu.coverVideo)return [{video:UnagiMenu.coverVideo,title:''}];

    if(previewEnded||UnagiMenu.coverConfigured)return [];

    return products.filter(p=>p.video).map(p=>({video:p.video,title:p.name,productId:p.id}));

  }

  function coverContent(items){

    const {video,title,productId}=items[coverIndex];

    return `<img class="cover-poster" src="${esc(firstFrame({video}))}" alt="" aria-hidden="true">

      <video class="cover-film" muted loop playsinline disablepictureinpicture preload="auto" poster="${esc(firstFrame({video}))}" src="${esc(video)}" aria-hidden="true"></video>

      ${productId&&products.some(p=>p.id===productId)?`<button class="cover-product-link" data-action="product" data-id="${esc(productId)}" aria-label="Открыть блюдо ${esc(title||products.find(p=>p.id===productId).name)}"></button>`:''}

      <div class="cover-caption" aria-live="polite">

        ${title?`<h1>${esc(title)}</h1>`:''}

        ${items.length>1?`<div class="cover-dots">${items.map((_,i)=>`<button data-index="${i}" aria-label="Видео ${i+1}" aria-pressed="${i===coverIndex}"></button>`).join('')}</div>`:''}

      </div>`;

  }

  function menuIntro(){

    const items=covers();

    if(!items.length)return `${header()}<div class="store-intro"><div><h1>Что попробуем?</h1><p>${products.length} позиций</p></div></div>`;

    coverIndex%=items.length;

    return `<section class="menu-cover">${header()}<div class="cover-slide">${coverContent(items)}</div></section>`;

  }

  function slideCover(step){

    const items=covers(),slide=$('.cover-slide');

    if(!slide||items.length<2||!step)return;

    coverIndex=(coverIndex+step+items.length)%items.length;

    const film=slide.querySelector('video');

    film.pause();

    const next=document.createElement('div');

    next.className='cover-slide';

    next.innerHTML=coverContent(items);

    slide.replaceWith(next);

    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){

      const offset=step>0?100:-100;

      next.querySelector('video').animate([{transform:`translateX(${offset}%)`},{transform:'none'}],{duration:280,easing:'ease-out'});

      next.before(film);

      film.className='cover-film cover-outgoing';

      film.animate([{transform:'none'},{transform:`translateX(${-offset}%)`}],{duration:280,easing:'ease-out'}).finished.then(()=>film.remove(),()=>film.remove());

    }

    watchCover();

  }

  let coverVisible=false;

  let coverSwipeUntil=0;

  function syncCover(){

    const film=$('.cover-slide .cover-film');

    if(!film)return;

    film.muted=true;

    if(document.hidden||modal||!coverVisible||document.querySelector('#launch-intro'))film.pause();

    else if(film.paused)film.play().catch(()=>{});

  }

  const coverObserver=new IntersectionObserver(entries=>{

    for(const entry of entries)if(entry.target.isConnected){

      coverVisible=entry.isIntersecting&&entry.intersectionRatio>.01;syncCover();

    }

  },{threshold:[0,.01]});

  document.addEventListener('visibilitychange',syncCover);

  document.addEventListener('launch-ready',syncCover);

  function watchCover(){

    coverObserver.disconnect();

    const film=$('.cover-slide .cover-film');if(!film)return;

    film.muted=true;

    const cover=film.closest('.menu-cover');

    const poster=cover.querySelector('.cover-poster');

    poster.onerror=()=>poster.remove();

    film.addEventListener('playing',()=>film.classList.add('is-playing'),{once:true});

    const onError=()=>{

      if(!film.isConnected||!film.closest('.cover-slide'))return;

      UnagiMenu.coverVideos=covers().filter(item=>item.video!==film.getAttribute('src'));

      previewEnded=true;UnagiMenu.coverVideo=null;

      cover.outerHTML=menuIntro();watchCover();

    };

    if(film.error){onError();return;}

    film.addEventListener('error',onError,{once:true});

    let start=null;

    cover.ontouchstart=e=>{

      const target=e.target.closest('button');

      start=e.touches.length===1&&(!target||target.classList.contains('cover-product-link'))

        ?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;

    };

    cover.ontouchcancel=()=>{start=null;};

    cover.ontouchend=e=>{

      if(!start)return;

      const t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;

      start=null;

      if(Math.abs(dx)>32&&Math.abs(dx)>Math.abs(dy)*1.3){coverSwipeUntil=Date.now()+450;slideCover(dx>0?-1:1);}

    };

    cover.querySelectorAll('.cover-dots button').forEach(b=>b.onclick=()=>slideCover(Number(b.dataset.index)-coverIndex));

    const active=cover.querySelector('.cover-dots [aria-pressed=true]');

    if(active)active.parentElement.scrollLeft=active.offsetLeft-active.parentElement.clientWidth/2+active.offsetWidth/2;

    coverVisible=cover.getBoundingClientRect().bottom>0;

    coverObserver.observe(cover);syncCover();

  }

  function categoryButtons(){

    const groups=menuGroups();

    const items=menuParents().length?groups:[{id:'all',name:'Витрина'},...groups];

    if(!items.some(g=>g.id===category))category=items[0]?.id||'all';

    return `<button class="rail-prev" data-action="rail-prev" aria-label="Предыдущие категории">${icon('back')}</button>

      ${items.map(g=>`<button class="chip ${category===g.id?'active':''}" data-action="category" data-id="${esc(g.id)}" aria-pressed="${category===g.id}">${esc(g.name)}</button>`).join('')}

      <button class="rail-next" data-action="rail-next" aria-label="Следующие категории">${icon('arrow')}</button>`;

  }

  function menuPage(){

    const children=categoryButtons(),parents=menuParents();

    const tabs=parents.length?`<nav class="parent-tabs" aria-label="Разделы меню">

      ${parents.map(p=>`<button data-action="parent" data-id="${esc(p.id)}" aria-pressed="${p.id===parentId}">${esc(p.name)}</button>`).join('')}

    </nav>`:'';

    return `${menuIntro()}<label class="search store-search">${icon('search')}<input id="search" type="search" placeholder="Найти любимое блюдо" value="${esc(search)}" aria-label="Поиск по меню"></label>

      ${tabs}<nav class="categories store-categories" aria-label="Категории меню">${children}</nav>

      <div id="product-grid" class="storefront" aria-label="Блюда">${productGrid()}</div>

      <div id="active-order"></div>`;

  }

  function centerParent(behavior){

    const tabs=$('.parent-tabs'),current=tabs?.querySelector('[aria-pressed=true]');

    if(current)tabs.scrollTo({left:current.offsetLeft+(current.offsetWidth-tabs.clientWidth)/2,behavior});

  }

  function nativeMenuScroll(){return $('.menu-scroll');}

  function menuBoundary(){

    const rail=$('.parent-tabs')||$('.store-categories'),field=$('.store-search');

    if(!rail||!field)return 0;
    if($('.parent-tabs')&&matchMedia('(max-width:760px), (pointer:coarse)').matches){
      let top=0,node=field;
      while(node){top+=node.offsetTop;node=node.offsetParent;}
      return Math.max(0,top-(parseFloat(getComputedStyle(field).top)||0));
    }
    const inset=parseFloat(getComputedStyle(rail).top)||0;

    return Math.max(0,scrollY+field.getBoundingClientRect().bottom+(parseFloat(getComputedStyle(field).marginBottom)||0)+(parseFloat(getComputedStyle(rail).marginTop)||0)-inset);

  }

  function sizeNativeMenu(){

    const scroller=nativeMenuScroll();if(!scroller)return;

    const top=scroller.getBoundingClientRect().top+scrollY-menuBoundary();

    scroller.style.height=Math.max(160,innerHeight-top)+'px';

  }

  function mountNativeMenu(){

    if(page!=='menu'||search||!matchMedia('(pointer:coarse)').matches)return;

    const grid=$('#product-grid');if(!grid)return;

    let scroller=nativeMenuScroll();

    if(!scroller){

      scroller=document.createElement('div');scroller.className='menu-scroll';

      scroller.setAttribute('aria-label','Список блюд');

      grid.before(scroller);scroller.append(grid);

      scroller.addEventListener('scroll',trackCategory,{passive:true});

      scroller.addEventListener('touchstart',()=>{

        // A scrolled list must not have a blocking touchmove listener. At its

        // top, reserve only the next downward gesture for opening the cover.

        scroller.removeEventListener('touchmove',moveMenuGesture);

        if(scroller.scrollTop<=1||scrollY<menuBoundary()-1)

          scroller.addEventListener('touchmove',moveMenuGesture,{passive:false});

      },{passive:true});

    }

    for(const surface of document.querySelectorAll('.menu-cover,.store-search,.parent-tabs,.store-categories')){

      surface.removeEventListener('touchmove',moveMenuGesture);

      surface.addEventListener('touchmove',moveMenuGesture,{passive:false});

    }

    sizeNativeMenu();

  }

  // Keep the search anchored while the keyboard resizes the viewport in either direction.
  function alignMenuSearch(){
    const field=$('.store-search');
    if(!field?.classList.contains('search-anchored')||page!=='menu'||modal)return;
    const inset=parseFloat(getComputedStyle(field).top)||0;
    const delta=field.getBoundingClientRect().top-inset-(window.visualViewport?.offsetTop||0);
    if(Math.abs(delta)>.5)window.scrollTo({top:scrollY+delta,behavior:'instant'});
  }
  function anchorMenuSearch(){
    if(!matchMedia('(pointer:coarse)').matches||page!=='menu')return;
    stopMenuReveal();menuReveal=null;
    nativeMenuScroll()?.scrollTo({top:0,behavior:'instant'});
    $('.store-search')?.classList.add('search-anchored');
    alignMenuSearch();
    requestAnimationFrame(alignMenuSearch);
  }
  document.addEventListener('focusin',event=>{if(event.target.id==='search')anchorMenuSearch();});
  // A second tap after keyboard dismissal does not fire focusin.
  document.addEventListener('click',event=>{
    if(event.target.id==='search')anchorMenuSearch();
  });
  window.addEventListener('resize',()=>{sizeNativeMenu();alignMenuSearch();});
  window.visualViewport?.addEventListener('resize',alignMenuSearch);
  window.visualViewport?.addEventListener('scroll',alignMenuSearch);


  let parentTransition;

  const parentPositions=new Map();

  function selectParent(id,animate=true,preserveDepth=false){
    if(id===parentId||!menuParents().some(p=>p.id===id))return;
    stopMenuReveal();menuReveal=null;
    parentTransition?.cancel();
    parentTransition=null;
    const list=menuParents(),index=list.findIndex(p=>p.id===id);
    if(index<0||!$('.parent-tabs'))return;
    const previous=list.findIndex(p=>p.id===parentId);
    const rail=$('.store-categories'),grid=$('#product-grid');
    const scroll=window.scrollY,key=JSON.stringify([branchId,parentId]);
    const scroller=nativeMenuScroll();
    const listScroll=scroller?.scrollTop||0;
    // Cover position belongs to the page. Only dish depth belongs to a parent.
    parentPositions.set(key,{depth:scroller?listScroll:scroll,category,left:rail.scrollLeft});
    const saved=parentPositions.get(JSON.stringify([branchId,id]));
    parentId=id;
    category=saved?.category||'all';
    search='';
    $('#search').value='';
    document.querySelectorAll('.parent-tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===id)));
    centerParent(scrollBehavior());
    rail.innerHTML=categoryButtons();
    rail.scrollLeft=saved?.left||0;
    grid.innerHTML=productGrid();
    observeVideos();
    // Keep the search and both category rails outside the dish animation.
    // New parents inherit the current depth; shorter lists clamp at their end.
    const target=scroller?scroll:(preserveDepth?scroll:(saved?.depth??scroll));
    window.scrollTo({top:target,behavior:'instant'});
    scroller?.scrollTo({top:preserveDepth?listScroll:(saved?.depth??listScroll),behavior:'instant'});
    trackCategory();
    if(animate&&index!==previous&&scrollBehavior()==='smooth'&&grid.animate){
      const motion=parentTransition=grid.animate([{opacity:.55,transform:'translateX('+(index>previous?26:-26)+'px)'},{opacity:1,transform:'none'}],{duration:420,easing:'cubic-bezier(.22,.75,.25,1)'});
      motion.onfinish=()=>{if(parentTransition===motion)parentTransition=null;};
    }
  }
  // Only the cover and horizontal rails use custom motion. Dish scrolling and

  // momentum stay in the native overflow scroller, isolated by overscroll contain.

  let menuReveal=null,menuRevealFrame=0;

  const menuMoveEvents=new WeakSet();

  const stopMenuReveal=()=>{cancelAnimationFrame(menuRevealFrame);menuRevealFrame=0;};

  document.addEventListener('touchstart',event=>{

    stopMenuReveal();menuReveal=null;

    if(page!=='menu'||modal||search||event.touches.length!==1||!matchMedia('(pointer:coarse)').matches)return;

    if(event.target.closest('input:not(#search),textarea,#active-order'))return;

    const rail=$('.parent-tabs')||$('.store-categories'),searchBox=$('.store-search');

    if(!rail||!searchBox)return;

    const boundary=menuBoundary();

    const t=event.touches[0];

    menuReveal={x:t.clientX,y:t.clientY,start:window.scrollY,boundary,nativeScroller:event.target.closest('.menu-scroll'),nativeTop:nativeMenuScroll()?.scrollTop||0,fromSearch:!!event.target.closest('.store-search'),rail:event.target.closest('.parent-tabs,.store-categories'),samples:[{y:t.clientY,x:t.clientX,time:performance.now()}],dy:0,active:false};

  },{passive:true});

  function moveMenuGesture(event){

    if(menuMoveEvents.has(event))return;menuMoveEvents.add(event);

    const g=menuReveal;if(!g)return;

    if(event.touches.length!==1||page!=='menu'||modal){menuReveal=null;return;}

    const t=event.touches[0],dx=t.clientX-g.x,dy=g.y-t.clientY;

    if(!g.active){

      if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;

      g.horizontal=Math.abs(dx)>Math.abs(dy);

      if(g.horizontal&&!g.rail){menuReveal=null;return;}

      // The compositor owns all dish scrolling and its momentum. Only a new

      // downward gesture that STARTS at the top may reveal the cover.

      if(!g.horizontal&&g.nativeScroller&&g.start>=g.boundary-1&&(g.nativeTop>1||dy>0)){

        menuReveal=null;return;

      }

      g.active=true;

      if(g.horizontal){g.start=g.rail.scrollLeft;g.min=0;g.max=g.rail.scrollWidth-g.rail.clientWidth;}

      else{

        g.cover=true;

        const scroller=nativeMenuScroll();

        if(scroller)scroller.scrollTo({top:scroller.scrollTop,behavior:'instant'});

        g.min=g.cover?0:g.boundary;

        g.max=g.cover?Math.max(g.start,g.boundary):Math.max(g.boundary,document.documentElement.scrollHeight-innerHeight);

      }

    }

    if(event.cancelable&&event.currentTarget!==document)event.preventDefault();

    g.dy=g.horizontal?-dx:dy;

    const now=performance.now();

    g.samples.push({y:t.clientY,x:t.clientX,time:now});

    while(g.samples.length>2&&g.samples[0].time<now-80)g.samples.shift();

    g.target=Math.max(g.min,Math.min(g.max,g.start+(g.horizontal?-dx*.85:dy)));

    if(!menuRevealFrame){

      let previous=performance.now(),position=g.horizontal?g.rail.scrollLeft:window.scrollY;

      const follow=now=>{

        if(menuReveal!==g||!g.active){menuRevealFrame=0;return;}

        // Smooth sparse touch samples at the display cadence without doing layout

        // work for every input event. Keep the fractional position between frames.

        position+=(g.target-position)*(1-Math.exp(-(now-previous)/12));previous=now;

        if(Math.abs(g.target-position)<.1)position=g.target;

        if(g.horizontal)g.rail.scrollLeft=position;else window.scrollTo({top:position,behavior:'instant'});

        menuRevealFrame=requestAnimationFrame(follow);

      };

      menuRevealFrame=requestAnimationFrame(follow);

    }

  }

  document.addEventListener('touchmove',moveMenuGesture,{passive:true});

  document.addEventListener('touchend',()=>{

    const g=menuReveal;menuReveal=null;stopMenuReveal();if(!g?.active)return;

    const start=g.horizontal?g.rail.scrollLeft:window.scrollY;

    if((g.rail||g.fromSearch)&&Math.abs(g.dy)>8)railClickBlockedUntil=performance.now()+350;

    const began=performance.now();

    const first=g.samples[0],last=g.samples[g.samples.length-1];

    const cap=1.1,tau=180;

    const velocity=began-last.time<80&&last.time>first.time?Math.max(-cap,Math.min(cap,((g.horizontal?first.x-last.x:first.y-last.y)/(last.time-first.time))*(g.horizontal?.65:1))):0;

    const target=Math.abs(g.dy)<12?g.start:(g.dy>0?g.boundary:0);

    if(page!=='menu'||modal)return;

    if(g.cover?Math.abs(target-start)<1:Math.abs(velocity)<.02)return;

    const step=now=>{

      if(page!=='menu'||modal){stopMenuReveal();return;}

      const elapsed=now-began,decay=Math.exp(-elapsed/tau);

      const raw=g.cover?start+(target-start)*Math.min(1,elapsed/220):start+velocity*tau*(1-decay);

      const top=Math.max(g.min,Math.min(g.max,raw));

      if(g.horizontal)g.rail.scrollLeft=top;else window.scrollTo({top,behavior:'instant'});

      const finished=g.cover?elapsed>=220:top!==raw||Math.abs(velocity*decay)<.02;

      if(!finished)menuRevealFrame=requestAnimationFrame(step);

      else{

        menuRevealFrame=0;

        if(g.cover&&target===0)nativeMenuScroll()?.scrollTo({top:0,behavior:'instant'});

      }

    };

    menuRevealFrame=requestAnimationFrame(step);

  },{passive:true});

  document.addEventListener('touchcancel',()=>{menuReveal=null;stopMenuReveal();},{passive:true});

  let railClickBlockedUntil=0;

  document.addEventListener('click',event=>{

    if(performance.now()<railClickBlockedUntil&&event.target.closest('.parent-tabs,.store-categories,.store-search')){event.preventDefault();event.stopImmediatePropagation();}

  },true);

  let parentSwipe=null,parentSwipeSettling=false,parentSwipeClickUntil=0;
  function clearParentSwipe(g){
    g.preview?.remove();g.previewRail?.remove();
    g.scroller.style.transform='';g.rail.style.transform='';
    g.scroller.style.willChange='';g.rail.style.willChange='';
    parentSwipeSettling=false;
  }
  function previewParent(g,direction){
    g.preview?.remove();g.previewRail?.remove();g.preview=null;g.previewRail=null;
    const parents=menuParents(),next=parents[parents.findIndex(p=>p.id===parentId)+direction];
    g.direction=direction;g.target=next;
    if(!next)return;
    const saved=parentPositions.get(JSON.stringify([branchId,next.id]));
    const oldParent=parentId,oldCategory=category;
    let buttons,cards;
    try{
      parentId=next.id;category=saved?.category||'all';
      buttons=categoryButtons();cards=productGrid().replace(/ id="section-[^"]*"/g,'');
    }finally{parentId=oldParent;category=oldCategory;}
    const area=$('.store-page'),rect=g.scroller.getBoundingClientRect(),railRect=g.rail.getBoundingClientRect();
    const preview=document.createElement('div');preview.className='menu-scroll menu-swipe-preview';
    preview.setAttribute('aria-hidden','true');preview.inert=true;
    preview.style.cssText=`top:${rect.top}px;left:${rect.left}px;width:${rect.width}px;height:${rect.height}px`;
    preview.innerHTML=`<div class="storefront">${cards}</div>`;
    const previewRail=document.createElement('nav');previewRail.className='categories store-categories menu-swipe-preview-rail';
    previewRail.setAttribute('aria-hidden','true');previewRail.inert=true;
    previewRail.style.cssText=`top:${railRect.top}px;left:${railRect.left}px;width:${railRect.width}px;height:${railRect.height}px`;
    previewRail.innerHTML=buttons;
    area.append(preview,previewRail);g.preview=preview;g.previewRail=previewRail;
    // Both offsets require a mounted scroll box. Shorter lists clamp naturally.
    preview.scrollTop=g.scroller.scrollTop;
    previewRail.scrollLeft=saved?.left||0;
  }
  function moveParentSwipe(event){
    const g=parentSwipe;if(!g||event.touches.length!==1||page!=='menu'||modal)return;
    const t=event.touches[0],dx=t.clientX-g.x,dy=t.clientY-g.y;
    if(!g.active){
      if(Math.max(Math.abs(dx),Math.abs(dy))<8)return;
      if(Math.abs(dx)<Math.abs(dy)*1.15){parentSwipe=null;document.removeEventListener('touchmove',moveParentSwipe);return;}
      g.active=true;g.scroller.style.willChange='transform';g.rail.style.willChange='transform';
    }
    if(event.cancelable)event.preventDefault();
    const direction=dx<0?1:-1;
    if(direction!==g.direction)previewParent(g,direction);
    g.dx=g.target?Math.max(-g.width,Math.min(g.width,dx)):dx*.18;
    const x=`translate3d(${g.dx}px,0,0)`;
    g.scroller.style.transform=x;g.rail.style.transform=x;
    if(g.preview){
      const next=`translate3d(${g.dx+g.direction*g.width}px,0,0)`;
      g.preview.style.transform=next;g.previewRail.style.transform=next;
    }
    const now=performance.now();g.samples.push({x:t.clientX,time:now});
    while(g.samples.length>2&&g.samples[0].time<now-100)g.samples.shift();
  }
  function finishParentSwipe(g,commit){
    parentSwipeSettling=true;
    const end=commit?(g.direction===1?-g.width:g.width):0;
    const nextEnd=end+g.direction*g.width;
    const duration=scrollBehavior()==='instant'?0:Math.min(260,160+Math.abs(end-g.dx)*.12);
    const animate=(node,from,to)=>node?.animate([{transform:`translate3d(${from}px,0,0)`},{transform:`translate3d(${to}px,0,0)`}],
      {duration,easing:'cubic-bezier(.22,.75,.25,1)',fill:'forwards'});
    const animations=[animate(g.scroller,g.dx,end),animate(g.rail,g.dx,end),
      animate(g.preview,g.dx+g.direction*g.width,nextEnd),animate(g.previewRail,g.dx+g.direction*g.width,nextEnd)].filter(Boolean);
    Promise.all(animations.map(a=>a.finished.catch(()=>{}))).then(()=>{
      clearParentSwipe(g);animations.forEach(a=>a.cancel());
      if(commit&&page==='menu'&&!modal)selectParent(g.target.id,false,true);
    });
  }
  document.addEventListener('touchstart',event=>{
    if(parentSwipeSettling||page!=='menu'||modal||search||event.touches.length!==1||!$('.parent-tabs'))return;
    if(event.target.closest('.menu-cover,.parent-tabs,.store-categories,#active-order,input,textarea'))return;
    const scroller=nativeMenuScroll(),rail=$('.store-categories');if(!scroller||!rail)return;
    const t=event.touches[0];parentSwipe={x:t.clientX,y:t.clientY,dx:0,width:scroller.getBoundingClientRect().width,
      scroller,rail,preview:null,previewRail:null,direction:0,target:null,active:false,samples:[{x:t.clientX,time:performance.now()}]};
    document.addEventListener('touchmove',moveParentSwipe,{passive:false});
  },{passive:true});
  document.addEventListener('touchend',event=>{
    document.removeEventListener('touchmove',moveParentSwipe);
    const g=parentSwipe;parentSwipe=null;
    if(!g?.active)return;
    parentSwipeClickUntil=performance.now()+360;
    const last=event.changedTouches[0],firstSample=g.samples[0],lastSample=g.samples[g.samples.length-1];
    const velocity=lastSample.time>firstSample.time?(lastSample.x-firstSample.x)/(lastSample.time-firstSample.time):0;
    const commit=!!g.target&&page==='menu'&&!modal&&
      (Math.abs(g.dx)>g.width*.28||Math.abs(velocity)>.45&&Math.abs(g.dx)>45)&&
      Math.sign(g.dx)===-g.direction;
    if(last&&Math.abs(last.clientY-g.y)>Math.abs(g.dx)*1.5)finishParentSwipe(g,false);
    else finishParentSwipe(g,commit);
  },{passive:true});
  document.addEventListener('touchcancel',()=>{
    document.removeEventListener('touchmove',moveParentSwipe);
    const g=parentSwipe;parentSwipe=null;if(g?.active)finishParentSwipe(g,false);
  },{passive:true});
  document.addEventListener('click',event=>{
    if(performance.now()<parentSwipeClickUntil){event.preventDefault();event.stopImmediatePropagation();}
  },true);
  function highlightCategory(id){

    const changed=category!==id;

    if(!changed)return;

    category=id;

    document.querySelectorAll('.store-categories .chip').forEach(button=>{

      const active=button.dataset.id===id;

      button.classList.toggle('active',active);

      button.setAttribute('aria-pressed',String(active));

      if(!active||!changed)return;

      const rail=button.parentElement;

      const padding=rail.querySelector('.rail-prev').offsetWidth+20;

      const x=button.offsetLeft-rail.scrollLeft;

      if(x<padding||x+button.offsetWidth>rail.clientWidth-padding){

        rail.scrollTo({left:button.offsetLeft-(rail.clientWidth-button.offsetWidth)/2,behavior:scrollBehavior()});

      }

    });

  }

  function scrollBehavior(){

    return matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';

  }

  function wideMenu(){

    return document.querySelector('.rail-prev')?.offsetWidth>0;

  }

  function goToCategory(id){

    if(search){search='';render();}

    if(id!=='all'&&!document.getElementById('section-'+id))selectParent(menuParents().find(p=>p.categoryIds.includes(id))?.id,false);

    highlightCategory(id);

    const target=id==='all'?$('#product-grid'):document.getElementById('section-'+id);

    const scroller=nativeMenuScroll();

    if(scroller&&target){

      window.scrollTo({top:menuBoundary(),behavior:'instant'});

      scroller.scrollTo({top:target===scroller.querySelector('#product-grid')||target===scroller.querySelector('.store-section')?0:scroller.scrollTop+target.getBoundingClientRect().top-scroller.getBoundingClientRect().top-20,behavior:scrollBehavior()});

    }else target?.scrollIntoView({behavior:scrollBehavior(),block:'start'});

  }

  let scrollScheduled=false;

  function trackCategory(){

    if(scrollScheduled||page!=='menu'||search)return;

    scrollScheduled=true;

    requestAnimationFrame(()=>{

      scrollScheduled=false;

      if(page!=='menu'||search)return;

      const pinned=$('.parent-tabs')||$('.store-categories');

      if(pinned){

        const inset=parseFloat(getComputedStyle(pinned).top)||0;

        const isPinned=pinned.getBoundingClientRect().top<=inset+1;

        if(pinned.classList.contains('pinned-menu')!==isPinned)pinned.classList.toggle('pinned-menu',isPinned);

      }

      const sections=$('#product-grid')?.querySelectorAll('.store-section')||[];

      if(!sections.length)return;

      const tabs=$('.parent-tabs');

      const scroller=nativeMenuScroll();

      const line=scroller?scroller.getBoundingClientRect().top+44:(tabs?.offsetHeight||0)+$('.store-categories').offsetHeight+44;

      let active=tabs?sections[0].dataset.section:'all';

      for(const section of sections){

        if(section.getBoundingClientRect().top>line)break;

        active=section.dataset.section;

      }

      const atEnd=scroller?scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-3:window.scrollY+innerHeight>=document.documentElement.scrollHeight-3;

      if(atEnd)active=sections[sections.length-1].dataset.section;

      if(scroller && tabs){

        const reached=scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop<=0.5 && scroller.scrollTop>0 && scroller.scrollHeight>scroller.clientHeight;

        if(!reached || scroller.dataset.edgeHint!==parentId){

          scroller.classList.remove('edge-hint-first','edge-hint-last');

          delete scroller.dataset.edgeHint;

          if(reached && tabs.children.length>1 && !parentTransition){

            scroller.dataset.edgeHint=parentId;

            if(tabs.firstElementChild.dataset.id===parentId)scroller.classList.add('edge-hint-first');

            if(tabs.lastElementChild.dataset.id===parentId)scroller.classList.add('edge-hint-last');

          }

        }

      }

      highlightCategory(active);

    });

  }

  document.addEventListener('scroll',trackCategory,{passive:true});

  window.addEventListener('resize',trackCategory);

  function modeSwitch() { return `${fulfillment?'':'<p class="mode-prompt">Выберите способ получения</p>'}<div class="segmented" role="group"  aria-label="Способ получения"><button data-action="mode" data-id="delivery" class="${fulfillment === 'delivery' ? 'active' : ''}" aria-pressed="${fulfillment === 'delivery'}">${icon('delivery')}Доставка</button><button data-action="mode" data-id="pickup" class="${fulfillment === 'pickup' ? 'active' : ''}" aria-pressed="${fulfillment === 'pickup'}">${icon('pickup')}Самовывоз</button></div>`; }

  let basketSection='';

  const draft={comment:'',street:'',house:'',flat:'',time:'',payment:''};

  let addressId='',addressList,addressLoad,deliveryTimer;

  const addressKey=value=>value.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^а-яa-z0-9/]+/gi,' ').trim();

  function clearEstimate(){

    quoteGeneration++;

    quoteBusy=false;

    cartQuote=null;

    cartNotice='';

    clearTimeout(deliveryTimer);

  }

  async function loadAddresses(){

    if(addressList)return addressList;

    if(!addressLoad){

      const path=location.hostname==='app.unagi.local'?'/delivery-addresses':'/api/public/unagi/addresses/unagi-1';

      addressLoad=fetch(path,{signal:AbortSignal.timeout(20000)}).then(async response=>{

        if(!response.ok)throw new Error();

        const data=await response.json();

        addressList=data.streets.map(([name,houses])=>({name,houses,key:addressKey(name)}));

        return addressList;

      }).finally(()=>{addressLoad=null;});

    }

    return addressLoad;

  }

  let activeAddress=null,addressSearch=0;

  function hideAddress(){

    addressSearch++;

    if(!activeAddress)return;

    const field=activeAddress;

    activeAddress=null;

    field.setAttribute('aria-expanded','false');

    field.removeAttribute('aria-activedescendant');

    field.nextElementSibling.hidden=true;

    field.nextElementSibling.replaceChildren();

  }

  function fitAddress(){

    if(!activeAddress?.isConnected)return;

    const box=activeAddress.nextElementSibling;

    const bottom=Math.min($('.basket-foot')?.getBoundingClientRect().top??innerHeight,

      (visualViewport?.height||innerHeight)+(visualViewport?.offsetTop||0));

    const top=activeAddress.getBoundingClientRect().top-(visualViewport?.offsetTop||0);

    const overlap=box.getBoundingClientRect().bottom+10-bottom;

    if(overlap>0&&top>12)window.scrollBy(0,Math.min(overlap,top-12));

  }

  window.visualViewport?.addEventListener('resize',fitAddress);

  async function suggestAddresses(field){

    if(activeAddress!==field)hideAddress();

    activeAddress=field;

    const seq=++addressSearch,box=field.nextElementSibling,value=field.value;

    const current=()=>seq===addressSearch&&field.isConnected&&field===document.activeElement;

    function open(message){

      box.hidden=false;

      field.setAttribute('aria-expanded','true');

      field.removeAttribute('aria-activedescendant');

      if(message)box.textContent=message;

      box.scrollTop=0;

      requestAnimationFrame(fitAddress);

    }

    if(!addressList)open('Загружаем адреса…');

    try{

      const data=await loadAddresses();

      if(!current())return;

      let choices;

      if(field.dataset.draft==='street'){

        const words=addressKey(value).split(' ').filter(x=>x&&!['ул','г','улица','дом','д'].includes(x));

        if(!words.length)return open('Введите название улицы или города');

        const local=row=>Number(row.name.startsWith('Владикавказ,')||row.name.startsWith('Беслан,'));

        choices=data.filter(row=>words.every(w=>row.key.includes(w)))

          .sort((a,b)=>local(b)-local(a)||b.houses.length-a.houses.length).slice(0,50).map(row=>[row.name,'']);

      }else{

        const street=data.find(row=>row.name===draft.street);

        if(!street)return open('Сначала выберите улицу');

        const prefix=addressKey(value).replace(/ /g,'');

        choices=street.houses.filter(([house])=>addressKey(house).replace(/ /g,'').startsWith(prefix))

          .sort(([a],[b])=>a.localeCompare(b,'ru',{numeric:true}));

      }

      if(!choices.length)return open('Ничего не найдено. Проверьте написание.');

      box.innerHTML=choices.map(([name,id],i)=>`<button type="button" tabindex="-1" role="option" aria-selected="false" id="addr-opt-${i}" data-action="choose-address" data-name="${esc(name)}" data-id="${esc(id)}">${esc(name)}</button>`).join('');

      open();

    }catch{if(current())open('Не удалось загрузить адреса. Нажмите на поле ещё раз.');}

  }

  document.addEventListener('pointerdown',e=>{

    if(activeAddress&&e.target!==activeAddress&&!activeAddress.nextElementSibling.contains(e.target))hideAddress();

  });

  document.addEventListener('mousedown',e=>{if(e.target.closest('.address-options'))e.preventDefault();});

  document.addEventListener('focusin',e=>{if(activeAddress&&e.target!==activeAddress&&!e.target.closest('.address-options'))hideAddress();});

  document.addEventListener('keydown',e=>{

    if(!activeAddress||e.target!==activeAddress)return;

    if(e.key==='Escape'||e.key==='Tab'){hideAddress();return;}

    const options=activeAddress.nextElementSibling.querySelectorAll('button');

    if(!options.length||!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;

    e.preventDefault();

    let i=Array.from(options).findIndex(b=>b.getAttribute('aria-selected')==='true');

    if(e.key==='Enter'){options[Math.max(i,0)].click();return;}

    if(i>=0)options[i].setAttribute('aria-selected','false');

    const next=options[e.key==='ArrowDown'?(i+1)%options.length:i<=0?options.length-1:i-1];

    next.setAttribute('aria-selected','true');

    activeAddress.setAttribute('aria-activedescendant',next.id);

    next.scrollIntoView({block:'nearest'});

  });

  function updateDelivery(){

    if(page!=='cart'||fulfillment!=='delivery'||!addressId||!summary().count||quoteBusy)return;

    if(!cartQuote?.delivery&&!cartNotice){

      clearTimeout(deliveryTimer);

      deliveryTimer=setTimeout(()=>checkCatalogCart(),250);

    }

  }

  function deliverySummary(){

    if(fulfillment!=='delivery')return '';

    const d=cartQuote?.delivery;

    if(!d&&cartNotice&&addressId)return `<p class="zone-info" role="status">${esc(cartNotice)}</p>`;

    if(!d)return quoteBusy?'<p class="zone-info" role="status">Проверяем зону доставки…</p>':'';

    const fee=d.feeMinor?money(d.feeMinor/100):'Бесплатно';

    const discount=d.discountMinor>0?`<span>Скидка iikoCard на доставку · −${money(d.discountMinor/100)}</span>`:'';

    const retry=d.discountStatus==='unavailable'?'<small>Показана цена без скидки. Не удалось проверить iikoCard.</small><button class="secondary" data-action="retry-discount">Проверить скидку</button>':'';

    return `<div class="zone-info" role="status"><strong>${esc(d.branchName)} · ${d.discountMinor>0?'<s>'+money(d.baseFeeMinor/100)+'</s> ':''}${fee}</strong>

      ${discount}${retry}

      <span>Около ${d.minutes} мин · ${d.minimumMinor?'Заказ от '+money(d.minimumMinor/100):'Без минимальной суммы по зоне'}</span>

      <small>Предварительный расчёт. Время приёма заказа ещё не проверено.</small></div>`;

  }

  document.addEventListener('focusin',event=>{

    if(['street','house'].includes(event.target.dataset.draft))suggestAddresses(event.target);

  });

  document.addEventListener('click',event=>{

    if(['street','house'].includes(event.target.dataset.draft))suggestAddresses(event.target);

  });

  function resetDraft(){

    addressId='';clearEstimate();

    for(const key of Object.keys(draft))draft[key]='';

    basketSection='';

  }

  function nextStep(){

    if(!fulfillment)return ['mode','Выберите способ получения'];

    if(fulfillment==='delivery'&&(!addressId||!cartQuote?.delivery))return ['address',addressId?'Проверить доставку':'Укажите адрес'];

    if(fulfillment==='pickup'&&!selectedBranch())return ['branch','Выберите точку'];

    if(!draft.time)return ['time','Выберите время'];

    if(!draft.payment)return ['payment','Выберите способ оплаты'];

    return ['review','Проверить заказ'];

  }

  function basketRow(p){

    return `<div class="basket-row">

      <button class="basket-item" data-action="product" data-id="${esc(p.id)}">

        ${p.image?`<img src="${esc(p.image)}" alt="">`:UnagiArt(p.art)}

        <span>${esc(p.name)}<small>${meta(p)} ${esc(p.modifierNames||"")}</small></span>

      </button>

      ${cart[p.id]?stepper(p.id):`<button class="extra-add" data-action="add" data-id="${esc(p.id)}" aria-label="Добавить ${esc(p.name)}">${icon('plus')}</button>`}

      <b>${money(p.sum??p.price)}</b></div>`;

  }

  function basketBlock(key,title,value,body){

    const open=key===basketSection;

    return `<section class="basket-block" data-block="${key}">

      <button class="basket-label" data-action="block" data-id="${key}" aria-expanded="${open}">${title}<span>${esc(value||'')}</span>${icon('down')}</button>

      ${open?`<div class="basket-fields">${body}</div>`:''}</section>`;

  }

  function basketChoices(key,values,current){

    return values.map(value=>`<button class="basket-choice" data-action="${key}" data-id="${esc(value)}" aria-pressed="${value===current}">${esc(value)}<i></i></button>`).join('');

  }

  function basketDetails(s){

    const extras=products.filter(p=>p.canAddToCart&&/(^|\s)(соус|имбирь|васаби)(\s|$)|^набор соусов/i.test(p.name));

    const input=(key,label)=>`<div class="address-field"><label for="addr-${key}">${label}</label><input id="addr-${key}" type="text" data-draft="${key}" value="${esc(draft[key])}" maxlength="${key==='street'?120:20}" autocomplete="off" ${key==='flat'?'':`role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="choices-${key}"`}>${key==='flat'?'':`<div class="address-options" id="choices-${key}" role="listbox" aria-label="${label}" hidden></div>`}</div>`;



    const branch=selectedBranch();

    return s.lines.map(basketRow).join('')+

      (extras.length?basketBlock('extras','Соусы и дополнения','',basketSection==='extras'?extras.map(basketRow).join(''):''):'')+

      `<div class="basket-people">Приборы<div class="stepper"><button data-action="cutlery-minus" aria-label="Меньше приборов" ${cutlery?'':'disabled'}>${icon('minus')}</button><output>${cutlery}</output><button data-action="cutlery-plus" aria-label="Больше приборов" ${cutlery===10?'disabled':''}>${icon('plus')}</button></div></div>`+

      `<section class="basket-block" data-block="mode"><h2>Способ получения</h2>${modeSwitch()}</section>`+

      (fulfillment==='delivery'?basketBlock('address','Адрес',[draft.street,draft.house].filter(Boolean).join(', '),

        `<div class="basket-address">${input('street','Город и улица')}${input('house','Дом')}${input('flat','Квартира')}</div>



        <small class="address-source">© Участники OpenStreetMap · ODbL 1.0 ${isSite?'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Условия</a> · <a href="/shop/osm-addresses.json" download>Данные</a>':'· openstreetmap.org/copyright'}</small>`)+deliverySummary():

      fulfillment==='pickup'?basketBlock('branch','Точка самовывоза',branch?.address||branch?.name,availableBranches().map(b=>`<button class="basket-choice" data-action="pickup-branch" data-id="${esc(b.id)}" aria-pressed="${branch?.id===b.id}">${esc(b.address||b.name)}<i></i></button>`).join('')||'Нет доступных точек'):'')+

      (fulfillment?basketBlock('time','Когда получить',draft.time,basketChoices('time',['Как можно скорее','Через час','Через два часа'],draft.time))+

      basketBlock('payment','Оплата',draft.payment,basketChoices('payment',['Картой онлайн','СБП','Наличными при получении',...(fulfillment==='delivery'?['QR-код курьеру']:[])],draft.payment))+

      `<section class="basket-block basket-comment" data-block="comment">

        <label for="order-comment">Комментарий к заказу</label>

        <textarea id="order-comment" data-draft="comment" rows="2" maxlength="250" placeholder="Например, не звонить в дверь">${esc(draft.comment)}</textarea>

      </section>`:'');

  }

  function basketCTA(){

    const [key,title]=nextStep();

    const label=basketSection==='extras'?'Готово':key==='address'&&basketSection==='address'&&!addressId?(draft.street.trim()?'Выберите улицу и дом':'Укажите улицу'):title;

    return quoteBusy?'Проверяем цены…':key==='review'&&basketSection==='review'?cashLabel():label;

  }

  function basketStep(key){

    verifiedCash=null;cashMessage='';

    basketSection=key;

    render();

    const section=document.querySelector('[data-block="'+key+'"]');

    if(section)section.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});

  }

  function advanceBasket(){

    if(basketSection==='extras'){basketStep('');return;}

    if(fulfillment==='delivery'&&basketSection==='address'){

      if(!addressId){

        const field=addressList?.some(x=>x.name===draft.street)?'house':'street';

        $('[data-draft="'+field+'"]').focus();toast('Выберите адрес из подсказок');return;

      }

      if(!cartQuote?.delivery){checkCatalogCart();return;}

    }

    const [key]=nextStep();

    if(key==='mode'){basketStep('mode');$('.basket-page .segmented button')?.focus({preventScroll:true});return;}

    if(key==='review'&&basketSection==='review')cashCheckout();

    else basketStep(key);

  }

  document.addEventListener('input',e=>{

    if(!e.target.dataset.draft)return;

    const key=e.target.dataset.draft;

    draft[key]=e.target.value;verifiedCash=null;cashMessage='';

    if(key==='comment')$('.basket-review [role="status"]')?.remove();

    if(key==='street'||key==='house'){

      if(key==='street'){draft.house='';$('[data-draft="house"]').value='';}

      addressId='';clearEstimate();

      draft.flat='';

      $('[data-draft="flat"]').value='';

      $('.zone-info')?.remove();

      $('.basket-page .notice')?.remove();

      $('.basket-cta').disabled=false;

      $('.basket-foot>div').innerHTML='Стоимость блюд <strong>'+money(summary().subtotal)+'</strong>';

      $('.basket-foot small').textContent='До нажатия «Отправить заказ» заказ не оформлен';

      suggestAddresses(e.target);

    }

    $('.basket-cta span').textContent=basketCTA();

  });

  $('#app').addEventListener('click',e=>{

    if(!e.target.closest('.basket-page'))return;

    const button=e.target.closest('button');

    if(!button)return;

    const {action,id}=button.dataset;

    if(action==='choose-address'){

      hideAddress();

      clearEstimate();

      if(id){

        draft.house=button.dataset.name;addressId=id;

        checkCatalogCart().then(()=>{

          if(page==='cart'&&addressId===id&&fulfillment==='delivery'&&basketSection==='address'){

            $('.zone-info')?.scrollIntoView({block:'center',behavior:scrollBehavior()});

          }

        });

      }else{

        draft.street=button.dataset.name;draft.house='';addressId='';

        draft.flat='';$('[data-draft="flat"]').value='';

        $('.zone-info')?.remove();

        $('.basket-page .notice')?.remove();

        $('.basket-foot>div').innerHTML='Стоимость блюд <strong>'+money(summary().subtotal)+'</strong>';

        $('.basket-cta span').textContent=basketCTA();

        $('[data-draft="street"]').value=draft.street;

        const house=$('[data-draft="house"]');

        house.value='';house.focus();

      }

    }

    else if(action==='retry-discount')checkCatalogCart();

    else if(action==='block')basketStep(basketSection===id?'':id);

    else if(action==='basket-next')advanceBasket();

    else if(action==='time'||action==='payment'){draft[action]=id;advanceBasket();}

    else if(action==='pickup-branch'){clearEstimate();branchId=id;save('branch.unagi-1',id);advanceBasket();}

    else if(action==='mode'){

      if(fulfillment!==id){draft.time='';draft.payment='';clearEstimate();}

      fulfillment=id;save('fulfillment',{choice:id});

      clearTimeout(toastTimer);$('#toast').classList.remove('visible');

      basketStep(nextStep()[0]);

    }else return;

    e.stopPropagation();

  });





  let verifiedCash=null,cashBusy=false,cashMessage='',receipt=null;

  let cashPending=read('cash.pending',null);

  function cashPayload(){

    const delivery=fulfillment==='delivery';

    return {branchId:delivery?cartQuote?.delivery?.branchId:selectedBranch()?.id,mode:fulfillment,

      revision:UnagiMenu.revision,items:Object.entries(cart).map(([id,q])=>selections[id]?[id,q,selections[id]]:[id,q]),

      totalMinor:delivery?cartQuote?.totalMinor:Math.round(summary().subtotal*100),cutlery,comment:draft.comment,

      ...(delivery?{addressId,flat:draft.flat}:{})};

  }

  function isCash(){return draft.time==='Как можно скорее'&&draft.payment==='Наличными при получении';}

  function cashLabel(){

    if(cashBusy)return 'Проверяем заказ…';

    if(!isCash())return 'Проверить цены на сервере';

    if(verifiedCash?.body===JSON.stringify(cashPayload()))return 'Отправить заказ · '+money(cashPayload().totalMinor/100);

    return 'Проверить наличие и сумму';

  }

  function cashOutcome(r){

    trackOrders();

    if(!r?.status||r.status==='sending'||r.status==='review'){

      cashMessage=r?.status==='review'?'Сумма требует сверки. Позвоните в ресторан.':'Проверяем ответ iiko. Повторно оформлять заказ не нужно.';

      return;

    }

    const labels={unconfirmed:'Заказ в iiko. Ожидайте звонка для подтверждения.',accepted:'Заказ подтверждён рестораном.',

      preparing:'Готовится',ready:'Готов',delivering:'Передан курьеру',delivered:'Доставлен',closed:'Закрыт',cancelled:'Отменён',rejected:'iiko не создала заказ. Корзина сохранена.'};

    if(!Object.prototype.hasOwnProperty.call(labels,r.status))return;

    if(!['rejected','cancelled'].includes(r.status)&&cashPending.cart===JSON.stringify([cart,selections])){

      cart={};persistCart();

    }

    receipt={text:labels[r.status],number:r.number||r.id.slice(0,8)};

    cashPending=null;save('cash.pending',null);verifiedCash=null;cashMessage='';

  }

  async function cashCheckout(){

    if(cashBusy||quoteBusy)return;

    if(!cashPending&&!isCash()){cashMessage='Для заказа с подтверждением выберите наличные и «Как можно скорее».';return checkCatalogCart();}

    const payload=cashPending?null:cashPayload(),body=JSON.stringify(payload);

    const confirmed=payload&&verifiedCash?.body===body;

    cashBusy=true;cashMessage='';render();

    try{

      if(!await window.UnagiCustomer.resume()){cashMessage='Для проверки войдите по телефону.';navigate('account');return;}

      if(cashPending){

        cashOutcome(await UnagiCustomer.order('/status',{key:cashPending.key}));

      }else if(confirmed){

        if(page!=='cart'||JSON.stringify(cashPayload())!==body||!isCash())return;

        const pending={key:verifiedCash.key,cart:JSON.stringify([cart,selections])};

        if(!save('cash.pending',pending))return;

        cashPending=pending;verifiedCash=null;

        cashOutcome(await UnagiCustomer.order('',{...payload,key:pending.key}));

      }else{

        const key=crypto.randomUUID();

        const checked=await UnagiCustomer.order('/check',{...payload,key});

        if(page!=='cart'||JSON.stringify(cashPayload())!==body)return;

        if(checked.totalMinor!==payload.totalMinor)throw Error('Сумма изменилась. Обновите корзину.');

        verifiedCash=checked.enabled?{body,key}:null;

        cashMessage=checked.enabled?'Наличие и сумма проверены. Это реальный заказ. После отправки ожидайте звонка.':'Наличие и сумма проверены в iiko. Приём заказов для этого профиля и точки пока выключен.';

      }

    }catch(e){

      if(confirmed&&[400,401,403,409,429].includes(e.status)){cashPending=null;save('cash.pending',null);}

      cashMessage=cashPending?'Ответ пока не получен. Проверьте статус, не оформляйте заказ повторно.':e.message;

      verifiedCash=null;

    }finally{cashBusy=false;if(page==='cart')render();}

  }

  function catalogCartPage(){

    if(receipt||cashPending)return header()+'<section class="guest-login"><strong>'+esc(receipt?'Заказ № '+receipt.number:'Проверка заказа')+'</strong><p role="status">'+esc(receipt?.text||cashMessage||'Уточняем статус отправки.')+'</p>'+

      (receipt?'<button class="primary" data-action="nav" data-page="orders">Мои заказы</button><button class="secondary" data-action="cash-close">Готово</button>':'<button class="primary" data-action="cash-status" '+(cashBusy?'disabled':'')+'>Проверить статус</button><button class="secondary" data-action="nav" data-page="profile">Профиль</button>')+'</section>';

    const s=summary();

    if(!s.count)return header()+empty('bag','Корзина пуста','Добавьте блюда из меню.','В меню');

    const delivery=fulfillment==='delivery'&&cartQuote?.delivery;

    const review=basketSection==='review'&&nextStep()[0]==='review';

    const address=fulfillment==='pickup'?branchLabel():[draft.street,draft.house,draft.flat&&'кв. '+draft.flat].filter(Boolean).join(', ');

    return `<div class="basket-page">

      <header class="basket-head"><button data-action="to-menu" aria-label="В меню">${icon('back')}</button><div class="brand"><img src="unagi-logo.png" alt="UNAGI"></div><button data-action="cart-options" aria-label="Действия с корзиной">•••</button></header>

      <h1>Корзина <sup>${s.count}</sup></h1>

      ${basketDetails(s)}

      ${review?`<section data-block="review" class="basket-review"><b>${fulfillment==='pickup'?'Самовывоз':'Доставка'}</b><p>${esc(address)}</p><p>${esc(draft.time)} · ${esc(draft.payment)}</p>${fulfillment==='pickup'&&draft.time==='Как можно скорее'?'<p>Около '+(selectedBranch()?.pickupMinutes||30)+' мин</p>':''}${cashMessage?'<p role="status">'+esc(cashMessage)+'</p>':''}</section>`:''}

      ${cartNotice&&!(fulfillment==='delivery'&&addressId)?`<p class="notice" role="status">${esc(cartNotice)}</p>`:''}

      <footer class="basket-foot"><div>${delivery?'С доставкой':'Стоимость блюд'} <strong aria-live="polite">${money(delivery?cartQuote.totalMinor/100:s.subtotal)}</strong></div>

        <button class="basket-cta" data-action="basket-next" ${quoteBusy||cashBusy?'disabled':''}><span aria-live="polite">${basketCTA()}</span>${icon('arrow')}</button>

        <small role="status">${cartQuote?'Блюда '+money(cartQuote.subtotalMinor/100)+' · Заказ не отправлен':'До нажатия «Отправить заказ» заказ не оформлен'}</small>

      </footer></div>`;

  }

  async function checkCatalogCart(){

    if(page!=='cart'||!fulfillment||quoteBusy||!summary().count||fulfillment==='delivery'&&!addressId)return;

    const generation=++quoteGeneration;quoteBusy=true;cartQuote=null;cartNotice='';render();

    try{

      const query=new URLSearchParams({revision:String(UnagiMenu.revision),items:JSON.stringify(Object.entries(cart).map(([id,q])=>selections[id]?[id,q,selections[id]]:[id,q]))});

      if(fulfillment==='delivery'){

        query.set('addressId',addressId);

        if(branchId)query.set('preferred',branchId);

      }

      const endpoint=location.hostname==='app.unagi.local'?'/catalog-quote':'/api/public/unagi/catalog-quote/unagi-1';

      const response=await fetch(endpoint+'?'+query,{cache:'no-store',signal:AbortSignal.timeout(15000)});

      let result;try{result=await response.json();}catch{throw new Error('Сервер недоступен. Корзина сохранена, попробуйте ещё раз.');}

      if(!response.ok)throw new Error(result.message||'Не удалось проверить цены');

      if(generation!==quoteGeneration)return;

      if(fulfillment==='delivery'){

        if(!result.delivery)throw new Error('Сервер не подтвердил зону доставки');

        branchId=result.delivery.branchId;save('branch.unagi-1',branchId);

      }

      cartQuote=result;

    }catch(error){if(generation===quoteGeneration)cartNotice=error.name==='TimeoutError'?'Проверка заняла слишком много времени. Корзина сохранена.':error instanceof TypeError?'Нет связи с сервером. Корзина сохранена, повторите проверку позже.':error.message;}

    finally{if(generation===quoteGeneration){quoteBusy=false;if(page==='cart')render();}}

  }

  async function refreshCatalog(){

    if(quoteBusy)return;const generation=++quoteGeneration;quoteBusy=true;cartQuote=null;render();

    try{const before=summary(),next=await UnagiMenu.load();if(UnagiMenu.mode!=='catalog')throw new Error('Не удалось обновить меню. Состав корзины сохранён.');

      if(generation!==quoteGeneration)return;products=next;if(optionRevision!==UnagiMenu.revision){optionRevision=UnagiMenu.revision;selections={};}cart=D.normalizeCart(cart,configuredProducts());persistCart();

      const after=summary(),removed=before.count-after.count;cartNotice='Меню и цены обновлены.'+(removed>0?' Убрано недоступных для расчёта позиций: '+removed+'.':'')+(before.subtotal!==after.subtotal?' Стоимость блюд теперь '+money(after.subtotal)+'.':'');

    }catch(error){if(generation===quoteGeneration)cartNotice=error.message;}finally{if(generation===quoteGeneration){quoteBusy=false;if(page==='cart')render();}}

  }

  function cartPage() { return catalogCartPage(); }

  let loyaltyCard={phone:'',data:null,busy:false};

  function loyaltyBody(){

    const data=loyaltyCard.data;

    const message=!data?'Загружаем карту…':data.available?'Покажите штрихкод кассиру для начисления или оплаты бонусами.':

      data.reason==='no_card'?'У этого номера пока нет карты iikoCard. Назовите кассиру номер телефона.':

      data.reason==='integration'?'Карта лояльности пока не подключена.':'Не удалось загрузить карту. Откройте профиль ещё раз.';

    return `<section class="loyalty-card" data-loyalty-card><div class="loyalty-card-head"><span>Бонусная карта</span><small>iikoCard</small></div>

      ${data?.available?`<div class="loyalty-barcode"><svg data-card-barcode role="img" aria-label="Штрихкод карты лояльности"></svg><strong>${esc(data.number)}</strong></div>`:''}

      <p>${message}</p></section>`;

  }

  function paintLoyalty(){

    const svg=document.querySelector('[data-card-barcode]');

    if(svg&&loyaltyCard.data?.available&&window.JsBarcode){

      try{window.JsBarcode(svg,loyaltyCard.data.number,{format:'CODE128',displayValue:false,lineColor:'#171717',background:'#ffffff',width:2,height:48,margin:0});}

      catch{svg.replaceWith(document.createTextNode('Покажите номер карты кассиру.'));}

    }

  }

  async function loadLoyalty(){

    const phone=UnagiCustomer.identity.phone;

    if(!phone||page!=='profile')return;

    if(loyaltyCard.phone!==phone)loyaltyCard={phone,data:null,busy:false};

    if(loyaltyCard.data||loyaltyCard.busy){paintLoyalty();return;}

    loyaltyCard.busy=true;

    try{

      const data=await UnagiCustomer.card();

      if(page==='profile'&&UnagiCustomer.identity.phone===phone){loyaltyCard.data=data;const box=document.querySelector('[data-loyalty-card]');if(box)box.outerHTML=loyaltyBody();paintLoyalty();}

    }catch{if(page==='profile'&&UnagiCustomer.identity.phone===phone){loyaltyCard.data={available:false,reason:'unavailable'};const box=document.querySelector('[data-loyalty-card]');if(box)box.outerHTML=loyaltyBody();}}

    finally{loyaltyCard.busy=false;}

  }

  function profilePage(){

    const {name,phone}=UnagiCustomer.identity;

    if(loyaltyCard.phone!==phone)loyaltyCard={phone,data:null,busy:false};

    const stories=UnagiMenu.categories.filter(([id])=>id!=='all').map(([id,title])=>{

      const item=products.find(p=>p.category===id&&p.image);

      return item?`<button data-action="profile-category" data-id="${esc(id)}"><img src="${esc(item.image)}" loading="lazy" alt=""><span>${esc(title)}</span></button>`:'';

    }).filter(Boolean).slice(0,8).join('');

    return `<div class="my-profile">

      <header><button data-action="to-menu" aria-label="Назад">${icon('back')}</button><h1>Профиль</h1>

      <button data-action="contacts" aria-label="Контакты ресторана"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 4h14q3 0 3 3v8q0 3-3 3h-5l-5 4v-4H5q-3 0-3-3V7q0-3 3-3"/><path d="M7 11h.2m4.7 0h.2m4.7 0h.2" stroke="var(--soft)" stroke-width="2.7" stroke-linecap="round"/></svg></button></header>

      <button class="my-account" data-action="nav" data-page="account">${icon('user')}<span>${esc(name?.split(' ')[0]|| (phone?'Мой аккаунт':'Войти'))}<small>${esc(phone?phone.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/,'+7 $1 $2-$3-$4'):'По номеру телефона')}</small></span>${icon('right')}</button>

      ${phone?loyaltyBody():''}
      ${phone&&location.hostname==='app.unagi.local'?'<button class="my-account" data-action="push-settings"><span>Уведомления</span></button>':''}

      ${stories?`<div class="my-stories">${stories}</div>`:''}

      ${phone?historyBody(true):profileEmpty()}

    </div>`;

  }

  function profileEmpty(){

    return `<div class="my-empty"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="currentColor"/><path d="M32 13v20H19" stroke="var(--paper)" stroke-width="6" stroke-linecap="round" fill="none"/></svg><p>Здесь будет твоя<br>история заказов</p><button class="primary" data-action="to-menu">Сделать заказ</button></div>`;

  }

  function accountPage() { return `<div class="checkout-header"><button class="round" data-action="nav" data-page="profile" aria-label="Назад">${icon('back')}</button><h1>Мой аккаунт</h1></div><div class="profile-card"><div class="avatar">${icon('user')}</div><div><h2 data-guest-name>Привет, гость!</h2><p data-guest-detail>Хороший вкус объединяет.</p></div></div>${UnagiMenu.mode==='catalog'?'<section class="guest-login" data-login-panel aria-label="Вход по телефону"><p role="status">Проверяем способы входа…</p></section>':''}${isSite&&!installed?`<button class="list-button" data-action="install-site">${icon('install')}Установить UNAGI ${icon('right')}</button>`:''}<button class="list-button" data-action="conditions">${icon('bag')}Доставка и самовывоз ${icon('right')}</button><button class="list-button" data-action="settings">${icon("info")}Настройки ${icon("right")}</button>${location.hostname==='app.unagi.local'?`<a class="list-button account-update" href="https://app.unagi.local/check-update">${icon('install')}Проверить обновления ${icon('right')}</a>`:''}<button class="list-button" data-action="about">${icon('info')}О приложении ${icon('right')}</button><div class="version">UNAGI<br>Сделано для ваших вкусных вечеров.</div>`; }

  let liveRows=[],historyNext=null,historyNotice='',historyBusy=false,historyEpoch=0,historyTimer;

  const liveLabels={sending:'Проверяем отправку',unconfirmed:'Ждёт подтверждения',accepted:'Подтверждён',preparing:'Готовится',ready:'Готов',delivering:'Курьер в пути',delivered:'Доставлен',closed:'Завершён',cancelled:'Отменён',review:'Проверяем сумму',rejected:'Не принят'};

  let tracking=[],trackingBusy=false,trackingGeneration=0,trackerInterval;

  const dialLink=o=>/^[+]7\d{10}$/.test(o.phone||'')?`<a class="order-dial" href="tel:${o.phone}" aria-label="Позвонить в ресторан" title="Позвонить в ресторан"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 3h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4q0 2-3 2C10 20 4 14 3 6q0-3 2-3Z"/></svg></a>`:'';

  function timeLeft(o){

    if(['closed','delivered'].includes(o.status))return '';

    if(o.stale)return 'Уточняем статус';

    if(!o.due)return o.mode==='pickup'?'Самовывоз':'Доставка';

    const n=Math.ceil((o.due-Date.now())/1000);

    if(n<=0)return 'Задерживается';

    return (o.estimate?'≈ ':'')+Math.floor(n/60)+':'+String(n%60).padStart(2,'0');

  }

  function orderClock(ms){

    return new Date(ms).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'});

  }

  // Same paths and six half-steps as Android OrderTracker.

  const stageIcons={

    wait:'M12,2.5a9.5,9.5 0,1 0,0,19a9.5,9.5 0,1 0,0,-19 M12,6.5V12L16,14.5',

    cook:'M6,18V13C0,13 1,4 7.5,5.5C9,1 15,1 16.5,5.5C23,4 24,13 18,13V18Z M6,18V21H18V18 M10,15L9,11 M14,15L15,11',

    ride:'M2,17a2.5,2.5 0,1 0,5,0a2.5,2.5 0,1 0,-5,0 M16.5,17a2.5,2.5 0,1 0,5,0a2.5,2.5 0,1 0,-5,0 M2,13Q4,10 9,11L11,15H13L17,10 M14,4H17L19,11Q21,11 22,13 M3,8H9V4H3Z M9,17H13',

    bag:'M4,8H20L21,21H3Z M8,10V6A4,4 0,0 1,16,6V10',

    done:'M12,2.5a9.5,9.5 0,1 0,0,19a9.5,9.5 0,1 0,0,-19 M7.5,12L10.5,15L16.5,9'

  };

  function orderStages(o){

    const pickup=o.mode==='pickup';

    const progress=({unconfirmed:0,accepted:1,preparing:2,ready:pickup?4:3,delivering:4,delivered:6,closed:6})[o.status]??-1;

    const icons=['wait','cook',pickup?'bag':'ride','done'];

    return `<div class="stage-strip" aria-hidden="true">

      ${icons.map((key,i)=>`<svg class="${i===Math.floor(progress/2)?'current':i*2<progress?'past':''}" viewBox="0 0 24 24"><path d="${stageIcons[key]}"/></svg>`).join('')}

      <progress max="6" value="${Math.max(0,progress)}"></progress></div>`;

  }

  let finishedCard=null,finishTimer;

  function trackingCard(o){

    return `<div class="order-progress">

      <button data-action="nav" data-page="orders" aria-label="${esc(liveLabels[o.status]||'Заказ')}. Открыть историю заказов">

        <small>№ ${esc(o.number)} · ${o.mode==='pickup'?'Самовывоз':'Доставка'}${o.due?' к '+orderClock(o.due):''}${o.total!=null?' · '+money(o.total/100):''}${tracking.length>1?' · ещё '+(tracking.length-1):''}</small>

        <div class="order-destination">${esc(o.address||(o.mode==='pickup'?o.branch:'Уточняем адрес'))}</div>

        <span><b>${esc(liveLabels[o.status]||'Уточняем статус')}</b><strong data-time-left="${o.id}">${timeLeft(o)}</strong></span>

        ${orderStages(o)}

      </button>${dialLink(o)}</div>`;

  }

  let orderDock=read('orderDock',null);

  function mountOrderPanel(slot,order){

    if(slot.hasPointerCapture?.(slot.pointerIdForOrder??-1)&&slot.dataset.order===order?.id)return;

    if(!order){slot.replaceChildren();delete slot.dataset.side;delete slot.dataset.order;return;}

    const side=orderDock?.id===order.id&&['left','right'].includes(orderDock.side)?orderDock.side:'';

    slot.dataset.order=order.id;

    slot.dataset.side=side;

    slot.innerHTML=trackingCard(order)+'<button class="order-grip" aria-label="Показать текущий заказ"></button>';

    const card=slot.firstElementChild,grip=slot.lastElementChild;

    card.inert=!!side;

    grip.hidden=!side;

    let drag=null,ignoreClick=false;

    function dock(next){

      slot.dataset.side=next;

      orderDock=next?{id:order.id,side:next}:null;

      save('orderDock',orderDock);

      card.inert=!!next;

      grip.hidden=!next;

    }

    slot.onpointerdown=e=>{

      if(!e.isPrimary||e.button!==0)return;

      ignoreClick=false;

      drag={x:e.clientX,y:e.clientY,id:e.pointerId,from:slot.getBoundingClientRect().left,side:slot.dataset.side};

    };

    slot.onpointermove=e=>{

      if(!drag||drag.id!==e.pointerId)return;

      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;

      if(!drag.moved){

        if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;

        if(Math.abs(dy)>=Math.abs(dx)){drag=null;return;}

        drag.moved=true;

        slot.setPointerCapture(e.pointerId);

        slot.pointerIdForOrder=e.pointerId;

        slot.classList.add('order-dragging');

      }

      const left=Math.max(8-slot.offsetWidth,Math.min(innerWidth-8,drag.from+dx));

      slot.style.transform='translateX('+(left-innerWidth/2)+'px)';

    };

    slot.onpointerup=slot.onpointercancel=e=>{

      if(!drag||drag.id!==e.pointerId)return;

      const start=drag;drag=null;

      if(!start.moved)return;

      ignoreClick=true;

      delete slot.pointerIdForOrder;

      const dx=e.clientX-start.x;

      if(e.type==='pointerup'){

        if(!start.side&&Math.abs(dx)>=42)dock(dx>0?'right':'left');

        else if(start.side&&(start.side==='left'?dx:-dx)>=20)dock('');

      }

      slot.classList.remove('order-dragging');

      slot.style.removeProperty('transform');

    };

    slot.onclick=e=>{

      if(ignoreClick&&e.detail){e.preventDefault();e.stopPropagation();ignoreClick=false;return;}

      if(slot.dataset.side){e.preventDefault();e.stopPropagation();dock('');}

    };

  }

  function paintTracking(){

    const slot=$('#active-order');

    if(slot)mountOrderPanel(slot,tracking[0]||finishedCard);

    for(const node of document.querySelectorAll('[data-track-row]')){

      const o=tracking.find(r=>r.id===node.dataset.trackRow);

      node.innerHTML=o?`<strong data-time-left="${o.id}">${timeLeft(o)}</strong>${dialLink(o)}`:'';

    }

    clearInterval(trackerInterval);

    if(tracking.length)trackerInterval=setInterval(()=>{

      for(const node of document.querySelectorAll('[data-time-left]')){

        const o=tracking.find(r=>r.id===node.dataset.timeLeft);

        if(o)node.textContent=timeLeft(o);

      }

    },1000);

  }

  async function trackOrders(){

    if(document.hidden||trackingBusy)return;

    const generation=trackingGeneration;

    trackingBusy=true;

    try{

      if(!await UnagiCustomer.resume()){tracking=[];return;}

      const data=await UnagiCustomer.order('/active');

      if(generation!==trackingGeneration)return;

      for(const o of data.orders){

        const prev=tracking.find(r=>r.id===o.id);

        if(prev&&prev.status!==o.status&&(page!=='menu'||orderDock?.id===o.id||tracking[0]?.id!==o.id))toast('№ '+o.number+' · '+liveLabels[o.status]);

      }

      const finished=data.orders.find(o=>['delivered','closed'].includes(o.status)&&tracking.some(prev=>prev.id===o.id));

      const previous=tracking;

      tracking=data.orders.filter(o=>o.active);

      if(finished&&!tracking.length){

        finishedCard={...previous.find(o=>o.id===finished.id),...finished,due:null,stale:false};

        clearTimeout(finishTimer);

        finishTimer=setTimeout(()=>{finishedCard=null;paintTracking();},10000);

      }else if(tracking.length)finishedCard=null;

    }catch(e){tracking=e.status===401?[]:tracking.map(o=>({...o,stale:true}));}

    finally{trackingBusy=false;paintTracking();}

  }

  window.addEventListener('guest-change',()=>{trackingGeneration++;finishedCard=null;tracking=[];paintTracking();setTimeout(trackOrders,300);});

  document.addEventListener('visibilitychange',trackOrders);

  setInterval(()=>{if(tracking.length||UnagiCustomer.signedIn)trackOrders();},20000);

  setInterval(()=>{if(!document.hidden&&!modal&&!historyBusy&&UnagiCustomer.signedIn&&['profile','orders'].includes(page))loadHistory();},300000);

  function liveCard(o){

    const date=new Date(o.created).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});

    return `<article class="order-card">

      <div class="order-head"><h3>№ ${esc(o.number||o.id.slice(0,8))}</h3><span class="order-status">${esc(o.pending?'Проверяем отмену':liveLabels[o.status]||'Уточняем статус')}</span></div>

      <p class="muted small">${esc(date)} · ${esc(o.branch)} · ${o.mode==='delivery'?'Доставка':'Самовывоз'}</p>

      ${o.address?`<div class="order-details"><small>${o.mode==='pickup'?'Адрес самовывоза':'Адрес доставки'}</small><div class="order-destination">${esc(o.address)}</div></div>`:''}

      ${o.due&&!['closed','cancelled','delivered','rejected'].includes(o.status)?`<p>Ожидаемое время · ${orderClock(o.due)}</p>`:''}

      ${Number.isInteger(o.cutlery)?`<p class="muted small">${o.cutlery?'Приборы · '+o.cutlery:'Без приборов'}</p>`:''}

      ${o.comment?`<p class="order-note">Комментарий · ${esc(o.comment)}</p>`:''}

      <div data-track-row="${esc(o.id)}"></div>

      ${o.lines.map(l=>`<div class="total-row"><span>${esc(l.name)} × ${l.quantity}</span><b>${money(l.sum/100)}</b></div>`).join('')}

      ${o.mode==='delivery'?`<div class="total-row"><span>Доставка</span><span>${money(((o.fee||0)+(o.discount||0))/100)}</span></div>${o.discount?`<div class="total-row"><span>Скидка на доставку</span><span>−${money(o.discount/100)}</span></div>`:''}`:''}

      <div class="total-row total"><span>${esc(o.method||'Итого')}</span><strong>${money(o.total/100)}</strong></div>

      ${o.stale?'<p class="muted small">Показан последний известный статус. Обновите историю.</p>':''}

      ${o.pending?'<p class="muted small">Отмена ещё не подтверждена. Если статус не меняется, позвоните в ресторан.</p>':''}

      ${o.canCancel?`<button class="secondary" data-action="ask-cancel" data-id="${esc(o.id)}">Отменить заказ</button>`:''}

    </article>`;

  }

  function ordersPage(){

    return `${header()}<div class="checkout-header"><h1>История заказов</h1></div>

      ${historyBody()}`;

  }

  function historyBody(inProfile=false){

    if(inProfile&&!liveRows.length&&!historyNotice&&!historyBusy)return profileEmpty();

    return `<section data-live-history>${inProfile&&liveRows.length?'<h2>История заказов</h2>':''}

        ${historyNotice?`<p class="notice" role="status">${esc(historyNotice)}</p>`:''}

        ${historyBusy&&!liveRows.length?'<p role="status">Загружаем заказы…</p>':''}

        ${liveRows.map(liveCard).join('')}

        ${!historyBusy&&!historyNotice&&!liveRows.length?empty('receipt','Заказов пока нет','Здесь появятся ваши заказы ресторана.','В меню'):''}

        ${!historyBusy?`<button class="secondary" data-action="refresh-orders">Обновить</button>${historyNext?'<button class="secondary" data-action="more-orders">Показать ещё</button>':''}`:''}

      </section>`;

  }

  async function loadHistory(more=false,cancelId=null){

    if(!['orders','profile'].includes(page)||historyBusy)return;

    const epoch=++historyEpoch;

    clearTimeout(historyTimer);historyBusy=true;historyNotice='';

    const current=()=>epoch===historyEpoch&&['orders','profile'].includes(page);

    try{

      if(!await UnagiCustomer.resume())throw Error('Для просмотра заказов войдите в профиль.');

      if(!current())return;

      if(cancelId){

        try{await UnagiCustomer.order('/cancel',{id:cancelId});}

        catch(e){if(current())historyNotice=e.message;}

      }

      const data=await UnagiCustomer.order('/history',{before:more?historyNext:null});

      if(!current())return;

      if(!Array.isArray(data.orders))throw Error('Не удалось получить историю.');

      liveRows=more?[...liveRows,...data.orders]:data.orders;

      historyNext=data.next;



    }catch(e){

      if(!current())return;

      if(e.status===401)liveRows=[];

      liveRows=liveRows.map(o=>({...o,canCancel:false,stale:true}));

      historyNotice=e.message||'Нет связи с рестораном.';

    }finally{

      if(current()){

        historyBusy=false;

        if(!modal){

          const history=page==='profile'&&document.querySelector('[data-live-history]');

          if(history&&UnagiCustomer.signedIn)history.outerHTML=historyBody(true);

          else render();

        }

        if(liveRows.length<=10&&liveRows.some(o=>!['closed','cancelled','rejected'].includes(o.status))){

          const poll=()=>{if(!current())return;if(document.hidden||modal)historyTimer=setTimeout(poll,4000);else loadHistory();};

          historyTimer=setTimeout(poll,liveRows.some(o=>o.pending)?3500:20000);

        }

      }

    }

  }



  // Keep the menu anchored when the cover makes room for the cart.

  function coverHeight(){

    return $('.menu-cover')?.offsetHeight||0;

  }

  function restoreMenuScroll(scroll,previousHeight){

    const height=coverHeight();

    window.scrollTo(0,scroll+(scroll&&previousHeight&&height?height-previousHeight:0));

  }

  function render() {

    hideAddress();



    const scroll = window.scrollY,previousHeight=coverHeight(),listScroll=nativeMenuScroll()?.scrollTop||0;

    const categoriesScroll = $('.categories')?.scrollLeft || 0;

    const content = {menu:menuPage,cart:cartPage,profile:profilePage,account:accountPage,orders:ordersPage}[page];

    videoObserver.disconnect();

    $('#app').innerHTML = `<main class="page ${page==='menu'?((summary().count?'store-page has-cart':'store-page')+(!search?' menu-touch-scroll':'')):''}">${content()}</main>${floatingCart()}`;

    if(page==='account')window.UnagiCustomer?.mount();

    if(page==='profile')queueMicrotask(()=>loadLoyalty());

    paintTracking();watchCover();observeVideos();

    centerParent('instant');

    const rail=$('.store-categories');

    if(rail){

      rail.scrollLeft=categoriesScroll;

      for(const strip of document.querySelectorAll('.parent-tabs,.store-categories'))strip.addEventListener('wheel',event=>{

        if(!wideMenu()||event.ctrlKey||Math.abs(event.deltaX)>=Math.abs(event.deltaY))return;

        const before=strip.scrollLeft;

        strip.scrollLeft+=event.deltaY*(event.deltaMode===1?20:1);

        if(strip.scrollLeft!==before)event.preventDefault();

      },{passive:false});

    }

    mountNativeMenu();

    restoreMenuScroll(scroll,previousHeight);

    nativeMenuScroll()?.scrollTo({top:listScroll,behavior:'instant'});

    updateDelivery();



  }

  let historyOrigin='menu';

  function navigate(next) {

    if(next==='profile'&&page!=='profile')loyaltyCard={phone:'',data:null,busy:false};

    if(next==='orders' && page!=='orders') historyOrigin=page;

    if(next!=='orders' && next!=='cart') receipt=null;

    clearTimeout(historyTimer);historyEpoch++;historyBusy=false;liveRows=[];historyNotice='';historyNext=null;

    if(next==='menu'||next==='orders')trackOrders();

    if(next==='profile'||next==='orders'){queueMicrotask(()=>loadHistory());}

    if(next==='cart'){verifiedCash=null;cashMessage='';basketSection='';if(fulfillment==='delivery'&&addressId)clearEstimate();}

    page=next; search=''; closeModal(); render(); window.scrollTo(0,0); }

  function persistCart(){if(!Object.keys(cart).length){resetDraft();cutlery=1;save('cutlery',1);fulfillment=null;save('fulfillment',null);}selections=Object.fromEntries(Object.entries(selections).filter(([id])=>cart[id]));

    save('modifiers',{revision:optionRevision,items:selections});save('cart',cart);save('cartPrices',Object.fromEntries(configuredProducts().filter(p=>cart[p.id]).map(p=>[p.id,p.price])));}

  function changeCart(id, delta) {

    const product = configuredProducts().find(p => p.id === id);

    if (!product || (!product.available&&!product.canAddToCart)) return;

    if(delta>0&&!cart[id]&&Object.keys(cart).length>=50){toast('В корзине может быть до 50 разных позиций');return;}

    cartQuote=null;cartNotice='';quoteBusy=false;quoteGeneration++;

    cart[id] = Math.max(0,Math.min(D.RULES.maxQuantity,(cart[id]||0)+delta));

    if (!cart[id]) delete cart[id];

    persistCart();

    if(modal?.type==='product')closeModal();

    render();

  }



  function closeModal() { sheetGesture=null; document.querySelectorAll('.sheet video').forEach(v=>v.pause());modal=null; $('#modal-root').innerHTML='';observeVideos(); document.body.classList.remove('no-scroll'); if (lastFocus?.isConnected) lastFocus.focus({preventScroll:true}); }

  function pullHandle(action,label){

    return `<button type="button" class="pull-handle" data-action="${action}" aria-label="${label}"></button>`;

  }

  let sheetGesture=null;

  $('#modal-root').addEventListener('touchstart',event=>{

    const sheet=event.target.closest('.dish-description,.sheet');

    if(sheetGesture)endSheetGesture(true);

    if(!sheet||sheet.closing||event.touches.length!==1||event.target.closest('input,textarea,select'))return;

    const handle=event.target.closest('.pull-handle');

    const list=event.target.closest('.extra-list,.dish-description article,.dish-head')||sheet;

    if(!handle&&list.scrollTop>1)return;

    const moving=sheet.querySelector('.extras-layer');

    const mode=moving?.progress>0&&moving.progress<1?'resume':modal?.extras?'collapse':sheet.querySelector('.extras-preview')?'expand':sheet.matches('.product-sheet')?'product':'dismiss';



    const t=event.touches[0];

    sheetGesture={sheet,mode,x:t.clientX,y:t.clientY,id:t.identifier,dy:0,dragging:false,time:performance.now()};

  },{passive:true});

  $('#modal-root').addEventListener('touchmove',event=>{

    const g=sheetGesture;if(!g)return;

    if(event.touches.length!==1){endSheetGesture(true);return;}

    const t=[...event.touches].find(t=>t.identifier===g.id);if(!t)return;

    if(g.mode==='resume'){

      if(Math.abs(t.clientY-g.y)<8)return;

      g.mode=t.clientY>g.y?'collapse':'expand';

    }

    const dy=(t.clientY-g.y)*(g.mode==='expand'?-1:1),dx=Math.abs(t.clientX-g.x);

    if(!g.dragging){

      if(Math.max(dx,Math.abs(dy))<8)return;

      if(dx>Math.abs(dy)*1.25){

        if(t.clientX<g.x||!['product','expand'].includes(g.mode)){sheetGesture=null;return;}

        g.mode='right';

      }else{

        if(g.mode==='product'||dy<0){sheetGesture=null;return;}

        if(dy<dx*1.25)return;

      }

      g.dragging=true;

      if(g.mode==='expand'||g.mode==='collapse'){

        g.panel=prepareExtras(g.sheet);

        g.distance=g.panel.distance;

        g.start=g.panel.progress;

      }

    }

    if(event.cancelable)event.preventDefault();

    g.dy=Math.max(0,dy);

    if(g.panel){

      moveExtras(g.panel,g.start+(g.y-t.clientY)/g.distance);

    }

    if(!g.panel){

      g.travel=g.mode==='right'?Math.max(0,t.clientX-g.x):g.dy;

      g.sheet.style.transition='none';

      g.sheet.style.translate=g.mode==='right'?`${g.travel}px 0`:`0 ${g.travel}px`;

    }

  },{passive:false});

  function endSheetGesture(cancelled=false){

    const g=sheetGesture;sheetGesture=null;

    if(!g?.dragging||!g.sheet.isConnected)return;

    if(g.panel){

      const changed=!cancelled&&(g.dy>g.distance*.23||g.dy>38&&performance.now()-g.time<350);

      const open=cancelled?!!modal.extras:changed?g.mode==='expand':g.panel.progress>=.5;

      settleExtras(g.panel,open);

      return;

    }

    const sheet=g.sheet;

    const right=g.mode==='right';

    const size=right?sheet.clientWidth:sheet.clientHeight;

    const dismiss=!cancelled&&(g.travel>=Math.min(90,size*.28)||g.travel>=45&&performance.now()-g.time<220);

    const target=dismiss?Math.max(g.travel,size+30):0;

    sheet.closing=dismiss;

    sheet.style.transition=matchMedia('(prefers-reduced-motion:reduce)').matches?'none':'translate .2s ease-out';

    sheet.style.translate=right?target+'px 0':'0 '+target+'px';

    if(!dismiss)return;

    const finish=()=>{

      if(!sheet.isConnected)return;

      if(sheet.matches('.dish-description')){

        sheet.close();

        sheet.style.translate=sheet.style.transition='';

        sheet.closing=false;

      }else closeModal();

    };

    Promise.allSettled(sheet.getAnimations().filter(a=>a.transitionProperty==='translate').map(a=>a.finished)).then(finish);

  }

  $('#modal-root').addEventListener('touchend',()=>endSheetGesture(),{passive:true});

  $('#modal-root').addEventListener('touchcancel',()=>endSheetGesture(true),{passive:true});

  function showSheet(content, actions = '') {

    document.querySelectorAll('.menu-video').forEach(v=>v.pause());

    if (!modal) lastFocus = document.activeElement;

    $('#modal-root').innerHTML = `<div class="modal-overlay${modal?.type==='product'?' product-screen':''}"><section class="sheet ${modal?.type==='product'?'product-sheet':''}" role="dialog" aria-modal="true" aria-label="${modal?.type === 'product' ? 'Описание блюда' : 'Информация'}" tabindex="-1">${modal?.type==='product'?'':pullHandle('close','Закрыть окно')}${content}${actions}</section></div>`;

    document.body.classList.add('no-scroll'); const sheet=document.querySelector('.sheet');sheet.focus({preventScroll:true});observeVideos();

    if(sheet?.querySelector('.menu-video')){

      const poster=sheet.querySelector('.first-frame');

      poster.onerror=()=>poster.remove();

      sheet.classList.add('is-opening');

      selectVisibleVideo();

      const slide=sheet.getAnimations().find(a=>a.animationName==='product-enter-right');

      const finish=()=>{sheet.classList.remove('is-opening');if(sheet.isConnected)selectVisibleVideo();};

      if(slide)slide.finished.then(finish,finish);else requestAnimationFrame(finish);

    }

  }

  function renderProductModal(id,trigger) {

    const p=products.find(p=>p.id===id); if(!p) return;

    if (!modal) lastFocus = document.activeElement;

    if(trigger)lastFocus=trigger;

    const defaults=(p.modifierGroups||[]).flatMap((g,gi)=>g.items.flatMap((m,mi)=>{

      const n=m.restrictions?.defaultQuantity||m.restrictions?.minQuantity;

      return n&&!m.isHidden?[[gi,mi,n]]:[];

    }));

    modal={type:'product',id,selection:selections[id]||defaults};

    const media=p.video?productVideo(p):`<div class="dish-photo">${p.image?`<img src="${esc(p.image)}" alt="">`:UnagiArt(p.art)}</div>`;

    const nutrition=p.nutritions;

    const per100=value=>Number.isFinite(value)?Number((value*100).toFixed(1)).toLocaleString('ru'):'—';

    const facts=nutrition?`На 100 г · ${per100(nutrition.energy)} ккал · Б ${per100(nutrition.proteins)} · Ж ${per100(nutrition.fats)} · У ${per100(nutrition.carbs)}`:p.calories!=null?`${esc(p.calories)} ккал на 100 ${p.category==='drinks'?'мл':'г'}`:'КБЖУ не указаны';

    showSheet(`${media}

      <header class="dish-head">



      <h2>${esc(p.name)}</h2>

      <div class="dish-facts">${facts}</div>

      <button class="dish-more" data-action="dish-more" aria-haspopup="dialog">Состав ${icon('down')}</button></header>

      <footer class="dish-buy">${dishBuy(p)}</footer>

      <dialog class="dish-description" aria-labelledby="description-title">

        <div class="description-bar">${pullHandle('description-back','Вернуться к блюду')}Состав</div>

        <article tabindex="0">

          <h2 id="description-title">${esc(p.name)}</h2>

          ${meta(p)?`<p class="composition-weight">${meta(p)}</p>`: ''}

          ${p.description?`<p>${esc(p.description)}</p>`:''}

          ${p.ingredients?`<h3>Состав</h3><p>${esc(p.ingredients)}</p>`:p.description?'':'<p>Состав уточняйте у ресторана</p>'}

          ${p.allergens?`<h3>Аллергены</h3><p>${esc(p.allergens)}</p>`:''}

        </article>

      </dialog>`);

    const sheet=$('.product-sheet');

    if(sheet?.querySelector('.extras-layer'))moveExtras(prepareExtras(sheet),0);

  }

  function extraImage(m,g){

    const norm=s=>s.toLowerCase().replace(/^[-\s]+/,'').trim();

    const name=norm(m.name||'');

    const photo=m.image||products.find(x=>x.image&&(x.productId===m.id||norm(x.name)===name))?.image;

    if(photo)return `<img class="extra-art" src="${esc(photo)}" alt="">`;

    const index=/палочк/i.test(g.name)?14:/закускам/i.test(g.name)?11:/кетчуп|кисло|шрирач/.test(name)?0:/сырн/.test(name)?1:/чесноч|майон/.test(name)?2:/барбекю|соус/.test(name)?3:/огур/.test(name)?5:/фри/.test(name)?6:/наггет/.test(name)?7:/молоко|сливк/.test(name)?8:/сироп|карамел/.test(name)?9:/сок|напит/i.test(g.name)?10:/моцарел/.test(name)?12:/пепперони/.test(name)?13:/ролл/i.test(g.name)||/дракон|бекон|крабом|^рио$|филадельфи/.test(name)?4:null;

    return index===null?`<span class="extra-art extra-symbol">${icon('bag')}</span>`:`<span class="extra-art art-${index}"></span>`;

  }

  function prepareExtras(sheet){

    const panel=sheet.querySelector('.extras-layer');

    cancelAnimationFrame(panel.frame);

    const preview=sheet.querySelector('.extras-preview');

    const grid=panel.querySelector('.extra-grid');

    const gridTop=grid.getBoundingClientRect().top-panel.getBoundingClientRect().top+panel.querySelector('.extra-list').scrollTop;

    panel.distance=Math.max(1,preview.offsetTop+32-gridTop);

    panel.progress??=modal.extras?1:0;

    return panel;

  }

  function moveExtras(panel,value){

    const progress=panel.progress=Math.max(0,Math.min(1,value));

    panel.offset=(1-progress)*panel.distance;

    const style=panel.closest('.product-sheet').style;

    style.setProperty('--lift',-progress*panel.distance+'px');

    style.setProperty('--shift',panel.offset+'px');

    const reveal=Math.min(1,progress*3);

    style.setProperty('--reveal',reveal);

    style.setProperty('--heading',Math.min(1,Math.max(0,(progress-.34)*3)));

    style.setProperty('--soften',10*(1-reveal)+'px');

    style.setProperty('--fade',Math.min(1,panel.offset/145));

  }

  function settleExtras(panel,open){

    const sheet=panel.closest('.product-sheet');

    const from=panel.progress,to=open?1:0,start=performance.now();

    const duration=matchMedia('(prefers-reduced-motion:reduce)').matches?0:340*Math.sqrt(Math.abs(to-from));

    function tick(now){

      if(!panel.isConnected)return;

      const t=duration?Math.min(1,Math.max(0,(now-start)/duration)):1;

      moveExtras(panel,from+(to-from)*(1-(1-t)**3));

      if(t<1){panel.frame=requestAnimationFrame(tick);return;}

      modal.extras=open;

      sheet.classList.toggle('extras-open',open);

      panel.inert=!open;

      if(!open)panel.querySelector('.extra-list').scrollTop=0;

      sheet.querySelector('.dish-head').inert=open;

      sheet.querySelector('.video-sound')?.toggleAttribute('inert',open);

      const preview=sheet.querySelector('.extras-preview');

      preview.inert=open;

      const buy=sheet.querySelector('.dish-order [data-action="show-extras"]');

      if(buy)buy.disabled=open;

      (open?panel.querySelector('h2'):preview).focus({preventScroll:true});

    }

    tick(start);

  }

  function toggleExtras(open){

    if(modal?.type!=='product'||!$('.extras-layer'))return;

    settleExtras(prepareExtras($('.product-sheet')),open);

  }

  function refreshExtras(){

    const previous=new Map([...document.querySelectorAll('.extra-tile')].map(el=>[el.querySelector('button').dataset.key.split(',').slice(0,2).join(','),el.getBoundingClientRect()]));

    const top=$('.extra-list')?.scrollTop||0;

    $('.dish-buy').innerHTML=dishBuy(products.find(p=>p.id===modal.id));

    if($('.extra-list'))$('.extra-list').scrollTop=top;

    document.querySelectorAll('.extra-grid').forEach(grid=>{

      const tiles=[...grid.querySelectorAll('.extra-tile')];

      const selected=tiles.filter(el=>el.classList.contains('picked'));

      tiles.forEach(el=>{

        if(el.classList.contains('picked'))return;

        let x=0,y=0;

        selected.forEach(other=>{

          const dx=el.offsetLeft-other.offsetLeft,dy=el.offsetTop-other.offsetTop;

          if(Math.abs(dx)<el.offsetWidth*1.6&&Math.abs(dy)<el.offsetHeight*1.6){

            x+=Math.sign(dx)*5;y+=Math.sign(dy)*5;

          }

        });

        el.style.translate=Math.max(-6,Math.min(6,x))+'px '+Math.max(-6,Math.min(6,y))+'px';

      });

    });

    if(!matchMedia('(prefers-reduced-motion:reduce)').matches)document.querySelectorAll('.extra-tile').forEach(el=>{

      const old=previous.get(el.querySelector('button').dataset.key.split(',').slice(0,2).join(','));

      if(!old)return;

      const now=el.getBoundingClientRect(),style=getComputedStyle(el),base=style.transform;

      const origin=style.transformOrigin.split(' ').map(parseFloat);

      const ox=origin[0]/el.offsetWidth,oy=origin[1]/el.offsetHeight;

      const dx=old.left-now.left+(old.width-now.width)*ox;

      const dy=old.top-now.top+(old.height-now.height)*oy;

      el.animate([{transform:'translate('+dx+'px,'+dy+'px) scale('+(old.width/now.width)+','+(old.height/now.height)+') '+base},{transform:base}],{duration:320,easing:'cubic-bezier(.22,.75,.25,1)'});

    });

  }

  function dishBuy(p){

    const groups=p.modifierGroups||[],options=modal.selection;

    const price=groups.length?configuredPrice(p,options):Math.round(p.price*100);

    const editing=groups.length&&cart[p.id];

    // Only the displayed subtotal can ignore group minimums. Saving requires full validation.

    const subtotal=price??configuredPrice({...p,modifierGroups:groups.map(g=>({...g,restrictions:{...g.restrictions,minQuantity:0}}))},options);

    let hasExtras=false;

    const sections=groups.map((g,gi)=>{

      const total=options.reduce((s,[k,,n])=>s+(k===gi?n:0),0);

      const {minQuantity:min=0,maxQuantity:max=0}=g.restrictions||{};

      const tiles=[];

      g.items.forEach((m,mi)=>{

        if(m.isHidden||m.priceMinor==null)return;

        const n=options.find(([k,i])=>gi===k&&mi===i)?.[2]||0;

        const label=esc(m.name?.replace(/^[-\s]+/,'').trim()||'Добавка'),art=extraImage(m,g);

        hasExtras=true;



        const plus=(total<max||(!n&&max===1&&g.items.every(item=>!item.restrictions?.minQuantity)))&&n<(m.restrictions?.maxQuantity||max);

        const minus=n>(m.restrictions?.minQuantity||0);

        const btn=(d,enabled,body)=>`<button data-action="option" data-key="${gi},${mi},${d}" aria-label="${d>0?'Добавить':'Убрать'} ${label}" ${enabled?'':'disabled'}>${body}</button>`;

        const locked=n&&!minus&&!plus;

        const cost=m.priceMinor?money(m.priceMinor/100):n?'В составе':'Бесплатно';

        const free=m.restrictions?.freeQuantity;

        tiles.push(`<div class="extra-tile ${n?'picked':''}">

          ${btn(n&&!plus?-1:1,plus||minus,`${art}<span>${label}</span><b>${cost}${free&&m.priceMinor?' · '+free+' бесплатно':''}</b>`)}

          ${n&&!locked?`<div class="extra-step">${btn(-1,minus,icon('minus'))}<strong>${n}</strong>${btn(1,plus,icon('plus'))}</div>`:''}

        </div>`);

      });



      if(!tiles.length)return min?`<section><h3>${esc(g.name)}</h3><p>Обязательные варианты недоступны. Уточните цены в ресторане.</p></section>`:'';

      return `<section><h3>${esc(g.name?.trim()||'Дополнительно')}</h3>

        <p>${min?'Минимум '+min+' · ':''}Можно выбрать до ${max} · Выбрано ${total}</p>

        <div class="extra-grid">${tiles.join('')}</div>

        </section>`;

    }).join('');

    const count=options.reduce((sum,row)=>sum+row[2],0);

    const panel=

      hasExtras?`<button class="extras-preview" ${modal.extras?"inert":""} aria-label="Открыть добавки свайпом вверх или нажатием" data-action="show-extras"><span class="extra-hint" aria-hidden="true">${icon('down')}</span></button>

      <div class="extras-layer" ${modal.extras?'':'inert'}>

        <header class="extra-head">${pullHandle('hide-extras','Вернуться к блюду')}<h2 tabindex="-1">${esc(p.name)}</h2></header>

        <div class="extra-list">${sections}</div>

      </div>`:'';

    return `${panel}

      ${p.catalogPreview?'':'<small>Демонстрационные данные</small>'}

      ${editing?'<small>Для всех порций</small>':''}

      ${price===null?'<small>Выберите обязательные добавки</small>':''}

      <div class="dish-order">

        <button class="primary" data-action="${price===null?'show-extras':groups.length?'save-options':'add'}" data-id="${esc(p.id)}" aria-live="polite" aria-label="${price===null?'Выберите добавки':(editing?'Сохранить добавки':'Добавить в корзину')+' '+money(price/100)}" ${price===null&&(modal.extras||!hasExtras)?'disabled':''}>${price===null?(subtotal===null?'Недоступно':icon('plus')+' '+money(subtotal/100)):editing?'Сохранить · '+money(price/100):`${icon('plus')} ${money(price/100)}`}</button>

      </div>`;

  }

  function infoSheet(title, body, actions='') { showSheet(`<div class="sheet-content legal"><div class="spacer"></div><h2>${title}</h2>${body}${actions}</div>`); modal={type:'info'}; }

  document.addEventListener('input',event=>{

    if(event.target.id==='search'){

      if($('.menu-cover')&&event.target.value)window.scrollTo(0,window.scrollY+$('.store-search').getBoundingClientRect().top-14);

      search=event.target.value.trim();videoObserver.disconnect();$('#product-grid').innerHTML=productGrid();

      nativeMenuScroll()?.scrollTo({top:0,behavior:'instant'});

      if(!search)trackCategory();

      observeVideos();}

  });

  document.addEventListener('click', event=>{

    if(Date.now()<coverSwipeUntil&&event.target.closest('.menu-cover')){event.preventDefault();return;}



    if(event.target.classList.contains('modal-overlay')){closeModal();return;}

    const button=event.target.closest('button[data-action]'); if(!button || button.disabled) return;

    event.preventDefault(); const {action,id}=button.dataset;

    if(action==='nav') navigate(button.dataset.page);

    else if(action==='profile-category'){parentId=menuParents().find(p=>p.categoryIds.includes(id))?.id||'all';navigate('menu');goToCategory(id);}

    else if(action==='push-settings')fetch('/push-settings').catch(()=>toast('Настройки недоступны'));
    else if(action==='contacts'){

      const point=selectedBranch(), contact=[point,...tracking,...liveRows].find(o=>o&&dialLink(o));

      infoSheet('Связаться с рестораном',contact?`<p>Телефон ресторана</p><a class="primary" href="tel:${contact.phone}">${contact.phone}</a>`:'<p>Телефон ресторана пока не указан.</p>');

    }

    else if(action==='history-back') navigate(historyOrigin);

    else if(action==='to-menu') {category='all';navigate('menu');}

    else if(action==='dish-more'){

      const dialog=$('.dish-description');

      dialog.showModal();

      dialog.querySelector('article').scrollTop=0;

    }

    else if(action==='description-back')$('.dish-description').close();

    else if(action==='hide-extras')toggleExtras(false);

    else if(action==='show-extras')toggleExtras(true);



    else if(action==='option'){

      const [gi,mi,d]=button.dataset.key.split(',').map(Number);

      const group=products.find(p=>p.id===modal.id).modifierGroups[gi];

      if(d>0&&group.restrictions.maxQuantity===1)modal.selection=modal.selection.filter(([k])=>k!==gi);

      const n=(modal.selection.find(([g,i])=>g===gi&&i===mi)?.[2]||0)+d;

      modal.selection=modal.selection.filter(([g,i])=>g!==gi||i!==mi);

      if(n)modal.selection.push([gi,mi,n]);

      refreshExtras();

    }

    else if(action==='save-options'){

      if(configuredPrice(products.find(p=>p.id===id),modal.selection)===null)return;

      selections[id]=modal.selection;

      changeCart(id,cart[id]?0:1);

    }

    else if(action==='add' || action==='remove') changeCart(id,action==='add'?1:-1);

    else if(action==='rail-prev'||action==='rail-next'){

      const rail=button.parentElement;

      rail.scrollBy({left:(action==='rail-next'?1:-1)*rail.clientWidth*.7,behavior:scrollBehavior()});

    }

    else if(action==='parent') selectParent(id);

    else if(action==='category') goToCategory(id);

    else if(action==='sets') goToCategory(UnagiMenu.categories.find(c=>c[1].toLowerCase().includes('сеты'))?.[0]||'all');

    else if(action==='focus-search') {$('#search').scrollIntoView({behavior:'smooth',block:'center'});$('#search').focus();}

    else if(action==='reset-search') {search='';category='all';render();}

    else if(action==='product') renderProductModal(id,button);

    else if(action==='close') closeModal();

    else if(action==='refresh-orders')loadHistory();

    else if(action==='more-orders')loadHistory(true);

    else if(action==='ask-cancel'&&!historyBusy){

      const o=liveRows.find(r=>r.id===id&&r.canCancel);

      if(o)infoSheet('Отменить заказ № '+esc(o.number||id.slice(0,8))+'?','<p>Отмена возможна, пока ресторан не подтвердил заказ.</p>',

        '<button class="primary" data-action="cancel-live" data-id="'+esc(id)+'">Да, отменить</button><button class="secondary" data-action="close">Оставить заказ</button>');

    }

    else if(action==='cancel-live'&&!historyBusy){closeModal();loadHistory(false,id);}

    else if(action==='cash-status')cashCheckout();

    else if(action==='cash-close'){receipt=null;navigate('menu');}

    else if(action==='checkout') {navigate('cart');checkCatalogCart();}

    else if(action==='cart-options')infoSheet('Корзина',`<button class="list-button" data-action="refresh-catalog">Обновить меню и цены</button><button class="list-button danger" data-action="clear-cart">Очистить корзину</button>`);

    else if(action==='refresh-catalog') {closeModal();refreshCatalog();}

    else if(action==='back') navigate('cart');

    else if(action==='branches') branchSheet();

    else if(action==='select-branch'){

      if(!availableBranches().some(b=>b.id===id))return;

      clearEstimate();branchId=id;save('branch.unagi-1',id);closeModal();

      $('.topbar').outerHTML=header();

    }

    else if(action==='mode') {if(!['pickup','delivery'].includes(id))return;fulfillment=id;save('fulfillment',{choice:id});if(modal?.type==='info')closeModal();render();}

    else if(action==='cutlery-minus' || action==='cutlery-plus') {cutlery=Math.max(0,Math.min(10,cutlery+(action==='cutlery-plus'?1:-1)));save('cutlery',cutlery);render();}

    else if(action==='install-site') installSite();

    else if(action==='about') infoSheet('UNAGI','<p>Меню ресторана, доставка и самовывоз. Заказы отправляются в iiko, а их статус и история доступны в профиле.</p><p>Доступные способы получения и оплаты показываются при оформлении заказа.</p>');

    else if(action==='appearance'){

      appearance=id;

      save('appearance',appearance);

      applyTheme(brandTheme);

      document.querySelectorAll('[data-action="appearance"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===appearance)));

    }

    else if(action==='settings') infoSheet('Настройки',`<h3 class="appearance-title">Тема приложения</h3>

      <div class="appearance" role="group" aria-label="Тема приложения">

        <button data-action="appearance" data-id="auto" aria-pressed="${appearance==='auto'}">Авто</button>

        <button data-action="appearance" data-id="dark" aria-pressed="${appearance==='dark'}">Тёмная</button>

        <button data-action="appearance" data-id="light" aria-pressed="${appearance==='light'}">Светлая</button>

      </div><p>В режиме «Авто» светлая тема включается на восходе, тёмная — на закате во Владикавказе.</p>`);

    else if(action==='conditions') infoSheet('Доставка и самовывоз','<p>Выберите способ получения в корзине. Для доставки укажите адрес: система проверит зону, рассчитает стоимость и доступные скидки.</p><p>Условия зависят от выбранной точки и состава заказа. Итоговая сумма показывается перед отправкой заказа.</p>');

    else if(action==='clear-cart') infoSheet('Очистить корзину?','<p>Все блюда будут удалены из текущей корзины.</p>','<button class="primary" data-action="confirm-clear-cart">Да, очистить</button><div class="spacer"></div><button class="secondary" data-action="close">Оставить блюда</button>');

    else if(action==='confirm-clear-cart') {quoteGeneration++;quoteBusy=false;cartQuote=null;cartNotice='';cart={};persistCart();closeModal();render();}

  });

  document.addEventListener('keydown',event=>{

    if($('.dish-description[open]'))return;

    if(event.key==='Escape'&&modal&&!$('.dish-description[open]')){if(modal.extras)toggleExtras(false);else closeModal();}

    if(event.key==='Tab' && modal){const list=[...$('.sheet').querySelectorAll('button:not(:disabled):not(dialog *),input,textarea,[tabindex="0"]')];const first=list[0],last=list[list.length-1];if(event.shiftKey && (document.activeElement===first || document.activeElement===$('.sheet'))){event.preventDefault();last?.focus();}else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}}

  });

  window.UnagiApp={back(){if($('.dish-description[open]')){$('.dish-description').close();return true;}if(modal?.extras){toggleExtras(false);return true;}if(modal){closeModal();return true;}if(page==='account'){navigate('profile');return true;}if(page==='orders'){navigate(historyOrigin);return true;}if(page==='checkout'){navigate('cart');return true;}if(page!=='menu'){navigate('menu');return true;}if(search||parentId!==(menuParents()[0]?.id||'all')||(category!=='all'&&!$('.parent-tabs'))){search='';category='all';parentId='all';render();window.scrollTo(0,0);return true;}return false;}};

  document.addEventListener('visibilitychange',loadBranches);

  window.addEventListener('focus',loadBranches);

  setInterval(loadBranches,60000);

  render(); loadBranches();trackOrders(); if(storageFailed)toast('Хранилище недоступно: данные могут не сохраниться');

})();



