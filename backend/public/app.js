/* No credentials, secrets, or session tokens are stored in localStorage. */
(() => {
  'use strict';
  const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const rub=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(Number(n||0)/100);
  const orderMoney=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:n%100?2:0}).format(Number(n||0)/100);
  const orderDate=s=>new Date(s).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'});
  const date=s=>new Date(s).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
  const labels={scheduled:'Предзаказ',dinein:'В зале',sent:'Отправлено',pending:'В очереди',unknown:'Неизвестно',failed:'Ошибка',sending:'Проверяем отправку',unconfirmed:'Ждёт звонка',rejected:'Ошибка создания',review:'Проверить сумму',delivered:'Доставлен',closed:'Закрыт',new:'Новый',accepted:'Принят',preparing:'Готовится',ready:'Готов',delivering:'Доставляется',completed:'Выполнен',cancelled:'Отменён',transferred:'Перенесён на другую точку',unpaid:'Не оплачен',paid:'Оплачен',refunded:'Возвращён',delivery:'Доставка',pickup:'Самовывоз',dinein:'В зале',pending:'В очереди',sending:'Отправка',sent:'Отправлено',unknown:'Результат неизвестен',owner:'Владелец',manager:'Управляющий',operator:'Оператор',analyst:'Аналитик',platform:'Разработчик',cash:'Наличные',card:'Карта',sbp:'СБП',qr:'QR-код',manual:'Ручное подтверждение'};
  const label=s=>Object.hasOwn(labels,s)?labels[s]:s;
  const portal='business';
  const portalTitle=()=> 'Кабинет бизнеса';
  const technical=(...args)=>['platform','owner'].includes(user.role)?field(...args):'';
  let user=null,tenant='unagi',tenants=[],overview=null,page='overview',mode='live',themeRecord=null,modalSubmit=null,toastTimer;
  let delays=[],syncInfo=null;
  let orderFilters={number:'',branch:'',from:'',to:'',fulfillment:'',payment:''},orderStatuses=[],orderPage=1,orderRequest=0,reportDrill=null;
  const moscowToday=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
  let filters={from:moscowToday.slice(0,8)+'01',to:moscowToday};
  let guestViews={};
  const viewKey=()=> 'unagi.business.v1.'+JSON.stringify([user.id,user.role]);
  function readViews(){
    try{return JSON.parse(sessionStorage.getItem(viewKey()))||{};}catch{return {};}
  }
  function remember(){
    if(!user?.id)return;
    try{
      const views=readViews();
      views.last=tenant;
      views['tenant:'+tenant]={page,mode,orderFilters,orderStatuses,orderPage,reportDrill,filters,selectedBrand,guestViews};
      sessionStorage.setItem(viewKey(),JSON.stringify(views));
    }catch{ /* Storage may be disabled in a private tab. */ }
  }
  function restore(initial=false){
    const views=readViews();
    if(initial&&user.role==='platform'&&tenants.some(t=>t.id===views.last))tenant=views.last;
    const v=views['tenant:'+tenant]||{};
    const pages=[...nav.map(n=>n[0]),'segments','guestSync'];
    page=pages.includes(v.page)&&allowed(v.page)?v.page:'overview';
    mode=v.mode==='sandbox'?'sandbox':'live';
    orderFilters=v.orderFilters||{};
    orderStatuses=Array.isArray(v.orderStatuses)?v.orderStatuses.filter(s=>orderStatusOptions.includes(s)):[];
    orderPage=Number.isSafeInteger(v.orderPage)&&v.orderPage>0?v.orderPage:1;
    reportDrill=v.reportDrill||null;
    const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d);
    filters=validDate(v.filters?.from)&&validDate(v.filters?.to)?v.filters:{from:moscowToday.slice(0,8)+'01',to:moscowToday};
    selectedBrand=v.selectedBrand||'';
    guestViews=v.guestViews||{};
  }
  function forgetViews(){
    try{sessionStorage.removeItem(viewKey());sessionStorage.removeItem(viewKey()+'.controls');}catch{}
  }
  const nav=[['overview','Обзор'],['orders','Заказы'],['reports','Аналитика'],['brands','Бренды и точки'],['legalEntity','Продавцы'],['catalog','Меню'],['guests','Гости'],['segments','Сегментация'],['push','Уведомления'],['loyalty','Лояльность'],['appSettings','Настройки'],['appearance','Оформление'],['couriers','Курьеры'],['team','Сотрудники'],['billing','Тариф и счета'],['integrations','Интеграции'],['audit','Журнал действий'],['security','Безопасность'],['deletionRequests','Удаление аккаунтов'],['tenants','Бизнесы'],['invitations','Приглашения'],['guestSync','Синхронизация'],['mail','Письма']];
  function allowed(key){if(['tenants','mail','invitations','guestSync'].includes(key))return user.role==='platform';if(key==='integrations')return ['platform','owner'].includes(user.role);if(['couriers','team','billing','guests','segments'].includes(key))return ['platform','owner'].includes(user.role);if(['reports'].includes(key))return ['platform','owner','manager','analyst'].includes(user.role);if(['appSettings','audit','billing','push','loyalty','appearance','brands','legalEntity','deletionRequests'].includes(key))return ['platform','owner','manager'].includes(user.role);return true;}
  function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4000);}
  async function api(path,options={}){
    const headers={...(options.body?{'content-type':'application/json'}:{}),...(user?{'x-csrf-token':user.csrf}:{}),...options.headers};
    const response=await fetch('/api'+path,{credentials:'same-origin',...options,headers,body:options.body?JSON.stringify(options.body):undefined});
    return UnagiResponse(response);
  }
  const endpoint=tail=>'/admin/'+encodeURIComponent(tenant)+'/'+tail;
  const pill=(text,type='')=>`<span class="pill ${type}">${esc(text)}</span>`;
  const button=(text,action,extra='',primary=false)=>`<button class="btn ${primary?'primary':''}" data-action="${action}" ${extra}>${text}</button>`;
  const notice=(title,text,warn=false)=>`<div class="notice ${warn?'warning':''}"><span>ⓘ</span><div><strong>${esc(title)}</strong>${esc(text)}</div></div>`;
  function table(headers,records){return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${records.map(r=>'<tr>'+r.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;}
  function panel(title,body,action=''){return `<section class="panel"><div class="panel-head"><h2>${esc(title)}</h2>${action}</div>${body}</section>`;}
  function heading(title,description,actions=''){return `<div class="page-head"><div><div class="eyebrow">${user.role==='platform'?'Разработчик / управление платформой':'Владелец / мой бизнес'}</div><h1>${esc(title)}</h1><p class="sub">${esc(description)}</p></div><div class="actions">${actions}</div></div>`;}
  let voiceScope='';
  function drawPhone(){
    const el=$('#mango-phone');
    if(!el)return;
    const state=UnagiAdmin.phoneState();
    el.replaceChildren();
    function control(text,action){
      const btn=document.createElement('button');btn.className='btn';btn.textContent=text;
      btn.onclick=async()=>{btn.disabled=true;try{
        if(action==='online'){
          const g=await api(endpoint('mango/voice'),{method:'POST',body:{}});
          if(el.isConnected&&voiceScope===tenant)await UnagiAdmin.phoneOn(g);
        }else if(action==='offline')await UnagiAdmin.phoneOff();
        else{
          await UnagiAdmin.phoneAction(action);
          if(action==='mute')controlSwap(btn,'Включить звук','unmute');
          if(action==='hold')controlSwap(btn,'Вернуть','unhold');
          if(action==='unmute')controlSwap(btn,'Микрофон выкл.','mute');
          if(action==='unhold')controlSwap(btn,'Удержать','hold');
        }
      }catch{toast('Проверьте подключение телефона и доступ к микрофону');}finally{btn.disabled=false;}};
      el.append(btn);return btn;
    }
    function controlSwap(old,text,action){if(old.isConnected)old.replaceWith(control(text,action));}
    if(state==='talking'){control('Микрофон выкл.','mute');control('Удержать','hold');control('Завершить','hangup');}
    else if(state==='offline')control('Выйти на линию','online');
    else if(state==='ringing'){control('Ответить','answer');control('Отклонить','decline');}
    else control(state==='connecting'?'Подключение…':'На линии · отключить','offline');
  }
  window.addEventListener('unagi-phone',drawPhone);
  let mangoTimer,mangoGeneration=0;
  const openedCalls=new Set(),hiddenCalls=new Set();
  function stopCalls(){
    mangoGeneration++;clearTimeout(mangoTimer);$('#mango-test')?.remove();$('#incoming-mango')?.remove();
  }
  async function showCall(c){
    if($('#modal dialog'))return toast('Сначала завершите работу с открытой карточкой');
    openedCalls.add(c.entry);
    if(c.orders.length===1)return orderDialog(c.orders[0].id);
    if(c.orders.length)return dialog('Текущие заказы',c.orders.map(o=>button('Заказ № '+esc(o.number),'order','data-id="'+esc(o.id)+'"')).join(''));
    if(tenant==='unagi'||c.demo)return phoneOrder(c);
    const path=endpoint('mango/draft');
    dialog('Новый заказ по телефону',notice(c.number,'Черновик не отправляется в iiko.')+
      field('name','Имя',c.name,'text','required maxlength="100"')+field('address','Адрес','','text','maxlength="400"')+
      '<label class="field"><span>Состав заказа и комментарий</span><textarea required maxlength="2000" name="items"></textarea></label>',
      'Сохранить черновик',async f=>{await api(path,{method:'POST',body:{...formData(f),id:c.id}});close();toast('Черновик сохранён');});
  }
  async function phoneOrder(c){
    const scope=tenant,cart=new Map(),apiRoot='/public/'+encodeURIComponent(scope);
    const point=overview.branches.find(b=>b.id==='point-1')?.data.name||'Первая точка';
    let menu,streets=[],quote=null,revision=0;
    const form=dialog(c.demo?'Тестовый заказ · без отправки':'Заказ по телефону',notice(c.number,point+' · оплата наличными')+
      '<div class="form-grid">'+field('name','Имя',c.name,'text','required maxlength="100"')+
      select('mode','Получение','pickup',[['pickup','Самовывоз'],['delivery','Доставка']])+
      '<div id="call-address" hidden>'+field('street','Улица','','text','list="streets" autocomplete="off"')+'<datalist id="streets"></datalist>'+select('house','Дом','',[['','Выберите улицу']])+field('flat','Квартира','','text','maxlength="20"')+'</div>'+
      field('cutlery','Приборы','1','number','min="0" max="10" required')+'</div>'+
      field('search','Меню','','search','placeholder="Найти блюдо" autocomplete="off"')+
      '<div id="call-menu">Загрузка меню…</div><h3>Корзина</h3><div id="call-basket"></div>'+
      field('note','Комментарий','','text','maxlength="250"')+
      '<p id="call-total" role="status"></p>'+(c.demo?'':'<button type="button" class="btn" id="call-save">Сохранить черновик</button>'),
      'Проверить сумму',async f=>{
        if(!cart.size)throw Error('Добавьте блюдо');
        const b=formData(f),delivery=b.mode==='delivery';
        if(delivery&&!b.house)throw Error('Выберите улицу и дом из списка');
        const items=[...cart.values()].map(v=>v.line);
        if(!quote){
          const version=revision;
          const params=new URLSearchParams({items:JSON.stringify(items),revision:menu.revision,...(delivery?{addressId:b.house,preferred:'point-1'}:{})});
          const result=await api(apiRoot+'/catalog-quote/unagi-1?'+params);
          if(version!==revision||!f.isConnected)return;
          if(delivery&&result.delivery?.branchId!=='point-1')throw Error('Адрес относится к другой точке');
          quote={branchId:'point-1',revision:menu.revision,items,mode:b.mode,totalMinor:result.totalMinor??result.subtotalMinor,cutlery:Number(b.cutlery),comment:b.note,...(delivery?{addressId:b.house,flat:b.flat}:{})};
          total.textContent='Блюда '+rub(result.subtotalMinor)+(delivery?' · доставка '+rub(result.deliveryFeeMinor):'')+' · итого '+rub(quote.totalMinor);
          submit.textContent=c.demo?'Завершить тест':'Подтвердить заказ';
          return;
        }
        if(c.demo){close();toast('Тест завершён. Заказ не отправлен.');return;}
        if(!await UnagiAdmin.confirmAction('Отправить заказ в iiko?',c.number+' · '+point+' · '+rub(quote.totalMinor),'Отправить'))return;
        if(!f.isConnected||tenant!==scope)return;
        const result=await api(endpoint('mango/order'),{method:'POST',body:{call:c.id,name:b.name,confirm:true,basket:quote}});
        close();toast('Статус заказа · '+label(result.status));await orderDialog(result.id);
      });
    const fields=form.elements,submit=form.querySelector('[type=submit]'),total=$('#call-total'),menuBox=$('#call-menu'),basket=$('#call-basket');
    const reset=()=>{revision++;quote=null;submit.textContent='Проверить сумму';total.textContent='';};
    form.addEventListener('input',reset);
    function draw(){
      reset();
      basket.replaceChildren();
      for(const [id,v] of cart){
        const row=document.createElement('div');row.className='call-row';
        row.innerHTML='<span>'+esc(v.name)+'</span><button type="button" class="btn">−</button><b>'+v.line[1]+'</b><button type="button" class="btn">+</button>';
        row.querySelector('button').onclick=()=>{if(--v.line[1]===0)cart.delete(id);draw();};
        row.lastElementChild.onclick=()=>{if(v.line[1]<30)v.line[1]++;draw();};
        basket.append(row);
      }
      if(!cart.size)basket.textContent='Пока нет блюд';
    }
    function search(){
      if(!menu)return;
      menuBox.replaceChildren();
      const query=fields.search.value.trim().toLowerCase();
      for(const p of menu.products.filter(p=>p.name.toLowerCase().includes(query)).slice(0,40)){
        const row=document.createElement('div');row.className='call-row';
        const groups=p.modifierGroups||[];
        row.innerHTML='<span>'+esc(p.name)+' · '+rub(p.priceMinor)+'</span><button class="btn" type="button">Добавить</button>';
        const inputs=[];
        groups.forEach((g,gi)=>g.items.forEach((m,mi)=>{
          if(m.isHidden)return;
          const control=document.createElement('label');
          control.textContent=g.name+' · '+m.name+' '+rub(m.priceMinor);
          const input=document.createElement('input');input.type='number';input.min=0;input.max=m.restrictions?.maxQuantity||g.restrictions?.maxQuantity||1;input.value=0;
          inputs.push([gi,mi,input,m.name]);control.append(input);row.append(control);
        }));
        row.querySelector('button').onclick=()=>{
          const selected=inputs.filter(x=>+x[2].value>0);
          const line=[p.id,1];if(groups.length)line.push(selected.map(([g,m,i])=>[g,m,+i.value]));
          const existing=cart.get(p.id);
          if(existing&&JSON.stringify(existing.line[2])!==JSON.stringify(line[2]))return toast('Уберите прежний вариант этого блюда из корзины');
          if(existing)existing.line[1]=Math.min(30,existing.line[1]+1);
          else cart.set(p.id,{line,name:[p.name,...selected.map(x=>x[3]+' × '+x[2].value)].join(', ')});
          draw();
        };
        menuBox.append(row);
      }
      if(!menuBox.children.length)menuBox.textContent='Блюда не найдены';
    }
    fields.search.oninput=search;
    fields.mode.onchange=async()=>{
      form.querySelector('#call-address').hidden=fields.mode.value!=='delivery';
      if(fields.mode.value==='delivery'&&!streets.length){
        try{streets=(await api(apiRoot+'/addresses/unagi-1')).streets;fields.street.oninput();}
        catch{dialogError('Адреса недоступны');}
      }
    };
    fields.street.oninput=()=>{
      const q=fields.street.value.trim().toLowerCase();
      const matches=streets.filter(([street])=>street.toLowerCase().includes(q));
      form.querySelector('#streets').replaceChildren(...matches.slice(0,60).map(([s])=>new Option(s,s)));
      const houses=matches.find(([s])=>s.toLowerCase()===q)?.[1]||[];
      fields.house.replaceChildren(new Option('Выберите дом',''),...houses.map(([n,id])=>new Option(n,id)));
    };
    if(!c.demo)form.querySelector('#call-save').onclick=async()=>{
      const b=formData(form);
      try{
        await api(endpoint('mango/draft'),{method:'POST',body:{id:c.id,name:b.name,address:b.mode==='pickup'?point:[b.street,fields.house.selectedOptions[0]?.text,b.flat].join(', '),items:[...[...cart.values()].map(v=>v.name+' × '+v.line[1]),b.note].join(' ')}});toast('Черновик сохранён');
      }catch(e){dialogError(e.message);}
    };
    draw();
    try{menu=await api(apiRoot+'/published-menu/unagi-1');search();}catch{menuBox.textContent='Меню недоступно';}
  }
  async function watchCalls(generation){
    if(!user||!['platform','owner','manager','operator'].includes(user.role)||generation!==mangoGeneration)return;
    let delay=30000;
    try{
      const data=await api(endpoint('mango/calls'));
      if(generation!==mangoGeneration)return;
      if(data.enabled)delay=3000;
      if(data.voice){
        voiceScope=tenant;
        if(!$('#mango-phone')){
          const el=document.createElement('div');el.id='mango-phone';el.className='panel';document.body.append(el);drawPhone();
        }
      }else if(voiceScope){voiceScope='';$('#mango-phone')?.remove();await UnagiAdmin.phoneOff();}
      const call=data.calls?.find(c=>!hiddenCalls.has(c.id+c.state));
      const old=$('#incoming-mango');
      if(!call){old?.remove();return;}
      const connected=call.state==='Connected';
      if(old?.dataset.event!==call.id+call.state){
        old?.remove();
        const card=document.createElement('aside');
        card.id='incoming-mango';card.className='panel';card.dataset.event=call.id+call.state;
        card.setAttribute('role','status');
        card.innerHTML='<small>MANGO OFFICE · '+(connected?'Разговор':call.state==='OnHold'?'Удержание':'Входящий звонок')+'</small><h2>'+esc(call.name||(call.known?'Гость':'Новый клиент'))+'</h2><strong>'+esc(call.number)+'</strong><p>'+
          (call.orders.length?'Текущие заказы · '+call.orders.map(o=>'№ '+esc(o.number)).join(', '):'Новый заказ')+'</p>'+
          (connected?'<button class="btn primary">Открыть карточку</button>':'<p>Ответьте на телефоне MANGO</p>')+' <button class="btn">Скрыть</button>';
        card.lastElementChild.onclick=()=>{hiddenCalls.add(card.dataset.event);card.remove();};
        if(connected)card.querySelector('.primary').onclick=()=>showCall(call).catch(e=>toast(e.message));
        document.body.append(card);
      }
      if(connected&&!openedCalls.has(call.entry)&&!document.hidden&&!$('#modal dialog'))await showCall(call);
    }catch{if(generation===mangoGeneration)$('#incoming-mango')?.remove();}
    finally{if(generation===mangoGeneration)mangoTimer=setTimeout(()=>watchCalls(generation),delay);}
  }
  function shell(){
    stopCalls();
    if(voiceScope&&voiceScope!==tenant){voiceScope='';$('#mango-phone')?.remove();UnagiAdmin.phoneOff();}
    if(page==='orders'||voiceScope)watchCalls(mangoGeneration);
    UnagiAdmin.dispose();
    UnagiAdmin.shell($('#app'),{nav:nav.filter(([key])=>allowed(key)),page,user,tenant,tenants,label,portalTitle:portalTitle()});
  }
  function reportQuery(range=filters){return new URLSearchParams({...range,mode}).toString();}
  function previousRange(){
    const a=Date.parse(filters.from),b=Date.parse(filters.to);
    const day=86400000;
    if(!Number.isFinite(a+b)||b<a||a-(b-a)-day<0)return null;
    return {...filters,from:new Date(a-(b-a)-day).toISOString().slice(0,10),to:new Date(a-day).toISOString().slice(0,10)};
  }
  async function reportPair(){
    const before=previousRange();
    const [report,previous]=await Promise.all([api(endpoint('reports?'+reportQuery())),before?api(endpoint('reports?'+reportQuery(before))).catch(()=>null):null]);
    return {report,previous,filters};
  }
  const context=()=>({user,overview,label,date,rub,orderDate,api,toast,tenant});
  async function loadPage(segmentId){
    if(!allowed(page))page='overview';
    remember();
    delays=[];syncInfo=null;lastCounts=undefined;
    shell();
    checkImport();
    const target=$('#content');
    try{
      if(page==='security')return UnagiAdmin.business(target,{...context(),page,rows:await api('/auth/logins')});
      const snapshot=await api(endpoint('overview'));
      if(!target.isConnected)return;
      overview=snapshot;
      const ctx=context();
      const business=(rows=[],plans=[])=>{
        if(!target.isConnected)return;
        UnagiAdmin.business(target,{...ctx,page,rows,plans});
      };
      switch(page){
        case 'overview':{
          const [metrics,register]=await Promise.all([
            allowed('reports')?reportPair():{report:null,filters},api(endpoint('orders?'+reportQuery()+'&page=1'))
          ]);
          if(!target.isConnected)return;
          const orders=register.orders||register;
          UnagiAdmin.dashboard(target,{...ctx,orders,...metrics,counts:register.counts,rub:orderMoney});
          const badge=$('#nav-active');
          if(badge&&register.counts){badge.hidden=!register.counts.active;badge.textContent=String(register.counts.active);badge.title='В работе по текущим фильтрам'}
          paintSync();return;
        }
        case 'tenants':{
          const rows=await api('/platform/tenants');
          if(target.isConnected)tenants=rows;
          return business(rows);
        }
        case 'invitations':return business(await api('/platform/invitations'));
        case 'orders':
          target.classList.add('order-workspace');
          target.innerHTML='<div class="order-strip"><div id="order-tabs"></div><span id="order-sync"></span><button data-action="refresh" aria-label="Обновить заказы" title="Обновить заказы"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 5v6h-6M20 11a8 8 0 1 0-1.6 6"/></svg></button></div><div id="order-search"></div><div class="order-statuses" aria-label="Статусы заказов"></div><div id="order-alerts" role="region" aria-label="Заказы, требующие внимания"></div><div id="order-results" aria-live="polite"></div>';
          if(['owner','platform','manager','operator'].includes(user.role)){
            const tools=document.createElement('div');tools.className='actions';
            tools.innerHTML=button('Тест звонка','mango-demo')+button('Черновики звонков','mango-drafts')+(['owner','platform'].includes(user.role)?button('MANGO OFFICE','mango-settings'):'');
            target.querySelector('#order-search').before(tools);
          }
          paintSync();
          orderControls();
          UnagiAdmin.filters($('#order-search'),{values:orderFilters,branches:overview.branches,drill:reportDrill,from:filters.from,to:filters.to});
          await loadOrderResults();
          return;
        case 'deletionRequests':return business(await api(endpoint('account-deletion-requests')));
        case 'brands':case 'catalog':return business();
        case 'legalEntity':return business(await api(endpoint('legalEntity')));
        case 'push':case 'appSettings':case 'guestSync':{
          const [path,draw]={
            push:[endpoint('push'),UnagiAdmin.push],
            appSettings:[endpoint('app-icons'),UnagiAdmin.icons],
            guestSync:[endpoint('guest-segments/sync/settings'),UnagiAdmin.sync]
          }[page];
          return draw(target,{...ctx,path,segmentId,data:await api(path),
            segmentPath:endpoint('guest-segments'),draft:guestViews.segments});
        }
        case 'loyalty':return business(await api(endpoint('promo')));
        case 'guests':case 'segments':return await guestPage(target,undefined,guestViews[page]);
        case 'appearance':return await appearance(target);
        case 'reports':return UnagiAdmin.reports(target,{...ctx,rub:orderMoney,...await reportPair()});
        case 'couriers':{
          const [accounts,waiting]=await Promise.all([api(endpoint('couriers')),api(endpoint('couriers/dispatch'))]);
          if(!target.isConnected)return;
          const branchName=id=>overview.branches.find(x=>x.id===id)?.data.name||'Недоступна';
          target.innerHTML=heading('Курьеры','Назначайте доставки в iiko Front. Здесь показаны последние импортированные данные.',button('Обновить','courier-refresh')+button('Добавить курьера','courier-new','',true))+
            (waiting.length?panel('Готовы без курьера · '+waiting.length,table(['Заказ','Точка','Срок','Кому предложить в iiko Front'],waiting.map(o=>[esc(o.number),esc(branchName(o.branch)),o.due?esc(new Date(o.due).toLocaleString('ru-RU')):'—',o.fresh?esc(o.suggested||'Нет свободного курьера'):'Требуется сверка']))):'')+
            accounts.flatMap(c=>(c.bank||[]).map(p=>notice('СБП · № '+p.number+' · '+(p.amount/100).toFixed(2)+' ₽',
              (p.state==='confirmed'?'Банк подтвердил, проверьте оплату в iiko Front. ':'Проверьте результат в банке. Не принимайте повторную оплату. ')+p.reference,true))).join('')+
            accounts.flatMap(c=>(c.pending||[]).map(p=>{
              const choices=p.kind==='deposit'?[['confirm','Подтвердить сдачу'],['reject','Отклонить']]:[['continue','Продолжить'],['transfer','Передача в iiko'],['return','Возврат на точку']];
              return panel(c.name+(p.kind==='deposit'?' · сдача '+(p.amount/100).toFixed(2)+' ₽':' · заказ № '+p.number),
                (p.note?notice('Проблема',p.note,true):'')+choices.map(([value,title])=>button(title,'courier-resolve','data-id="'+esc(c.id)+'" data-operation="'+esc(p.id)+'" data-decision="'+value+'"')).join(''));
            })).join('')+
            panel('На смене · '+accounts.filter(c=>c.started_at).length,accounts.length?table(['Курьер','Точка','Доступ','Смена','Заказы','Доставлено из заказов за 7 дней','На руках','Карта','Последняя связь','Действия'],accounts.map(c=>{
              const attr='data-id="'+esc(c.id)+'"';
              return [esc(c.name)+'<br>'+esc(c.phone||'Вход по коду'),esc(branchName(c.branch_id)),!c.active?'Отключён':c.linked?'Подключён':'Нет сеанса',
                c.started_at?esc(new Date(c.started_at).toLocaleString('ru-RU')):'Вне смены',esc(c.jobs),esc(c.completed),((c.balance||0)/100).toFixed(2)+' ₽',c.position?'<a target="_blank" rel="noreferrer" href="https://yandex.ru/maps/?pt='+encodeURIComponent(c.position.lon+','+c.position.lat)+'&amp;z=16">'+esc(new Date(c.position.at).toLocaleTimeString('ru-RU'))+'</a>':'Нет координат',c.last_seen?esc(new Date(c.last_seen).toLocaleString('ru-RU')):'—',
                button('Телефон и пароль','courier-login',attr+' data-phone="'+esc(c.phone)+'"')+button('Новый код','courier-issue',attr)+(c.active?button('Отключить','courier-disable',attr):'')+(c.started_at&&!c.jobs?button('Закрыть смену','courier-close',attr):'')];
            })):notice('Курьеров пока нет','Укажите телефон и задайте пароль для входа.'));
          return;
        }
        case 'team':return business(await api(endpoint('users')));
        case 'billing':{
          const [rows,plans]=await Promise.all([api(endpoint('invoices')),api(endpoint('tariff'))]);
          return business(rows,plans);
        }
        case 'integrations':
          business();
          return await messengerPanel($('#messengers'));
        case 'audit':return business(await api(user.role==='platform'?'/platform/audit':endpoint('audit')));
        case 'mail':return business(await api('/platform/mail'));
      }
    }catch(error){
      if(target.isConnected)target.innerHTML=heading('Не удалось загрузить раздел',error.message,button('Повторить','refresh'));
    }finally{
      if(target.isConnected)checkDelays();
    }
  }
  const orderStatusOptions=['new','unconfirmed','accepted','preparing','ready','delivering','delivered','closed','completed','preorders','cancelled','transferred','sending','review','rejected'];
  document.addEventListener('input',e=>{
    if(!user)return;
    const form=e.target.form;
    if(form?.id==='order-filters'){
      captureOrderFilters();
      orderPage=1;
      remember();
    }else if(form?.id==='guest-search'&&['number','registered','sort'].includes(e.target.name)){
      guestViews[page]={...guestViews[page],page:1,[e.target.name]:e.target.value};
      remember();
    }
  });
  function captureOrderFilters(){
    const f=$('#order-filters');if(!f)return;
    const {number,phone,search,...rest}=orderFilters;
    orderFilters={...rest,...formData(f)};
  }
  let lastCounts;
  function orderControls(counts=lastCounts){
    lastCounts=counts;
    const planned=!!orderFilters.preorders;
    UnagiAdmin.orderTabs($('#order-tabs'),planned,!!reportDrill,counts);
    UnagiAdmin.statuses($('.order-statuses'),orderStatusOptions,orderStatuses,planned,label,counts);
    const badge=$('#nav-active');
    if(badge&&counts){badge.hidden=!counts.active;badge.textContent=String(counts.active);badge.title='В работе по текущим фильтрам';}
  }
  function paintSync(){
    const el=$('#order-sync');if(!el)return;
    const ready=syncInfo?.length&&syncInfo.every(r=>Number.isFinite(Date.parse(r.synced))&&!r.warning);
    el.className=ready?'synced':'';
    el.textContent=ready?'iiko · '+new Date(Math.min(...syncInfo.map(r=>Date.parse(r.synced)))).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'}):'iiko · —';
    el.title=ready?'Последняя успешная синхронизация по всем точкам · МСК':'Нет подтверждения синхронизации';
  }
  async function loadOrderResults(){
    remember();const request=++orderRequest,target=$('#order-results');if(!target)return;

    const params=new URLSearchParams({mode,page:orderPage,...Object.fromEntries(Object.entries(orderFilters).filter(([,v])=>v)),statuses:orderStatuses.join(',')});
    target.setAttribute('aria-busy','true');
    try{const result=params.has('phone')||params.has('search')
      ?await api(endpoint('orders/search'),{method:'POST',body:Object.fromEntries(params)})
      :await api(endpoint('orders?'+params));if(request!==orderRequest||!target.isConnected)return;
      orderPage=result.page;remember();
      orderControls(result.counts);
      UnagiAdmin.results(target,result,!!orderFilters.preorders,reportDrill,{rub:orderMoney,label,orderDate},orderFilters.sort?orderFilters.sort==='due':orderFilters.dateBy==='delivery');
      UnagiAdmin.orderAlerts($('#order-alerts'),delays);
    }catch(error){if(request===orderRequest&&target.isConnected)UnagiAdmin.failure(target,error.message);}finally{if(request===orderRequest)target.removeAttribute('aria-busy');}
  }
  async function editMenuParents(brand){
    const path=endpoint('menu-parents/'+encodeURIComponent(brand));
    const {categories,parents,revision,menuRevision}=await api(path);
    const assignments=new Map(parents.flatMap(p=>p.categoryIds.map(id=>[id,p.id])));
    dialog('Родительские категории',
      notice('Структура меню','Добавьте разделы в нужном порядке и распределите категории iiko. В «Все» всегда видны все блюда. Изменения появятся при следующей загрузке меню.')+
      '<div id="parent-list"></div><button type="button" class="btn" id="parent-add">+ Добавить раздел</button>'+
      '<h3 class="parent-heading">Категории iiko</h3><div id="parent-links"></div>',
      'Сохранить',async()=>{
        const result=parents.map(p=>({id:p.id,name:p.name.trim(),categoryIds:categories.filter(([id])=>assignments.get(id)===p.id).map(([id])=>id)}));
        const invalid=result.find(p=>!p.name||!p.categoryIds.length);
        if(invalid)throw new Error(invalid.name?'Выберите хотя бы одну категорию для «'+invalid.name+'» или удалите раздел.':'Укажите название раздела.');
        await api(path,{method:'PUT',body:{parents:result,revision,menuRevision}});
        close();toast('Структура меню сохранена');
      });
    const list=$('#parent-list'),links=$('#parent-links');
    function choices(){
      const options=[['','Только в «Все»'],...parents.map((p,i)=>[p.id,p.name.trim()||'Раздел '+(i+1)])];
      links.innerHTML=categories.map(([id,name])=>select(id,name,assignments.get(id)||'',options)).join('');
    }
    function draw(){
      list.innerHTML=parents.map((p,i)=>`<div class="parent-edit">
        ${field('section-'+p.id,'Раздел '+(i+1),p.name,'text','maxlength="48" required')}
        <button type="button" class="btn" data-move="-1" aria-label="Выше" ${i?'':'disabled'}>↑</button>
        <button type="button" class="btn" data-move="1" aria-label="Ниже" ${i===parents.length-1?'disabled':''}>↓</button>
        <button type="button" class="btn" data-move="0" aria-label="Удалить раздел">Удалить</button>
      </div>`).join('');
      choices();
    }
    links.onchange=e=>assignments.set(e.target.name,e.target.value);
    list.oninput=e=>{
      parents.find(p=>'section-'+p.id===e.target.name).name=e.target.value;
      choices();
    };
    list.onclick=e=>{
      const control=e.target.closest('button[data-move]');
      if(!control)return;
      const i=[...list.children].indexOf(control.parentElement),step=Number(control.dataset.move);
      if(step)[parents[i],parents[i+step]]=[parents[i+step],parents[i]];
      else {
        const [removed]=parents.splice(i,1);
        for(const [id,parent] of assignments)if(parent===removed.id)assignments.delete(id);
      }
      draw();
    };
    $('#parent-add').onclick=()=>{
      parents.push({id:crypto.randomUUID(),name:''});
      draw();list.lastElementChild.querySelector('input').focus();
    };
    draw();
  }
  async function messengerPanel(target){
    const base=endpoint('customer-auth');
    const config=await api(base);
    if(!target.isConnected||base!==endpoint('customer-auth'))return;
    const direct=config.telegramDirect;
    const rows=[['telegramDirect','Telegram · по номеру',direct.transport==='gateway'?'Telegram Gateway':direct.channel?.number||'Wazzup или Telegram Gateway'],
      ['telegram','Telegram · бот',config.telegram.username?'@'+config.telegram.username+(config.telegram.polling?' · через сервер':' · введите токен повторно'):'Подтверждение вручную'],
      ['whatsapp','WhatsApp · Wazzup',config.whatsapp.channel?.number||'Одноразовый код в WhatsApp']];
    target.insertAdjacentHTML('beforeend',panel('Вход покупателей',notice('Автоматическая отправка',direct.enabled?
      'Сначала Telegram по номеру. '+(config.whatsapp.enabled?'Если отправка отклонена, попробуем WhatsApp.':'Подключите WhatsApp для автоматической замены канала.')+' Повтор вручную доступен через 10 секунд.':
      'Для автоматической отправки в Telegram настройте «Telegram · по номеру». '+(config.whatsapp.enabled?'Пока код приходит в WhatsApp.':'Бот выдаёт код только после открытия чата.'),!direct.enabled)+table(['Способ','Канал','Статус',''],rows.map(([key,title,desc])=>[
      title,esc(desc),key==='telegram'&&config.telegram.enabled&&!config.telegram.polling?
        pill('Нужен токен для VPN','warn'):config[key].enabled?pill('Включён'):pill('Выключен','warn'),
      button(key==='telegram'&&config.telegram.enabled&&!config.telegram.polling?'Ввести токен':'Настроить','messenger','data-id="'+key+'"')+(config[key].enabled?button('Отключить','messenger-off','data-id="'+key+'"'):'')
    ]))));
  }
  async function messengerDialog(method,disable,transport){
    const base=endpoint('customer-auth'),settings=(await api(base))[method];
    if(base!==endpoint('customer-auth'))return;
    const direct=method==='telegramDirect';
    const title=method==='telegram'?'Telegram · бот':direct?'Telegram · по номеру':'WhatsApp · Wazzup';
    const save=async data=>{
      if(base!==endpoint('customer-auth'))throw new Error('Бизнес изменился. Откройте настройки заново.');
      await api(base+'/'+method,{method:'PUT',body:{...data,revision:settings.revision}});
      close();toast('Настройки входа сохранены');await loadPage();
    };
    if(disable)return dialog('Отключить '+title+'?',notice('Вход через этот канал станет недоступен','Текущие сеансы покупателей сохранятся.'+(method==='telegram'?' Адрес webhook останется в настройках бота.':'')),
      'Отключить',()=>save({enabled:false}));
    if(method==='telegram')return dialog('Вход через Telegram',
      notice('Подключение через сервер','Введите токен выделенного бота из @BotFather. Сервер проверит его, сохранит в зашифрованном виде и будет получать сообщения через VPN. Прежний webhook этого кабинета будет отключён.')+
      field('bot','Токен бота','','password','required autocomplete="new-password"'),
      'Проверить и подключить',form=>save({enabled:true,botToken:form.elements.bot.value.trim()}));
    if(direct&&!transport){
      return dialog('Telegram · отправка по номеру',
        notice('Выберите сервис для отправки кода','Канал Telegram в Wazzup использует номер телефона. Доставка зависит от настроек приватности. Telegram Gateway — отдельный платный сервис для кодов входа.')+
        '<div class="actions">'+button('Telegram через Wazzup','direct-wazzup','type="button"')+button('Telegram Gateway','direct-gateway','type="button"')+'</div>');
    }
    if(direct&&transport==='gateway'){
      return dialog('Telegram Gateway',notice('Отправка по номеру телефона','Используйте токен из gateway.telegram.org. Токен бота сюда не подходит. Сервис взимает плату за доставку. Сохранение не отправляет сообщение и не проверяет связь с Telegram.')+
        field('key',settings.transport==='gateway'?'Токен · оставьте пустым для сохранения текущего':'Токен Telegram Gateway','','password','autocomplete="new-password"'),
        'Сохранить и включить',form=>save({enabled:true,transport:'gateway',key:form.elements.key.value.trim()}));
    }
    dialog(direct?'Telegram через Wazzup':'Вход через WhatsApp',
      (direct?notice('Подключите Telegram по номеру','Введите API-ключ Wazzup и выберите активный канал Telegram. Каналы Telegram Bot здесь не отображаются.'):notice('Подключите канал Wazzup','Введите API-ключ и загрузите активные каналы. Для WABA нужен одобренный шаблон с одной переменной для кода.'))+
      field('key',settings.channel?'API-ключ Wazzup · оставьте пустым, чтобы сохранить текущий':'API-ключ Wazzup','','password','autocomplete="new-password"')+
      button('Загрузить каналы','load-channels','type="button"')+'<div id="wa-channel"></div>',
      'Подключить',async form=>{
        const {key,channelId,templateId}=formData(form);
        if(!channelId)throw new Error('Сначала загрузите каналы Wazzup');
        await save({enabled:true,key:key.trim(),channelId,templateId:templateId?.trim()});
      });
    const form=$('#dialog-form'),output=$('#wa-channel');
    const show=items=>{
      output.innerHTML=select('channelId','Активный канал',settings.channel?.id,items.map(c=>[c.id,(c.type==='wapi'?'WABA':c.type==='tgapi'?'Telegram':'WhatsApp')+' · '+(c.number||c.id)]))+'<div id="wa-template"></div>';
      const refresh=()=>{
        $('#wa-template').innerHTML=items.find(c=>c.id===form.elements.channelId.value)?.type==='wapi'?
          field('templateId','ID шаблона WABA',settings.templateId||'','text','required'):'';
      };
      form.elements.channelId.onchange=refresh;refresh();
    };
    if(settings.channel)show([settings.channel]);
    form.elements.key.oninput=()=>{output.innerHTML='';};
    const load=form.querySelector('[data-action=load-channels]');
    load.onclick=async event=>{
      event.stopPropagation();load.disabled=true;
      const msg=$('#dialog-error');msg.classList.add('hidden');
      try{
        const key=form.elements.key.value.trim();
        const items=await api(base+'/channels',{method:'POST',body:{key,provider:method}});
        if(form.isConnected&&form.elements.key.value.trim()===key)show(items);
      }catch(error){msg.textContent=error.message;msg.classList.remove('hidden');}
      finally{load.disabled=false;}
    };
  }
  function dialog(title,body,submitText=null,submit=null){
    close();
    modalSubmit=submit;
    const nav=$('.nav-link.active');
    const section=[...(nav?.childNodes||[])].find(n=>n.nodeType===Node.TEXT_NODE)?.textContent;
    $('#modal').innerHTML=`<dialog class="dialog" aria-labelledby="dialog-title">
      <div class="dialog-head">
        <div class="dialog-icon"></div>
        <div><small>${esc(section||'UNAGI')}</small><h2 id="dialog-title">${esc(title)}</h2></div>
        <button type="button" class="dialog-close" data-action="close" aria-label="Закрыть"><svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M6 18L18 6"/></svg></button>
      </div>
      <form id="dialog-form">
        <div class="dialog-body">${body}</div>
        <div id="dialog-error" role="alert" class="error hidden"></div>
        <div class="dialog-footer">
          <button type="button" class="btn" data-action="close">${submitText?'Отмена':'Закрыть'}</button>
          ${submitText?`<button class="btn ${/^(Удалить|Отключить)/.test(submitText)?'destructive':'primary'}" type="submit">${esc(submitText)}</button>`:''}
        </div>
      </form>
    </dialog>`;
    const win=$('#modal dialog'),form=$('#dialog-form');
    const icon=nav?.querySelector('svg')||nav?.closest('details')?.querySelector('summary svg');
    if(icon)win.querySelector('.dialog-icon').append(icon.cloneNode(true));
    form.querySelectorAll('button:not([type])').forEach(b=>b.type='button');
    win.oncancel=e=>{e.preventDefault();requestClose();};
    win.showModal();
    // Some editors populate their dynamic controls just after opening.
    queueMicrotask(()=>{
      if(!win.open)return;
      const snapshot=()=>JSON.stringify([...form.querySelectorAll('input,textarea,select')].map(el=>
        [el.name,el.type,el.value,el.checked,el.files?.[0]?.lastModified]));
      const initial=snapshot();
      form.changed=()=>form.restoredChanges||snapshot()!==initial;
      if(matchMedia('(pointer: fine)').matches){
        form.querySelector('input:not([type=hidden],[type=checkbox],[type=file],[disabled]),textarea,select')?.focus({preventScroll:true});
      }
    });
    return form;
  }
  async function requestClose(){
    const form=$('#dialog-form');
    if(!form||form.hasAttribute('aria-busy'))return;
    if(modalSubmit&&form.changed?.()&&!await UnagiAdmin.confirmAction(
        'Закрыть без сохранения?','Внесённые изменения будут потеряны.','Не сохранять',true,'Вернуться к форме'))return;
    if(!form.isConnected)return;
    if(!form.goBack)return close();
    try{await form.goBack();}catch(error){dialogError(error.message);}
  }
  function dialogError(message){
    const block=$('#dialog-error');
    if(!block)return toast(message);
    block.textContent=message;
    block.classList.remove('hidden');
  }
  function close(){
    UnagiAdmin.disposeDialog();
    modalSubmit=null;
    $('#modal dialog')?.close();
    $('#modal').replaceChildren();
  }
  const field=(key,title,value='',type='text',extra='')=>`<label class="field"><span>${esc(title)}</span><input name="${key}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  const select=(key,title,value,options)=>`<label class="field"><span>${esc(title)}</span><select name="${key}">${options.map(([v,n])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(n)}</option>`).join('')}</select></label>`;
  const check=(key,title,value)=>`<label class="field check"><input name="${key}" type="checkbox" ${value?'checked':''}><span>${esc(title)}</span></label>`;
  const formData=form=>Object.fromEntries(new FormData(form));
  const brandOptions=()=>overview.brands.map(b=>[b.id,b.data.name]);
  let branchFormDraft=null;
  async function branchPayments(branchId){
    const branch=overview.branches.find(b=>b.id===branchId);
    if(!branch)throw new Error('Точка не найдена. Обновите страницу.');
    const methods=(await api(endpoint('paymentMethod'))).filter(m=>m.data.brandId===branch.data.brandId);
    const settings=methods.map(m=>[esc(m.data.name),esc(label(m.data.type)),pill(m.data.enabled?'Включён':'Выключен',m.data.enabled?'':'warn'),
      button('Изменить','branch-payment-edit',`data-branch="${esc(branchId)}" data-method="${esc(m.id)}"`)+
      (['owner','platform'].includes(user.role)?button('Сопоставить с iiko','payment-point',`data-branch="${esc(branchId)}" data-method="${esc(m.id)}"`):'')]);
    const list=dialog('Способы оплаты · '+branch.data.name,notice('Настройки точки','Название и тип общие для бренда. Сопоставление с iiko и доступность задаются отдельно для каждой точки.')+
      (methods.length?table(['Название','Тип','Статус',''],settings):notice('Нет способов оплаты','Добавьте первый способ.'))+
      '<div class="actions">'+button('+ Способ оплаты','branch-payment-create',`data-branch="${esc(branchId)}"`,true)+
      (allowed('integrations')?button('Настроить Т-Банк','credentials',`data-provider="tbank" data-id="${esc(branch.data.brandId)}"`):'')+
      button('Назад к точке','branch-payment-back',`data-branch="${esc(branchId)}"`)+'</div>');
    list.dataset.branch=branchId;
    if(branchFormDraft)list.goBack=()=>recordForm('branch',branchId);
  }
  function recordFields(kind,html){
    const groups={
      branch:[
        ['О точке','name brandId address contactPhone'],
        ['График и приём заказов','opening closing active acceptingOrders'],
        ['Способы получения','delivery pickup scheduled dinein'],
        ['Время и стоимость','pickupMinutes minimum deliveryFee freeDelivery'],
        ['Продавец и iiko','legalEntityId organizationId terminalGroupId priceCategoryId'],
      ],
      brand:[
        ['О бренде','name description active'],
        ['Подключение к iiko','menuId organizationId priceCategoryId initialConfirmation'],
        ['Бонусы','bonusLimitType bonusLimit'],
      ],
      tariff:[['Условия','type effectiveFrom'],['Стоимость','monthly commission implementation includeDelivery']],
    }[kind];
    const grid=content=>'<div class="form-grid">'+content+'</div>';
    if(!groups)return grid(html);
    const template=document.createElement('template');
    template.innerHTML=html;
    const sections=groups.map(([title,keys])=>{
      const controls=keys.split(' ').map(key=>{
        const el=template.content.querySelector('[name="'+key+'"]')?.closest('.field');
        if(!el)return '';
        el.remove();
        return el.outerHTML;
      }).join('');
      return controls?'<section class="form-section"><h3>'+title+'</h3>'+grid(controls)+'</section>':'';
    });
    if(template.content.children.length)sections.push(grid(template.innerHTML));
    return sections.join('');
  }
  async function recordForm(kind,recordId,branchContext){
    const records=await api(endpoint(kind)),r=records.find(r=>r.id===recordId),d=r?.data||{};let fields='';
    const name=()=>field('name','Название',d.name||'','text','required maxlength="120"');
    if(kind==='brand')fields=name()+field('description','Описание',d.description||'')+technical('menuId','ID внешнего меню iiko',d.menuId||'')+technical('organizationId','ID организации iiko',d.organizationId||'')+technical('priceCategoryId','ID категории цен',d.priceCategoryId||'')+select('initialConfirmation','Передача в iiko',d.initialConfirmation||'unconfirmed',[['unconfirmed','Не подтверждён'],['confirmed','Подтверждён']])+select('bonusLimitType','Тип лимита бонусов',d.bonusLimitType||'percent',[['percent','Процент от стоимости блюд'],['amount','Количество бонусов']])+field('bonusLimit','Максимум на заказ',d.bonusLimit??30,'number','min="0" max="1000000" required')+check('active','Бренд включён',d.active??true);
    if(kind==='branch')fields=name()+select('brandId','Бренд',d.brandId||overview.brands[0]?.id,brandOptions())+field('address','Адрес',d.address||'')+field('contactPhone','Телефон ресторана',d.contactPhone||'','tel','placeholder="+78672289717"')+field('pickupMinutes','Самовывоз, мин',d.pickupMinutes||30,'number','min="1" max="360" required')+technical('organizationId','ID организации iiko точки',d.organizationId||'')+technical('terminalGroupId','ID терминальной группы iiko',d.terminalGroupId||'')+technical('priceCategoryId','ID категории цен точки',d.priceCategoryId||'')+field('minimum','Минимум доставки, ₽',(d.minimum??70000)/100,'number','min="0" step="0.01" required')+field('deliveryFee','Доставка, ₽',(d.deliveryFee??19900)/100,'number','min="0" step="0.01" required')+field('freeDelivery','Бесплатно от, ₽',(d.freeDelivery??150000)/100,'number','min="0" step="0.01" required')+field('opening','Открытие',d.opening||'10:00','time','required')+field('closing','Закрытие',d.closing||'23:00','time','required')+['delivery','pickup','scheduled','dinein'].map(k=>check(k,k==='scheduled'?'Предзаказ':label(k),d.modes?.[k]??['delivery','pickup'].includes(k))).join('')+check('active','Точка включена',d.active??true)+check('acceptingOrders','Принимать новые заказы',d.acceptingOrders??true);
    if(kind==='branch')fields+=select('legalEntityId','Продавец',d.legalEntityId||'',[['','Не выбран'],...(await api(endpoint('legalEntity'))).map(e=>[e.id,e.data.name])]);
    if(kind==='branch'&&r)fields+='<div class="field full"><strong>Способы оплаты</strong><p class="sub">Настройте доступные способы и сопоставление с iiko для этой точки.</p>'+button('Настроить оплату','branch-payments',`data-branch="${esc(r.id)}"`)+'</div>';
    if(kind==='legalEntity')fields=name()+field('inn','ИНН',d.inn||'','text','required pattern="[0-9]{10}|[0-9]{12}"')+field('address','Юридический адрес',d.address||'','text','required maxlength="500"')+check('active','Активен',d.active??true);
    if(kind==='paymentMethod')fields=name()+(branchContext?`<input type="hidden" name="brandId" value="${esc(overview.branches.find(b=>b.id===branchContext)?.data.brandId||'')}">`:select('brandId','Бренд',d.brandId||overview.brands[0]?.id,brandOptions()))+select('type','Тип',d.type||'cash',['cash','card','sbp','qr','manual'].map(k=>[k,label(k)]))+field('instructions','Инструкция покупателю',d.instructions||'')+check('enabled','Способ включён для бренда',d.enabled??true);
    if(kind==='promo')fields=name()+select('brandId','Бренд',d.brandId||overview.brands[0]?.id,brandOptions())+field('code','Код',d.code||'','text','required maxlength="50"')+technical('iikoActionId','ID акции iikoCard',d.iikoActionId||'')+field('description','Описание',d.description||'')+check('active','Включён',d.active??true);
    if(kind==='tariff')fields=select('type','Модель оплаты','subscription',[['subscription','Ежемесячная подписка'],['commission','Процент с заказов']])+field('effectiveFrom','Действует с первого числа месяца',new Date().toISOString().slice(0,7)+'-01','date','required')+field('monthly','Подписка в месяц, ₽',0,'number','min="0" step="0.01" required')+field('commission','Процент с заказов',0,'number','min="0" max="100" step="0.01" required')+field('implementation','Стоимость внедрения, ₽',20000,'number','min="0" step="0.01" required')+check('includeDelivery','Включать доставку в базу процента',false);
    const names={legalEntity:'продавца',brand:'бренд',branch:'точку',paymentMethod:'способ оплаты',promo:'промокод',tariff:'тариф'};
    const draft=kind==='branch'&&branchFormDraft?.id===recordId?branchFormDraft:null;
    const editor=dialog((r?'Изменить ':'Добавить ')+names[kind],recordFields(kind,fields),'Сохранить',async form=>{
      const x=formData(form);let data={...d,...x};
      if(kind==='brand'){data.active=!!x.active;data.bonusLimit=Number(x.bonusLimit);}
      if(kind==='branch'){data.pickupMinutes=Number(x.pickupMinutes);data.contactPhone=x.contactPhone.trim().replace(/[ ()-]/g,'').replace(/^[78](?=\d{10}$)/,'+7');data.modes=Object.fromEntries(['delivery','pickup','scheduled','dinein'].map(k=>[k,!!x[k]]));for(const k of ['delivery','pickup','scheduled','dinein'])delete data[k];for(const k of ['minimum','deliveryFee','freeDelivery'])data[k]=Math.round(Number(x[k])*100);data.active=!!x.active;data.acceptingOrders=!!x.acceptingOrders;}
      if(kind==='paymentMethod')data.enabled=!!x.enabled;
      if(kind==='promo'||kind==='legalEntity')data.active=!!x.active;
      if(kind==='tariff'){data.monthly=Math.round(Number(x.monthly)*100);data.implementation=Math.round(Number(x.implementation)*100);data.commissionBps=Math.round(Number(x.commission)*100);delete data.commission;data.includeDelivery=!!x.includeDelivery;}
      await api(endpoint(kind+(r?'/'+r.id:'')),{method:r?'PUT':'POST',body:r?{revision:draft?.revision??r.revision,data}:data});close();toast('Настройки сохранены');if(branchContext)await branchPayments(branchContext);else {branchFormDraft=null;await loadPage();}
    });
    if(branchContext)editor.goBack=()=>branchPayments(branchContext);
    if(kind==='branch'&&r)editor.pointRevision=draft?.revision??r.revision;
    if(draft){
      editor.restoredChanges=draft.changed;
      for(const saved of draft.fields){const input=document.querySelector(`#dialog-form [name="${saved.name}"]`);if(input){if(input.type==='checkbox')input.checked=saved.checked;else input.value=saved.value;}}
    }
  }
  let selectedBrand='';
  const palettes=[
    ['Апельсин','#c94d00','#f7f5f0','#ffffff','#252b24','#6e7669','#e7af13','#252b24'],
    ['Томат','#c23d32','#fff8f5','#ffffff','#312420','#78635d','#79332b','#922d24'],
    ['Матча','#376346','#f5f7f1','#ffffff','#1e3126','#627267','#254231','#204f34'],
    ['Океан','#1759b0','#f4f7fc','#ffffff','#192839','#5c697d','#183964','#163e70'],
    ['Слива','#79416d','#faf5f9','#ffffff','#32212f','#745f70','#4e2c47','#572f50'],
    ['Графит','#222323','#f6f6f5','#ffffff','#202121','#666767','#383938','#181919']
  ].map(([name,primary,background,card,text,muted,secondary,price])=>({name,colors:{primary,background,card,text,muted,secondary,price,onPrimary:'#ffffff'}}));
  function themeFields(form){
    const values={...themeRecord.data.draft,...formData(form)};
    values.radius=Number(values.radius);
    return values;
  }
  async function saveTheme(form){
    const brand=selectedBrand;
    const updated=await api(endpoint('themes/'+brand),{method:'PUT',body:{revision:themeRecord.revision,data:themeFields(form)}});
    if(brand!==selectedBrand||!form.isConnected)throw new Error('Бренд изменился. Откройте настройки заново.');
    themeRecord=updated;
  }
  async function appearance(target){
    selectedBrand=overview.brands.some(b=>b.id===selectedBrand)?selectedBrand:overview.brands[0]?.id;
    if(!selectedBrand){target.innerHTML=heading('Оформление','Сначала создайте бренд');return;}
    const [theme,menu]=await Promise.all([api(endpoint('themes/'+selectedBrand)),api('/public/'+encodeURIComponent(tenant)+'/published-menu/'+encodeURIComponent(selectedBrand)).catch(()=>null)]);
    if(!target.isConnected)return;
    themeRecord=theme;
    UnagiAdmin.theme(target,{...context(),selectedBrand,palettes,theme:theme.data,products:menu?.products?.filter(x=>x.image).slice(0,2)||[]});
    paintTheme(theme.data.draft);
  }
  function paintTheme(d){const compare=$('[data-action=compare-theme]');if(compare){compare.setAttribute('aria-pressed','false');compare.textContent='Показать опубликованную';}
    document.querySelectorAll('.palette-btn').forEach(button=>{
      const colors=palettes[button.dataset.id].colors;
      button.querySelector('span').style.background=colors.primary;
      button.setAttribute('aria-pressed',String(Object.entries(colors).every(([k,v])=>d[k]?.toLowerCase()===v)));
    });
    const p=$('#phone-preview');if(!p)return;p.dataset.layout=d.layout||'grid';for(const [key,value] of Object.entries(d))if(/^#[0-9a-f]{6}$/i.test(String(value)))p.style.setProperty('--preview-'+(key==='background'?'bg':key.toLowerCase()),value);p.style.setProperty('--preview-radius',Math.min(32,Math.max(0,Number(d.radius)))+'px');const [r,g,b]=d.secondary.slice(1).match(/../g).map(x=>parseInt(x,16));
    $('#preview-headline').style.color=r*.299+g*.587+b*.114>150?'#191919':'#ffffff';
    $('#preview-headline').textContent=d.headline||'';}
  async function orderDialog(orderId){
    const target=$('#content'),scope=tenant;
    const o=await api(endpoint('orders/'+orderId));
    if(!target?.isConnected||tenant!==scope)return;
    const transition={new:['accepted','cancelled'],accepted:['preparing','cancelled'],preparing:['ready','cancelled'],ready:['delivering','completed','cancelled'],delivering:['completed','cancelled'],completed:[],cancelled:[]};const actions=o.mode==='sandbox'?[...(transition[o.status]||[]),...(o.payment_status==='unpaid'&&o.status!=='cancelled'?['mark_paid']:[]),...(o.payment_status==='paid'&&['platform','owner','manager'].includes(user.role)?['refund']:[])]:[];
    dialog('Заказ '+(o.data.number!=null?'№ '+o.data.number:'без номера'),'<div id="order-details"></div>',
      actions.length?'Выполнить тестовое действие':null,async form=>{
        await api(endpoint('orders/'+o.id+'/action'),{method:'POST',body:{...formData(form),revision:o.revision}});
        close();toast('Тестовый заказ обновлён');await loadPage();
      });
    UnagiAdmin.details($('#order-details'),o,{rub,label,orderDate,date},actions);
  }
  async function loginPage(){voiceScope='';$('#mango-phone')?.remove();UnagiAdmin.phoneOff();stopCalls();openedCalls.clear();hiddenCalls.clear();UnagiAdmin.dispose();user=null;UnagiAdmin.auth($('#app'),false);}
  let invitationToken=new URLSearchParams(location.hash.slice(1)).get('invite');
  if(invitationToken)history.replaceState(null,'',location.pathname);
  function invitationPage(){UnagiAdmin.dispose();UnagiAdmin.auth($('#app'),true);}
  async function initialize(){if(invitationToken){invitationPage();return;}try{user=await api('/auth/me');const expected='/business';if(location.pathname!==expected){location.replace(expected);return;}document.title=portalTitle()+' · UNAGI';if(user.role==='platform'){tenants=await api('/platform/tenants');tenant=tenants[0]?.id||'unagi';}else tenant=user.tenantId;restore(true);await loadPage();}catch{loginPage();}}
  document.addEventListener('submit',async e=>{const form=e.target;e.preventDefault();const submit=form.id==='order-filters'?null:form.querySelector('button[type=submit]');if(submit?.disabled)return;if(submit)submit.disabled=true;
    try{
      if(form.id==='accept-invitation'){const result=await api('/auth/invitations/accept',{method:'POST',body:{...formData(form),token:invitationToken}});invitationToken=null;user=null;loginPage();$('#login [name=email]').value=result.email;toast('Кабинет создан. Войдите с вашим паролем.');}
      else if(form.id==='login'){const b=formData(form);if(!b.code)delete b.code;await api('/auth/login',{method:'POST',body:{...b,portal}});await initialize();}
      else if(form.id==='dialog-form'&&modalSubmit){
        form.setAttribute('aria-busy','true');
        form.querySelector('.dialog-body').inert=true;
        $('#dialog-error').classList.add('hidden');
        try{await modalSubmit(form);}
        finally{
          form.removeAttribute('aria-busy');
          form.querySelector('.dialog-body').inert=false;
        }
      }
      else if(form.id==='order-filters'){captureOrderFilters();orderPage=1;await loadOrderResults();}
      else if(form.id==='filters'){const b=formData(form);if(b.from>b.to)return toast('Дата начала позже даты окончания');mode=b.mode;filters={from:b.from,to:b.to,branch:b.branch||''};await loadPage();}
      else if(form.id==='theme-form'){await saveTheme(form);toast('Черновик сохранён');}
    }catch(error){const block=form.querySelector('#dialog-error,.error');if(block){block.textContent=error.message;block.classList.remove('hidden');}else toast(error.message);}finally{if(submit?.isConnected)submit.disabled=false;}
  });
  document.addEventListener('change',async e=>{try{if(e.target.id==='tenant-select'){tenant=e.target.value;restore();await loadPage();}if(e.target.id==='orders-mode'){mode=e.target.value;await loadPage();}if(e.target.id==='theme-brand'){selectedBrand=e.target.value;await loadPage();}}catch(error){toast(error.message);}});
  document.addEventListener('input',e=>{const f=e.target.closest('#theme-form');if(!f)return;
    const input=e.target;
    if(input.dataset.hex&&input.validity.valid)f.elements[input.dataset.hex].value=input.value;
    if(input.type==='color')input.nextElementSibling.value=input.value;
    paintTheme(themeFields(f));});
  document.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.matches('tr[data-action=order],.chart-hit')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));}});
  document.addEventListener('click',async e=>{const b=e.target.closest('[data-action]');if(!b||b.disabled)return;e.preventDefault();const a=b.dataset.action;try{
    if(a==='switch-business'){tenant=b.dataset.id;restore();page='overview';await loadPage();}
    else if(a==='period-today'){const now=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});filters={...filters,from:now,to:now};await loadPage();}
    else if(a==='nav'){if(b.dataset.page==='orders'&&reportDrill){orderFilters={};orderStatuses=[];orderPage=1;reportDrill=null;}page=b.dataset.page;await loadPage(b.dataset.segment);}
    else if(a==='report-back'){page='reports';await loadPage();}
    else if(a==='report-drill'){
      const kind=b.dataset.kind,value=b.dataset.value;reportDrill={kind,title:b.dataset.title};orderFilters={from:filters.from,to:filters.to,branch:filters.branch||''};orderStatuses=[];orderPage=1;
      if(kind==='active')orderStatuses=['new','unconfirmed','accepted','preparing','ready','delivering','sending','review'];
      if(kind==='completed'||kind==='product')orderStatuses=['completed','closed'];
      if(kind==='cancelled')orderStatuses=['cancelled'];
      if(kind==='transferred')orderStatuses=['transferred'];
      if(kind==='status')orderStatuses=[value];
      if(kind==='day')orderFilters.from=orderFilters.to=value;
      const keys={brand:'brandName',branch:'branchName',method:'methodName',fulfillment:'fulfillment',hour:'hour',product:'productId'};
      if(keys[kind])orderFilters[keys[kind]]=value;
      if(kind==='refunds')orderFilters.refunds='yes';
      page='orders';await loadPage();
    }
    else if(a==='refresh')await loadPage();
    else if(a==='close')await requestClose();
    else if(a==='logout'){if(!await UnagiAdmin.confirmAction('Выйти из кабинета?','На этом устройстве потребуется снова войти.','Выйти'))return;await api('/auth/logout',{method:'POST'});forgetViews();close();loginPage();}
    else if(a==='create'||a==='edit'){branchFormDraft=null;await recordForm(b.dataset.kind,a==='edit'?b.dataset.id:undefined);}
    else if(a==='orders-sort'){
      captureOrderFilters();
      const due=orderFilters.sort?orderFilters.sort==='due':orderFilters.dateBy==='delivery';
      orderFilters.sort=due?'latest':'due';orderPage=1;await loadOrderResults();
    }
    else if(a==='orders-page'){orderPage=Number(b.dataset.page);await loadOrderResults();}
    else if(a==='orders-status'){captureOrderFilters();const status=b.dataset.status;orderStatuses=status?(orderStatuses.includes(status)?orderStatuses.filter(s=>s!==status):[...orderStatuses,status]):[];orderPage=1;orderControls();await loadOrderResults();}
    else if(a==='orders-reset'||a==='orders-view'){
      const preorders=a==='orders-reset'?!!orderFilters.preorders:b.dataset.view==='preorders';
      if(page==='orders'&&a==='orders-view'&&preorders===!!orderFilters.preorders)return;
      const keep=page==='overview'&&!preorders?filters:a==='orders-view'&&page==='orders'&&!reportDrill?orderFilters:{};
      page='orders';
      reportDrill=null;
      const {preorders:previous,sort,dateBy,...remaining}=keep;
      orderFilters=preorders?{...remaining,preorders:'yes',dateBy:'delivery'}:{...remaining};
      orderStatuses=[];orderPage=1;await loadPage();
    }
    else if(a==='mango-demo'){
      if($('#mango-test'))return;
      const card=document.createElement('aside');card.id='mango-test';card.className='panel';
      card.innerHTML='<small>MANGO OFFICE · ТЕСТ</small><h2>Новый клиент</h2><p>+7 (000) 000-00-00</p><button class="btn primary">Ответить и открыть карточку</button> <button class="btn">Отклонить</button>';
      card.lastElementChild.onclick=()=>card.remove();
      card.querySelector('.primary').onclick=()=>{card.remove();phoneOrder({demo:true,number:'+7 (000) 000-00-00',name:''});};
      document.body.append(card);
    }
    else if(a==='mango-drafts'){
      const list=await api(endpoint('mango/drafts'));
      dialog('Черновики звонков',list.length?list.map(d=>panel(d.name+' · '+d.number,'<p>'+esc(d.address)+'</p><p>'+esc(d.items)+'</p><small>'+esc(new Date(d.updated).toLocaleString('ru-RU'))+'</small>')).join(''):notice('Нет черновиков','Сохранённые телефонные заказы появятся здесь.'));
    }
    else if(a==='mango-settings'){
      const path=endpoint('mango/settings'),s=await api(path);
      if(path!==endpoint('mango/settings'))return;
      const form=dialog('MANGO OFFICE',notice(s.configured?'API подключён':'Подключение АТС','Адрес внешней системы в MANGO · '+s.url)+
        select('actor','Оператор',user.id,s.users.map(x=>[x.id,x.name]))+field('extension','Внутренний номер (пусто — отвязать)','','tel','pattern="[0-9]{1,12}"')+
        field('key','Код ВАТС','','password','autocomplete="new-password"')+field('salt','Ключ подписи','','password','autocomplete="new-password"')+
        notice('Приём звонков на телефоне','Оставьте оба ключа пустыми, если они уже сохранены. Для уведомлений держите раздел «Заказы» открытым.'),
        'Проверить и сохранить',async f=>{const r=await api(path,{method:'POST',body:formData(f)});close();toast('Связь с MANGO установлена. Номеров: '+r.count);await loadPage();});
      const fill=()=>{form.elements.extension.value=s.extensions[form.elements.actor.value]||'';};
      form.elements.actor.onchange=fill;fill();
    }
    else if(a==='order')await orderDialog(b.dataset.id);
    else if(a==='brand-theme'){selectedBrand=b.dataset.id;page='appearance';await loadPage();}
    else if(a==='compare-theme'){
      const published=b.getAttribute('aria-pressed')!=='true';
      paintTheme(published?themeRecord.data.published:themeFields($('#theme-form')));
      b.setAttribute('aria-pressed',String(published));b.textContent=published?'Показать черновик':'Показать опубликованную';
    }
    else if(a==='palette'){
      const f=$('#theme-form');
      for(const [key,value] of Object.entries(palettes[b.dataset.id].colors)){
        f.elements[key].value=value;f.elements[key].nextElementSibling.value=value;
      }
      paintTheme(themeFields(f));
    }
    else if(a==='publish-theme'||a==='restore-theme'){
      const form=$('#theme-form');
      if(a==='publish-theme'&&!form.reportValidity())return;
      const restore=a==='restore-theme'?themeRecord.data.history.at(-2)?.version:undefined;
      dialog(restore?'Вернуть предыдущую версию?':'Опубликовать оформление?',`<p class="sub">${restore?'Вернём предыдущее оформление.':'Сохраним и опубликуем текущие настройки формы.'}</p>`,restore?'Вернуть версию':'Опубликовать',async()=>{if(!restore)await saveTheme(form);await api(endpoint('themes/'+selectedBrand+'/publish'),{method:'POST',body:{revision:themeRecord.revision,...(restore?{restoreVersion:restore}:{})}});close();toast('Оформление опубликовано');await loadPage();});
    }else if(a==='new-tenant')dialog('Новый бизнес',`<div class="form-grid">${field('id','Код бизнеса (латиница)','','text','required pattern="[a-zA-Z0-9_-]+" maxlength="80"')}${field('name','Название','','text','required maxlength="120"')}${field('email','Почта для уведомлений','','email','required')}</div>`,'Создать',async f=>{await api('/platform/tenants',{method:'POST',body:formData(f)});close();await loadPage();});
    else if(a==='restrictions'){const t=tenants.find(t=>t.id===b.dataset.id);dialog('Ограничения · '+t.name,notice('Существующие заказы останутся доступны','Ограничение приёма влияет только на новые заказы.')+check('acceptingOrders','Принимать новые заказы',t.accepting_orders)+check('theme','Ограничить оформление',t.disabled_features.includes('theme'))+check('promotions','Ограничить акции',t.disabled_features.includes('promotions'))+field('reason','Причина изменения','','text','required minlength="3"'),'Применить',async f=>{const x=formData(f);await api('/platform/tenants/'+t.id,{method:'PATCH',body:{acceptingOrders:!!x.acceptingOrders,disabledFeatures:['theme','promotions'].filter(k=>x[k]),reason:x.reason}});close();await loadPage();});}
    else if(a==='direct-wazzup'||a==='direct-gateway'){await messengerDialog('telegramDirect',false,a.slice(7));}
    else if(a==='messenger'||a==='messenger-off'){b.disabled=true;await messengerDialog(b.dataset.id,a==='messenger-off');}
    else if(a==='credentials'&&b.dataset.provider==='tbank'){
      const brandId=b.dataset.id,brand=overview.brands.find(item=>item.id===brandId);
      const saved=overview.integrations.find(i=>i.id==='tbank_'+brandId);
      const info=notice(saved?'Данные терминала уже сохранены':'Интернет-эквайринг',
        'Настройка применяется ко всем точкам бренда. Сохранение данных не включает оплату картой или СБП автоматически.');
      const fields=field('terminalKey','Номер терминала (TerminalKey)','','text','required maxlength="100" autocomplete="off" spellcheck="false"')+
        field('password','Пароль терминала','','password','required maxlength="1000" autocomplete="new-password"');
      const fromPoint=b.closest('form')?.dataset.branch;
      const bank=dialog('Т-Банк · '+brand.data.name,info+'<p class="sub">Скопируйте оба значения из настроек терминала интернет-эквайринга Т-Банка. Пароль от личного кабинета здесь не нужен.</p><div class="form-grid">'+fields+'</div>'+
        (saved?'<label><input type="checkbox" required> Заменить сохранённые данные терминала у всех точек бренда</label>':''),
        saved?'Заменить данные':'Сохранить данные',async f=>{
          const values=formData(f);
          await api(endpoint('integrations'),{method:'POST',body:{provider:'tbank',brandId,revision:saved?.revision??0,terminalKey:values.terminalKey.trim(),password:values.password.trim()}});
          f.reset();close();toast('Данные Т-Банка сохранены. Подключение ещё не проверено.');await loadPage();if(fromPoint)await branchPayments(fromPoint);
        });
      if(fromPoint)bank.goBack=()=>branchPayments(fromPoint);
    }
    else if(a==='credentials'){const provider=b.dataset.provider,brandId=b.dataset.id;dialog('Доступ · iiko',notice('Ключ не попадёт в приложение','После сохранения секретные значения обратно не показываются.')+`<div class="form-grid">${field('apiLogin','API-ключ ресторана iiko','','password','required autocomplete="off"')+field('appId','appId приложения iiko (для v2)','','text','autocomplete="off"')+field('clientSecret','clientSecret приложения iiko (для v2)','','password','autocomplete="off"')}</div>`,'Сохранить доступ',async f=>{await api(endpoint('integrations'),{method:'POST',body:{provider,brandId,...formData(f)}});close();toast('Доступ сохранён. Проверка интеграции ещё требуется.');await loadPage();});}
    else if(a==='check-iiko'||a==='menu-preview'){b.disabled=true;const result=await api(endpoint('integrations/'+b.dataset.id+'/'+a),{method:'POST'});if(a==='menu-preview'&&page==='catalog')await loadPage();dialog('Результат проверки',a==='check-iiko'?table(['Организация','ID'],result.organizations.map(o=>[esc(o.name),esc(o.id)])):`<p class="sub">${esc(result.message)}</p>`+table(['Категория','Позиций'],result.categories.map(c=>[esc(c.name),c.items])));}
    else if(a==='point-payments'){branchFormDraft=null;await branchPayments(b.dataset.branch);}
    else if(a==='branch-payments'){
      branchFormDraft={id:b.dataset.branch,revision:$('#dialog-form').pointRevision,changed:$('#dialog-form').changed(),fields:[...document.querySelectorAll('#dialog-form [name]')].map(e=>({name:e.name,value:e.value,checked:e.checked}))};
      await branchPayments(b.dataset.branch);
    }
    else if(a==='branch-payment-back')await recordForm('branch',b.dataset.branch);
    else if(a==='branch-payment-create')await recordForm('paymentMethod',undefined,b.dataset.branch);
    else if(a==='branch-payment-edit')await recordForm('paymentMethod',b.dataset.method,b.dataset.branch);
    else if(a==='payment-point'){
      const branch=b.dataset.branch,method=b.dataset.method,route=endpoint('payment-mappings/'+encodeURIComponent(branch)+'/'+encodeURIComponent(method));
      const result=await api(route),saved=result.mapping?.data||{},revision=result.mapping?.revision||0;
      const choices=[['','Выберите тип оплаты'],...result.types.map(t=>[t.id,t.name+' ('+t.kind+')'])];
      const chosen=result.types.some(t=>t.id===saved.iikoPaymentTypeId)?saved.iikoPaymentTypeId:'';
      const form=select('iikoPaymentTypeId','Тип оплаты в iiko',chosen,choices).replace('<select','<select required')+
        check('delivery','Действует на доставку',saved.delivery??true)+check('pickup','Действует на самовывоз',saved.pickup??true)+
        check('isDefault','Выбирать по умолчанию',saved.isDefault??false)+check('app','Отображать в приложении',saved.app??true)+
        check('site','Отображать на сайте',saved.site??true)+check('enabled','Активировать для точки',saved.enabled??true);
      const mapping=dialog(result.branch.name+' · '+result.method.name,notice('Настройки точки','Выберите тип из iiko. Перед запуском оплаты потребуется отдельно проверить банк и фискализацию.')+
        (!chosen&&saved.iikoPaymentTypeId?notice('Тип недоступен','Ранее выбранный тип удалён или недоступен в iiko. Выберите действующий тип.',true):'')+form,'Сохранить',async form=>{
          const x=formData(form);
          await api(route,{method:'PUT',body:{revision,iikoPaymentTypeId:x.iikoPaymentTypeId,enabled:!!x.enabled,delivery:!!x.delivery,pickup:!!x.pickup,app:!!x.app,site:!!x.site,isDefault:!!x.isDefault}});
          close();toast('Сопоставление сохранено для точки');await branchPayments(branch);
        });
      mapping.goBack=()=>branchPayments(branch);
    }
    else if(a==='check-menu-item'){
      const brandId=b.dataset.id,menu=await api('/public/'+encodeURIComponent(tenant)+'/published-menu/'+encodeURIComponent(brandId));
      const points=overview.branches.filter(x=>x.data.brandId===brandId&&x.data.active);
      const dishes=menu.products.filter(p=>!p.modifierGroups?.length&&p.canAddToCart);
      if(!points.length||!dishes.length)throw new Error('Для проверки нужна включённая точка и опубликованное меню.');
      dialog('Проверка меню iiko',notice('Проверка без отправки заказа','Сверяются цена и стоп-лист. Сейчас доступны блюда без добавок. Заказ не создаётся.')+
        select('branchId','Точка',points[0].id,points.map(p=>[p.id,p.data.name]))+
        select('productId','Блюдо',dishes.find(d=>d.id===b.dataset.product)?.id||dishes[0].id,dishes.map(p=>[p.id,p.name]))+
        field('quantity','Количество','1','number','required min="1" max="30" step="1"'), 'Проверить',async form=>{
          const x=formData(form);
          const result=await api(endpoint('checkout-check'),{method:'POST',body:{brandId,branchId:x.branchId,revision:menu.revision,items:[[x.productId,Number(x.quantity)]]}});
          const name=dishes.find(p=>p.id===x.productId)?.name||'';
          dialog('Результат проверки',notice(result.unavailable.length?'Недоступно в нужном количестве':'Блюдо доступно',name+' · '+rub(result.subtotalMinor)+'. '+result.message,!!result.unavailable.length));
        });
    }
    else if(a==='delivery-zones'||a==='refresh-zones'){
      const id=b.dataset.id;
      b.disabled=true;
      try{
        const data=await api(endpoint('delivery-zones/'+encodeURIComponent(id)),a==='refresh-zones'?{method:'POST',body:{}}:{});
        const age=Date.now()-data.at;
        dialog('Зоны доставки iiko',notice(data.at?'Обновлено '+date(data.at):'Нет данных',
          age>1800000?'Расчёт недоступен. Обновите зоны.':'Синхронизация каждые 15 минут. Суммы указаны до дополнительных скидок.',age>1800000)+
          button('Обновить из iiko','refresh-zones',`type="button" data-id="${esc(id)}"`,true)+
          data.points.map(p=>panel(p.name+' · '+p.zones.length+' зон',table(['Зона','Сумма блюд → доставка','Время'],p.zones.map(z=>{
            const tiers=z.tiers.slice().sort((a,b)=>a.min-b.min);
            return [esc(z.name),tiers.map(t=>t.supported&&t.fee!=null?'от '+rub(t.min)+' → '+rub(t.fee):'Нужна проверка').join('<br>'),tiers.map(t=>esc(t.minutes)+' мин').join('<br>')];
          })))).join(''));
      }finally{b.disabled=false;}
    }
    else if(a==='menu-parents')await editMenuParents(b.dataset.id);
    else if(a==='cover-video'){
      const brand=b.dataset.id,r=await api(endpoint('menu-videos/'+brand));
      const attrs=`data-brand="${esc(brand)}"`;
      dialog('Видео первого экрана',notice('Обложка меню','Видео листаются свайпом и воспроизводятся без звука. Первым показывается верхний ролик. Рекомендуем формат 9:16.')+
        button('Добавить видео','upload-cover',attrs,true)+r.coverVideos.map(({video,title,productId},i)=>{
          const props=attrs+` data-file="${esc(video.split('/').pop())}" data-title="${esc(title)}" data-product-id="${esc(productId||'')}"`;
          return panel((i+1)+'. '+(title||'Без заголовка'),`<video muted playsinline controls preload="metadata" width="160" src="${esc(video)}"></video><div>`+
            button('Настроить видео','rename-cover',props)+button('Заменить','upload-cover',props)+button('Убрать','remove-cover',props)+'</div>');
        }).join(''));
    }
    else if(a==='rename-cover'){
      const {brand,file,title,productId}=b.dataset,r=await api(endpoint('menu-videos/'+brand));
      dialog('Настройка видео',field('title','Заголовок',title,'text','maxlength="100"')+
        select('productId','Открывать блюдо по нажатию',productId||'',[['','Без перехода'],...r.products.map(p=>[p.id,p.name])]),'Сохранить',async form=>{
        await api(endpoint('menu-videos/'+brand),{method:'PATCH',body:{file,title:form.elements.title.value,productId:form.elements.productId.value}});
        close();toast('Заголовок сохранён');
      });
    }
    else if(a==='remove-cover'){
      if(!await UnagiAdmin.confirmAction('Убрать видео?','Ролик исчезнет с первого экрана.','Убрать',true))return;
      await api(endpoint('menu-videos/'+b.dataset.brand+'?file='+encodeURIComponent(b.dataset.file)),{method:'DELETE'});close();toast('Видео первого экрана убрано');
    }
    else if(a==='menu-videos'){
      const brand=b.dataset.id,r=await api(endpoint('menu-videos/'+brand));
      dialog('Блюда меню',notice('Видео внутри товара','Выберите блюдо, чтобы настроить его видео.')+table(['Позиция','Видео',''],r.products.map(p=>[esc(p.name),p.video?'Загружено':'Нет',button('Открыть товар','product-video',`data-brand="${brand}" data-id="${p.id}"`)])));
    }
    else if(a==='product-video'){
      const brand=b.dataset.brand,id=b.dataset.id,r=await api(endpoint('menu-videos/'+brand));
      const p=r.products.find(x=>x.id===id);
      if(!p)throw new Error('Позиция не найдена в опубликованном меню');
      const attrs=`data-brand="${esc(brand)}" data-id="${esc(id)}"`;
      dialog('Видео · '+p.name,(p.video?`<video controls playsinline width="180" src="${esc(p.video)}"></video>`:'<p>Видео ещё не загружено.</p>')+
        panel('Карточка товара',button(p.video?'Заменить видео':'Добавить видео','upload-video',attrs,true)+(p.video?button('Убрать видео','remove-video',attrs):'')));
    }
    else if(a==='upload-video'||a==='upload-cover'){
      const brand=b.dataset.brand,id=b.dataset.id,cover=a==='upload-cover';
      const coverFields=cover?field('title','Заголовок',b.dataset.title||'','text','maxlength="100"')+select('productId','Открывать блюдо по нажатию',b.dataset.productId||'',[['','Без перехода'],...(await api(endpoint('menu-videos/'+brand))).products.map(p=>[p.id,p.name])]):'';
      dialog(cover?'Видео первого экрана':'Загрузить видео',coverFields+field('video','Видеофайл','','file','accept="video/mp4,video/quicktime,video/webm" required')+'<p class="sub">До 30 МБ, до 60 секунд. Обработка может занять до двух минут. '+(cover?'Звук будет удалён. Ролик появится при следующем запуске приложения.':'Ролик появится при открытии блюда.')+'</p>','Загрузить',async form=>{
        const file=form.elements.video.files[0];if(!file||file.size>30*1024*1024)throw new Error('Выберите видео размером до 30 МБ');
        const submit=form.querySelector('[type=submit]');submit.textContent='Загружаем и обрабатываем…';
        const suffix=cover?'?'+new URLSearchParams({title:form.elements.title.value,productId:form.elements.productId.value,...(b.dataset.file?{file:b.dataset.file}:{append:'1'})}):'/'+id;
        try {const response=await fetch('/api'+endpoint('menu-videos/'+brand+suffix),{method:'PUT',credentials:'same-origin',headers:{'content-type':'application/octet-stream','x-csrf-token':user.csrf},body:file});await UnagiResponse(response);close();toast('Видео опубликовано');}
        finally {submit.textContent='Загрузить';}
      });
    }
    else if(a==='remove-video'){if(!await UnagiAdmin.confirmAction('Убрать видео?','В карточке останется фотография блюда.','Убрать',true))return;await api(endpoint('menu-videos/'+b.dataset.brand+'/'+b.dataset.id),{method:'DELETE'});close();toast('Видео убрано. Карточка снова обычная.');}
    else if(a==='preview-catalog'){
      const brandId=b.dataset.id,r=await api(endpoint('menu-preview/'+brandId));
      dialog('Предпросмотр меню',notice('Меню готово к публикации',`${r.products.length} вариантов блюд. ${r.categories.length-1} групп. Публикация заменит текущую витрину этого бренда.`)+(r.warnings.length?notice('Замечания',r.warnings.join('; '),true):'')+table(['Блюдо','Цена','Добавки'],r.products.map(p=>[esc(p.name),rub(p.priceMinor),p.modifierGroups.length?'Есть · выбор в карточке блюда':'Нет'])),'Опубликовать',async()=>{await api(endpoint('menu-publish/'+brandId),{method:'POST',body:{snapshotId:r.snapshotId,revision:r.publishedRevision}});close();toast('Меню опубликовано. Перезапустите приложение, чтобы загрузить его.');await loadPage();});
    }
    else if(a==='new-invitation')dialog('Пригласить владельца',field('email','Почта владельца','','email','required')+field('days','Срок действия, дней',7,'number','required min="1" max="30"'),'Создать ссылку',async f=>{const b=formData(f);const r=await api('/platform/invitations',{method:'POST',body:{email:b.email,days:Number(b.days)}});await loadPage();dialog('Приглашение создано',notice('Сохраните ссылку','Она даёт право создать кабинет владельца и больше не будет показана.')+field('url','Ссылка для клиента',r.url,'text','readonly'));});
    else if(a==='revoke-invitation'){if(!await UnagiAdmin.confirmAction('Отозвать приглашение?','Ссылка перестанет действовать.','Отозвать',true))return;await api('/platform/invitations/'+b.dataset.id+'/revoke',{method:'POST'});await loadPage();}
    else if(a==='courier-resolve'){
      const path=endpoint('couriers/'+encodeURIComponent(b.dataset.id));
      if(await UnagiAdmin.confirmAction(b.textContent+'?',b.dataset.decision==='confirm'?'Подтвердите только после получения наличных.':'Проверьте фактический результат. Статус iiko не изменится.','Подтвердить')){
        await api(path,{method:'POST',body:{action:'resolve',operation:b.dataset.operation,decision:b.dataset.decision}});
        await loadPage();
      }
    }
    else if(a==='courier-refresh')await loadPage();
    else if(a==='courier-new'||['courier-login','courier-disable','courier-issue','courier-close'].includes(a)){
      const businessId=tenant;
      const save=async(path,body)=>{
        if(tenant!==businessId)return;
        const result=await api(endpoint(path),{method:'POST',body});
        if(tenant!==businessId)return;
        close();await loadPage();
        if(result.code&&tenant===businessId)dialog('Одноразовый код',notice(result.code,'Передайте лично курьеру. Код действует 15 минут и показывается один раз.'));
      };
      const loginFields=field('phone','Телефон для входа',b.dataset.phone||'','tel','required maxlength="32" placeholder="+7 900 000-00-00"')+field('password','Пароль · от 10 символов','','password','required minlength="10" maxlength="128" autocomplete="new-password"');
      if(a==='courier-login'){
        dialog('Телефон и пароль',notice('Текущий сеанс завершится','Передайте новый пароль курьеру лично.')+loginFields,'Сохранить',f=>save('couriers/'+encodeURIComponent(b.dataset.id),{...formData(f),action:'login'}));
      }else if(a==='courier-new'){
        const points=overview.branches.filter(x=>x.data.active).map(x=>[x.id,x.data.name]);
        if(!points.length)return toast('Сначала включите точку');
        dialog('Новый курьер',select('branch','Точка',points[0][0],points)+select('iiko','Курьер из iiko','',[])+loginFields,'Создать',f=>save('couriers',formData(f)));
        const form=$('#dialog-form'),point=form.elements.branch,person=form.elements.iiko,submit=form.querySelector('[type=submit]');
        person.required=true;
        let version=0;
        async function refresh(){
          const current=++version;
          submit.disabled=person.disabled=true;
          person.replaceChildren(new Option('Загрузка…',''));
          try{
            const people=await api(endpoint('couriers/directory?branch='+encodeURIComponent(point.value)));
            if(!form.isConnected||current!==version||businessId!==tenant)return;
            person.replaceChildren(new Option(people.length?'Выберите курьера':'Нет доступных курьеров',''));
            for(const p of people)person.add(new Option(p.name,p.id));
            person.disabled=!people.length;
          }catch(err){
            if(form.isConnected&&current===version){
              person.replaceChildren(new Option('Список недоступен',''));
              dialogError(err.message);
            }
          }
        }
        point.onchange=refresh;
        person.onchange=()=>{submit.disabled=!person.value;};
        await refresh();
      }else{
        const action=a.slice(8);
        const title={issue:'Выдать новый код и завершить старый сеанс?',disable:'Отключить доступ курьера?',close:'Закрыть смену?'}[action];
        if(await UnagiAdmin.confirmAction(title,action==='issue'?'Доступ будет включён.':'Назначения в iiko не изменятся.','Подтвердить'))await save('couriers/'+encodeURIComponent(b.dataset.id),{action});
      }
    }
    else if(a==='new-user')dialog('Новый сотрудник',`<div class="form-grid">${field('name','Имя','','text','required')}${field('email','Почта','','email','required')}${select('role','Роль','operator',(user.role==='platform'?['owner','manager','operator','analyst']:['manager','operator','analyst']).map(k=>[k,label(k)]))}${field('password','Начальный пароль — от 14 символов','','password','required minlength="14" autocomplete="new-password"')}</div>`,'Создать',async f=>{await api(endpoint('users'),{method:'POST',body:formData(f)});close();await loadPage();});
    else if(a==='staff-role'){
      const id=b.dataset.id;
      dialog('Изменить роль сотрудника',select('role','Новая роль',b.dataset.role,['operator','manager','analyst'].map(k=>[k,label(k)]))+notice('Сеансы будут завершены','После смены роли сотруднику нужно войти заново.'),'Сменить роль',async form=>{
        const {role}=formData(form);
        if(role!==b.dataset.role)await api(endpoint('users/'+encodeURIComponent(id)),{method:'PATCH',body:{role}});
        close();await loadPage();
      });
    }
    else if(a==='user-active'){if(!await UnagiAdmin.confirmAction(...(b.dataset.active==='true'?['Включить учётную запись?','Сотрудник сможет войти в кабинет.','Включить']:['Отключить сотрудника?','Все его сеансы будут завершены.','Отключить',true])))return;await api(endpoint('users/'+b.dataset.id),{method:'PATCH',body:{active:b.dataset.active==='true'}});await loadPage();}
    else if(a==='new-invoice')dialog('Сформировать счёт',field('period','Месяц',new Date().toISOString().slice(0,7),'month','required'),'Сформировать',async f=>{await api(endpoint('invoices'),{method:'POST',body:formData(f)});close();await loadPage();});
    else if(a==='invoice-paid')dialog('Подтверждение оплаты счёта',field('reference','Номер документа / комментарий','','text','required minlength="3"'),'Отметить оплату',async f=>{await api(endpoint('invoices/'+b.dataset.id+'/paid'),{method:'POST',body:formData(f)});close();await loadPage();});
    else if(a==='queue-mail'){const result=await api('/platform/mail/reminders',{method:'POST'});toast('Писем добавлено: '+result.queued);await loadPage();}
    else if(a==='export'){const response=await fetch('/api'+endpoint('reports?'+reportQuery()+'&format=csv'),{credentials:'same-origin'});if(!response.ok)throw new Error('Экспорт не выполнен');const url=URL.createObjectURL(await response.blob());const link=document.createElement('a');link.href=url;link.download='unagi-orders.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }catch(error){dialogError(error.message);}finally{if(b.isConnected)b.disabled=false;}});
  let guestRequest=0;
  async function guestPage(target,selected='',view){
    const seq=++guestRequest;
    if(view)selected=view.saved||'';
    const path=endpoint('guest-segments'),builder=page==='segments';
    const {segments,sync}=await api(path);
    if(!target.isConnected||seq!==guestRequest)return;
    const reload=id=>guestPage(target,id);
    UnagiAdmin.guests(target,{...context(),selected,builder,view,path,segments,sync,reload,open:openGuest,
      compose:id=>{if(target.isConnected){page='push';return loadPage(id);}},
      record:q=>{guestViews[page]=q;remember();},
      importCsv:()=>importGuests(path,()=>reload()),
      remove:saved=>dialog('Удалить сегмент?', '<p>«'+esc(saved.name)+'» исчезнет из списка. Все гости останутся в базе.</p>','Удалить',async()=>{
        await api(path+'/'+saved.id+'?revision='+saved.revision,{method:'DELETE'});
        close();
        if(target.isConnected)await reload();
      })
    });
    function orderInformation(o){
      const delivery=o.mode==='delivery',pickup=o.mode==='pickup';
      const when=value=>value?orderDate(value):null;
      const group=(title,fields)=>{
        const pairs=fields.filter(([,v])=>v!==undefined&&v!==null&&String(v).trim()!=='');
        if(!pairs.length)return '';
        return `<section class="guest-order-block"><h4>${esc(title)}</h4><dl>${pairs.map(([label,value])=>
          `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></section>`;
      };
      return group('Получение',[
        [delivery?'Адрес доставки':pickup?'Адрес самовывоза':'Адрес точки',o.address||'Адрес не передан'],
        ['Клиент',o.name],['Телефон в заказе',o.phone],['Бренд',o.brand],['Точка',o.branch],
        ['Тип заказа',label(o.mode)],['Зона доставки',o.zone],['Курьер',o.courier],
        ['Гостей',o.guests],['Приборов',o.cutlery],['Комментарий к заказу',o.comment],
        ['Комментарий к доставке',o.deliveryComment!==o.comment?o.deliveryComment:null],
        ['Источник',o.source],['Маркетинговый канал',o.marketing]
      ])+group('Статус и время · МСК',[
        ['Статус',label(o.status)],['Причина отмены',o.reason],['Комментарий к отмене',o.cancelComment],
        ['Создан',when(o.created_at)],['Подтверждён',when(o.confirmed)],
        ['Срок',o.asap===true?'Как можно скорее':o.asap===false?'К назначенному времени':null],
        ['Плановое время',when(o.expected)],['Приготовлен',when(o.ready)],
        ['Передан курьеру',delivery?when(o.sent):null],[delivery?'Доставлен':'Выдан',when(o.actual)],
        ['Закрыт',when(o.closed)]
      ])+group('Оплата',[
        ['Способ',o.payment||'Не указан'],['Статус оплаты',o.paymentStatus?label(o.paymentStatus):null],
        ['Доставка',o.fee!=null?rub(o.fee):null],['Скидка',o.discount>0?rub(o.discount):null],
        ['Возврат',o.refund>0?rub(o.refund):null],['Итого',rub(o.total)]
      ]);
    }
    async function openGuest(g,n=1){
      const data=await api(path+'/history',{method:'POST',body:{token:g.token,page:n}});
      if(!target.isConnected)return;
      const body=data.orders.map(o=>{
        const lines=(o.lines||[]).map(l=>`<li><span>${esc(l.name||'Позиция')} × ${esc(l.quantity??1)}</span><b>${rub(l.sum)}</b></li>`).join('');
        return `<details class="guest-order"><summary>
          <span><strong>№ ${esc(o.number||'—')} · ${orderDate(o.created_at)}</strong><small>${esc(o.branch)} · ${esc(label(o.mode))}</small></span>
          <span><strong>${rub(o.total)}</strong><small>${esc(label(o.status))}</small></span></summary>
          ${orderInformation(o)}
          <h4>Состав заказа</h4>
          <ul>${lines||'<li>Нет данных о составе</li>'}</ul>
          <p class="dim">ID заказа · ${esc(o.id)}</p>
          ${o.archived?'':button('Открыть заказ','order',`data-id="${esc(o.id)}"`)}</details>`;
      }).join('');
      const pager=data.count>10?`<div class="orders-pagination">${button('Назад','guest-prev',n===1?'disabled':'')} ${n} / ${Math.ceil(data.count/10)} ${button('Далее','guest-next',n*10>=data.count?'disabled':'')}</div>`:'';
      dialog(g.anonymous?'Служебный номер':g.name||'Гость',`<p>${esc(g.phone)} · ${g.registered?'Зарегистрирован в приложении':'Без регистрации'}</p>
        ${g.anonymous?'<p class="notice warning">Общий номер разных гостей. Эти заказы исключены из персональных сегментов.</p>':''}
        <div class="guest-summary"><span>Завершено <b>${g.orders}</b></span><span>Сумма <b>${rub(g.total)}</b></span><span>Средний чек <b>${rub(g.average)}</b></span></div>
        <h3>История заказов · ${data.count}</h3>
        <p class="dim">Заказы сопоставлены по телефону. Время московское. Нажмите заказ, чтобы увидеть адрес, оплату и состав.</p>
        ${body||'<p>В загруженной истории нет заказов с этим номером.</p>'}${pager}`);
      for(const [action,step] of [['guest-prev',-1],['guest-next',1]]){
        const el=$('#modal [data-action="'+action+'"]');
        if(el)el.onclick=e=>{e.preventDefault();openGuest(g,n+step).catch(error=>dialogError(error.message));};
      }
    }
  }
  function parseGuestCsv(text){
    // GuestListReport contains unquoted line breaks inside the comment column.
    if(/^PhoneNumber;Name;Email;MagnetCards;Comment;WhenCreated\r?\n/.test(text)){
      const [head,...records]=text.trimEnd().split(/\r?\n(?=\+?\d*;)/);
      if(records.length&&records.every(r=>r.split(';').length===6&&/;\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2}$/.test(r)))
        return [head.split(';'),...records.map(r=>r.split(';'))];
      throw Error('Проверьте структуру GuestListReport. Не все строки удалось прочитать.');
    }
    const header=text.split(/\r?\n/,1)[0],sep=header.includes(';')?';':header.includes('\t')?'\t':',';
    const rows=[];let row=[],cell='',quote=false;
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(ch==='"'){
        if(quote&&text[i+1]==='"'){cell+='"';i++;}else quote=!quote;
      }else if(!quote&&(ch===sep||ch==='\n'||ch==='\r')){
        row.push(cell.trim());cell='';
        if(ch!==sep){if(row.some(Boolean))rows.push(row);row=[];if(ch==='\r'&&text[i+1]==='\n')i++;}
      }else cell+=ch;
    }
    if(quote)throw Error('Незакрытые кавычки в CSV');
    row.push(cell.trim());if(row.some(Boolean))rows.push(row);
    if(rows.length<2)throw Error('Нужны заголовки столбцов и хотя бы один гость');
    return rows;
  }
  function importGuests(path,refresh){
    let rows;
    dialog('Импорт гостей iiko',`<p>В iiko.biz откройте «Гости» и выгрузите список в CSV или CSV.GZ. Выберите столбцы для импорта. Существующие номера не изменятся.</p>
      <input type="file" accept=".csv,.tsv,.gz" required id="guest-file"><div id="csv-map"></div>`,'Добавить новых',async form=>{
      if(!rows)throw Error('Сначала выберите корректный CSV');
      const v=formData(form),total={added:0,invalid:0,existing:0};
      for(let i=1;i<rows.length;i+=500){
        const body=rows.slice(i,i+500).map(r=>({name:(r[v.csvName]||'').slice(0,200),phone:(r[v.csvPhone]||'').slice(0,40)}));
        const result=await api(path+'/import',{method:'POST',body});
        for(const k in total)total[k]+=result[k];
        $('#csv-map').querySelector('p').textContent='Обработано '+Math.min(rows.length-1,i+499)+' из '+(rows.length-1);
      }
      close();await refresh();
      dialog('Импорт завершён',`<p>Добавлено ${total.added}. Уже в базе или повторяются ${total.existing}. Некорректный номер ${total.invalid}.</p>`);
    });
    $('#guest-file').onchange=async e=>{
      const file=e.target.files[0],map=$('#csv-map');rows=null;map.innerHTML='';
      if(!file)return;
      try{
        if(file.size>20*1024*1024)throw Error('Разделите файл на части по 20 МБ');
        let bytes=await file.arrayBuffer();
        const header=new Uint8Array(bytes);
        if(header[0]===31&&header[1]===139){
          const chunks=[];let size=0;
          const reader=file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
          for(;;){
            const {done,value}=await reader.read();if(done)break;
            if((size+=value.length)>64*1024*1024){await reader.cancel();throw Error('Распакованный файл больше 64 МБ');}
            chunks.push(value);
          }
          bytes=await new Blob(chunks).arrayBuffer();
        }
        let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{text=new TextDecoder('windows-1251').decode(bytes);}
        rows=parseGuestCsv(text);
        const cols=rows[0].map((s,i)=>[String(i),s||'Столбец '+(i+1)]);
        const phone=cols.find(x=>/телефон|phone|мобильн/i.test(x[1]))?.[0];
        const name=cols.find(x=>/^имя|фио|name|^гость/i.test(x[1]))?.[0];
        map.innerHTML='<p>Строк в файле '+(rows.length-1)+'</p>'+select('csvPhone','Телефон',phone,cols)+select('csvName','Имя',name,[['','Не импортировать'],...cols]);
      }catch(error){map.textContent=error.message;}
    };
  }
  async function checkDelays(){
    const content=$('#content'),scope=tenant;
    if(!content||!user||!['platform','owner','manager','operator'].includes(user.role))return;
    try{
      const list=await api(endpoint('delays'));
      if(!content.isConnected||tenant!==scope)return;
      const alerts=content.querySelector('#order-alerts');
      const count=content.querySelector('#attention-count');
      if(count)count.textContent=String(list.length);
      if(alerts){delays=list;UnagiAdmin.orderAlerts(alerts,delays);return;}
      const marker=content.parentElement.querySelector('#attention-toggle');
      if(marker){marker.hidden=!list.length;marker.textContent='Заказы, требующие внимания · '+list.length}
      const extra=content.parentElement.querySelector('#extra-alerts');
      if(extra)UnagiAdmin.orderAlerts(extra,list);
    }catch{}
  }
  async function checkImport(){
    const box=$('#import-warning'),scope=tenant;
    if(!box||!user||document.hidden)return;
    try{
      const info=await api(endpoint('order-import-status?all=yes'));
      if(!box.isConnected||tenant!==scope)return;
      syncInfo=info;paintSync();
      const list=info.filter(x=>x.warning);
      const details=list.map(x=>[x.branch,x.failed?'сбой за '+x.failed.split('-').reverse().join('.'):'',x.synced?'последняя синхронизация '+orderDate(x.synced)+' МСК':''].filter(Boolean).join(' · '));
      box.innerHTML=list.length?notice('Часть заказов из iiko может отсутствовать',details.join(' / '),true):'';
    }catch{if(box.isConnected&&tenant===scope){syncInfo=null;paintSync();box.innerHTML=notice('Не удалось проверить синхронизацию с iiko','Проверка повторится через минуту.',true);}}
  }
  setInterval(checkImport,60000);
  setInterval(checkDelays,20000);
  initialize();
  setInterval(()=>{if(user&&!document.hidden&&!$('dialog[open]')&&['overview','orders','reports'].includes(page))loadPage();},300000);
})();
