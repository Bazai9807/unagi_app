/* No credentials, secrets, or session tokens are stored in localStorage. */
(() => {
  'use strict';
  const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const rub=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(Number(n||0)/100);
  const orderDate=s=>new Date(s).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'});
  const date=s=>new Date(s).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
  const labels={sending:'Проверяем отправку',unconfirmed:'Ждёт звонка',rejected:'Ошибка создания',review:'Проверить сумму',delivered:'Доставлен',closed:'Закрыт',new:'Новый',accepted:'Принят',preparing:'Готовится',ready:'Готов',delivering:'Доставляется',completed:'Выполнен',cancelled:'Отменён',transferred:'Перенесён на другую точку',unpaid:'Не оплачен',paid:'Оплачен',refunded:'Возвращён',delivery:'Доставка',pickup:'Самовывоз',dinein:'В зале',pending:'В очереди',sending:'Отправка',sent:'Отправлено',unknown:'Результат неизвестен',owner:'Владелец',manager:'Управляющий',operator:'Оператор',analyst:'Аналитик',platform:'Разработчик',cash:'Наличные',card:'Карта',sbp:'СБП',qr:'QR-код',manual:'Ручное подтверждение'};
  const label=s=>labels[s]||s;
  const portal='business';
  const portalTitle=()=> 'Кабинет бизнеса';
  const technical=(...args)=>['platform','owner'].includes(user.role)?field(...args):'';
  let user=null,tenant='unagi',tenants=[],overview=null,page='overview',mode='live',pageRows=[],themeRecord=null,modalSubmit=null,toastTimer;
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
    const pages=[...nav.map(n=>n[0]),'segments','guestSync','payments'];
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
    try{sessionStorage.removeItem(viewKey());}catch{}
  }
  const nav=[['overview','📊','Обзор'],['tenants','🏢','Бизнесы'],['invitations','✉️','Приглашения'],['orders','📦','Заказы'],['deletionRequests','🗑','Удаление аккаунтов'],['brands','🍣','Бренды и точки'],['legalEntity','🏢','Продавцы'],['catalog','📖','Меню'],['push','🔔','Уведомления'],['guests','👤','Гости'],['loyalty','🎁','Лояльность'],['appSettings','⚙','Настройки'],['appearance','🎨','Оформление'],['reports','📖','Аналитика'],['team','👥','Сотрудники'],['billing','🧾','Тариф и счета'],['integrations','🔗','Интеграции'],['audit','📋','Журнал действий'],['mail','✉️','Письма'],['security','🔒','Безопасность']];
  function allowed(key){if(['tenants','mail','invitations','guestSync'].includes(key))return user.role==='platform';if(key==='integrations')return ['platform','owner'].includes(user.role);if(['team','billing','guests','segments'].includes(key))return ['platform','owner'].includes(user.role);if(['reports'].includes(key))return ['platform','owner','manager','analyst'].includes(user.role);if(['appSettings','audit','billing','push','loyalty','appearance','payments','brands','legalEntity','deletionRequests'].includes(key))return ['platform','owner','manager'].includes(user.role);return true;}
  function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4000);}
  async function api(path,options={}){
    const headers={...(options.body?{'content-type':'application/json'}:{}),...(user?{'x-csrf-token':user.csrf}:{}),...options.headers};
    const response=await fetch('/api'+path,{credentials:'same-origin',...options,headers,body:options.body?JSON.stringify(options.body):undefined});
    return UnagiResponse(response);
  }
  const endpoint=tail=>'/admin/'+encodeURIComponent(tenant)+'/'+tail;
  const pill=(text,type='')=>`<span class="pill ${type}">${esc(text)}</span>`;
  const button=(text,action,extra='',primary=false)=>`<button class="btn ${primary?'primary':''}" data-action="${action}" ${extra}>${text}</button>`;
  const empty=(title,description)=>`<div class="empty"><div class="empty-icon">◌</div><strong>${esc(title)}</strong>${esc(description)}</div>`;
  const notice=(title,text,warn=false)=>`<div class="notice ${warn?'warning':''}"><span>ⓘ</span><div><strong>${esc(title)}</strong>${esc(text)}</div></div>`;
  function table(headers,records){return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${records.map(r=>'<tr>'+r.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;}
  function panel(title,body,action=''){return `<section class="panel"><div class="panel-head"><h2>${esc(title)}</h2>${action}</div>${body}</section>`;}
  function heading(title,description,actions=''){return `<div class="page-head"><div><div class="eyebrow">${user.role==='platform'?'Разработчик / управление платформой':'Владелец / мой бизнес'}</div><h1>${esc(title)}</h1><p class="sub">${esc(description)}</p></div><div class="actions">${actions}</div></div>`;}
  function shell(){
    $('#app').innerHTML=`<div class="shell"><aside class="sidebar"><div class="wordmark"><img src="/assets/unagi-logo.png" alt="UNAGI"></div><div class="side-label">${portalTitle()}</div><nav>${nav.filter(n=>allowed(n[0])).map(navItem).join('')}</nav><div class="side-bottom">${user.role==='platform'?`<select id="tenant-select" class="tenant-select" aria-label="Выбрать бизнес">${tenants.map(t=>`<option value="${esc(t.id)}" ${tenant===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select>`: ''}<strong>${esc(user.name)}</strong>${esc(label(user.role))}<br><button class="logout" data-action="logout">Выйти из кабинета ↗</button></div></aside><div class="main"><div id="import-warning" role="alert"></div><main class="content" id="content"><div class="loading">Загружаем данные…</div></main></div></div>`;
  }
  function drillAttrs(kind,value='',title=''){return `data-action="report-drill" data-kind="${esc(kind)}" data-value="${esc(value)}" data-title="${esc(title)}"`;}
  function stats(summary){return `<div class="stats">${[['Сумма заказов',rub(summary.orderValue),'До вычета отмен и возвратов','all'],['Заказы',summary.orders,'В выбранном периоде','all'],['Средний выполненный заказ',rub(summary.average),'Только выполненные заказы','completed'],['Отмены',summary.cancelled,'Без переносов на другие точки','cancelled'],['Переносы',summary.transferred||0,'На другую точку','transferred']].map(([title,value,foot,kind])=>`<article class="stat"><button class="stat-drill" ${drillAttrs(kind,'',title)}><div class="stat-label">${title}<span>↗</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></button>${kind==='cancelled'?`<button class="refund-drill" ${drillAttrs('refunds','','Возвраты')}>Возвраты: ${rub(summary.refunds)} →</button>`:''}</article>`).join('')}</div>`;}
  function chart(data){
    if(!data.length)return `<div class="chart-empty"><div><strong>Здесь появится динамика заказов</strong><span class="sub">График строится по сохранённым данным</span></div></div>`;
    const max=Math.max(...data.map(d=>d.value),1),width=680,height=160,step=(width-35)/Math.max(data.length-1,1),points=data.map((d,i)=>[18+i*step,height-15-d.value/max*(height-35)]);
    return `<svg class="chart" viewBox="0 0 700 190" role="img" aria-label="Динамика суммы заказов по дням"><path class="chart-grid" d="M15 25H680M15 70H680M15 115H680M15 160H680"/><path class="chart-fill" d="M${points[0][0]} 160L${points.map(p=>p.join(' ')).join('L')}L${points.at(-1)[0]} 160Z"/><path class="chart-line" d="M${points.map(p=>p.join(' ')).join('L')}"/>${points.map((p,i)=>`<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#54836b"><title>${esc(data[i].label)}: ${rub(data[i].value)}</title></circle>`).join('')}${points.map((p,i)=>`<rect class="chart-hit" x="${i?Math.max(0,(points[i-1][0]+p[0])/2):0}" y="0" width="${(i===points.length-1?700:(p[0]+points[i+1][0])/2)-(i?(points[i-1][0]+p[0])/2:0)}" height="170" fill="transparent" tabindex="0" role="button" aria-label="Заказы за ${esc(data[i].label)}: ${rub(data[i].value)}" ${drillAttrs('day',data[i].label,'Заказы за '+data[i].label)}><title>${esc(data[i].label)}: ${rub(data[i].value)} — открыть заказы</title></rect>`).join('')}<text class="chart-label" x="15" y="184">${esc(data[0].label)}</text><text class="chart-label" x="610" y="184">${esc(data.at(-1).label)}</text></svg>`;
  }
  function bars(data,money=false,kind='all'){if(!data.length)return empty('Пока нет данных','Отчёт заполнится после заказов');const max=Math.max(...data.map(d=>d.value),1);return `<div class="panel-body metrics-list">${data.map(d=>`<button class="metric-row metric-drill" ${drillAttrs(kind,kind==='product'?d.productId:d.label,label(d.label))}><span>${esc(label(d.label))}</span><progress max="${max}" value="${d.value}"></progress><strong>${money?rub(d.value):d.value} ↗</strong></button>`).join('')}</div>`;}
  function reportQuery(){return new URLSearchParams({...filters,mode}).toString();}
  function renderSecurity(target){
      target.innerHTML=heading('Безопасность','Защита доступа к кабинету.')+panel('Ваша сессия',`<div class="panel-body"><p>${esc(user.email)} · ${esc(label(user.role))}</p><p class="sub">Сессия действует до 8 часов. Cookie недоступна JavaScript.</p><div class="section-space">${button('Выйти','logout')}</div></div>`);
  }
  async function loadPage(){if(!allowed(page))page='overview';remember();shell();if(page!=='orders')checkDelays();checkImport();try{const target=$('#content');if(page==='security'){renderSecurity(target);return;}const snapshot=await api(endpoint('overview'));if(!target.isConnected)return;overview=snapshot;
    if(page==='overview'){
      const canReport=allowed('reports');const report=canReport?await api(endpoint('reports?'+reportQuery())):null;
      const orders=await api(endpoint('orders?mode='+mode));
      target.innerHTML=heading(user.role==='platform'?'Платформа и клиенты':'Мой бизнес',user.role==='platform'?'Управление подключениями и обслуживание выбранного клиента.':'Заказы, продажи и работа ваших заведений.',button('Предзаказы','orders-view','data-view="preorders"')+button('↻ Обновить','refresh'))+
        notice('Приём заказов',overview.capabilities.orders==='live'?'Реальные заказы первой точки. Оплата наличными при получении.':'Приём реальных заказов отключён.')+
        (report?stats(report.summary):'')+`<div class="columns">${panel('Заказы по дням','<div class="panel-body">'+(report?chart(report.byDay):empty('Отчёт недоступен','Для вашей роли открыт только список заказов'))+'</div>',pill('Реальные заказы'))}${panel('Подключения',`<div class="panel-body">${[['iiko','Меню и заказы',overview.integrations.some(i=>i.provider==='iiko')?'Ключ сохранён':'Не настроено'],['₽','Т-Банк',overview.integrations.some(i=>i.provider==='tbank')?'Данные сохранены, требуется проверка':'Нет данных о подключении'],['🎁','iikoCard','Готовность бонусов требует проверки'],['↗','Вход по звонку',overview.capabilities.call==='not_configured'?'Не настроен':'Настроен, не проверен']].map(([logo,title,status])=>`<div class="integration"><div class="integration-logo">${logo}</div><div class="integration-text"><h3>${title}</h3><p>${status}</p></div>${pill('○','warn')}</div>`).join('')}</div>`)}</div>`+
        panel('Последние заказы',orders.length?orderTable(orders.slice(0,5)):empty('Первый заказ впереди','Здесь появятся заказы покупателей'),button('Все заказы →','nav','data-page="orders"'));
    }else if(page==='tenants'){
      tenants=await api('/platform/tenants');target.innerHTML=heading('Бизнесы','Раздельные приложения, бренды и данные заказчиков.',button('+ Добавить бизнес','new-tenant','',true))+panel('Клиенты платформы',table(['Бизнес','Почта для счетов','Приём заказов','Действия'],tenants.map(t=>[esc(t.name),esc(t.email),pill(t.accepting_orders?'Включён':'Остановлен',t.accepting_orders?'':'bad'),button('Ограничения','restrictions',`data-id="${esc(t.id)}"`)])));
    }else if(page==='invitations'){
      const invitations=await api('/platform/invitations');
      target.innerHTML=heading('Приглашения владельцев','Ссылка показывается один раз. Передайте её клиенту лично.',button('+ Приглашение','new-invitation','',true))+panel('Приглашения',table(['Почта','Действует до','Состояние',''],invitations.map(i=>[esc(i.email),date(i.expires_at),i.consumed_at?'Принято':i.revoked_at?'Отозвано':new Date(i.expires_at)<=new Date()?'Истекло':'Ожидает',!i.consumed_at&&!i.revoked_at?button('Отозвать','revoke-invitation',`data-id="${i.id}"`):''])));
    }else if(page==='orders'){
      target.innerHTML=`${reportDrill?`<div class="report-drill-head">${button("← К аналитике","report-back")}<strong>${esc(reportDrill.title)}</strong><span class="dim">${esc(filters.from)} — ${esc(filters.to)} · Москва</span></div>`:""}${orderFilters.preorders&&!reportDrill?'<div class="orders-views dim">К назначенному времени · время московское</div>':''}<form id="order-filters" class="filter-row order-filters">
        ${field('number','Номер заказа',orderFilters.number,'search','placeholder="Номер iiko" maxlength="30"')}
        ${field('phone','Телефон',orderFilters.phone,'tel','placeholder="Номер или часть" maxlength="40" autocomplete="off"')}
        ${select('branch','Точка',orderFilters.branch,[['','Все точки'],...overview.branches.map(b=>[b.id,b.data.name])])}
        ${reportDrill?'':select('dateBy','Фильтр по дате',orderFilters.dateBy||'created',[['created','Создания'],['delivery','Получения']])}
        ${field('from','С даты',orderFilters.from,'date')}${field('to','По дату',orderFilters.to,'date')}
        ${select('fulfillment','Получение',orderFilters.fulfillment,[['','Все'],['delivery','Доставка'],['pickup','Самовывоз']])}
        ${select('payment','Оплата',orderFilters.payment,[['','Все'],['paid','Оплачен'],['unpaid','Не оплачен'],['refunded','Возвращён']])}
        <button type="submit" class="btn primary">Применить</button>${button('Сбросить','orders-reset')}</form>
        <div class="order-statuses" aria-label="Статусы заказов"></div><div id="order-results" aria-live="polite"></div>`;
      checkDelays();await loadOrderResults();
    }else if(page==='deletionRequests'){
      const requests=await api(endpoint('account-deletion-requests'));
      target.innerHTML=heading('Запросы на удаление аккаунтов','Заявки покупателей UNAGI.',button('Обновить','refresh'))+
        notice('Проверьте владельца номера','Заявка не удаляет данные автоматически. Перед удалением подтвердите номер заявителя и проверьте, какие данные требуется сохранить по обязательным основаниям.')+
        panel('Заявки',requests.length?table(['Дата','Имя','Телефон','Комментарий','Статус'],requests.map(r=>[date(r.createdAt),esc(r.name||'Не указано'),esc(r.phone),esc(r.comment||'—'),pill('Ожидает проверки','warn')])):empty('Заявок пока нет','После отправки формы запрос появится здесь'));
    }else if(page==='brands'){
      target.innerHTML=heading('Бренды и точки','У каждого бренда своё меню iiko и оформление.',button('+ Бренд','create','data-kind="brand"',true)+button('+ Точка','create','data-kind="branch"'))+
        `<div class="cards">${overview.brands.map(b=>`<article class="brand-card"><div class="brand-cover"><span>${pill(b.data.active?'Включён':'Выключен',b.data.active?'':'warn')}</span><span class="brand-mark">${esc(b.data.name.slice(0,2))}.</span></div><div class="brand-info"><h2>${esc(b.data.name)}</h2><p class="sub">${['platform','owner'].includes(user.role)?(b.data.menuId?'Меню iiko: '+esc(b.data.menuId):'Внешнее меню не подключено'):'Меню и цены синхронизирует оператор платформы'}</p><div class="actions">${button('Настроить','edit',`data-kind="brand" data-id="${b.id}"`)}${button('Оформление','brand-theme',`data-id="${b.id}"`)}${button('Зоны доставки','delivery-zones',`data-id="${esc(b.id)}"`)}</div></div></article>`).join('')}</div><div class="section-space">${panel('Заведения',table(['Название','Бренд','Получение','Адрес',''],overview.branches.map(b=>[esc(b.data.name),esc(brandName(b.data.brandId)),Object.entries(b.data.modes).filter(([,v])=>v).map(([k])=>esc(label(k))).join(', '),esc(b.data.address||'Не указан'),button('Изменить','edit',`data-kind="branch" data-id="${b.id}"`)])))}</div>`;
    }else if(page==='legalEntity'){
      pageRows=await api(endpoint('legalEntity'));
      target.innerHTML=heading('Продавцы','Юридические лица и ИП вашего бизнеса.',button('+ Продавец','create','data-kind="legalEntity"',true))+notice('Реквизиты не подключают банк','Владелец может настроить терминал в разделе «Интеграции».')+panel('Продавцы',table(['Название','ИНН','Адрес',''],pageRows.map(r=>[esc(r.data.name),esc(r.data.inn),esc(r.data.address),button('Изменить','edit',`data-kind="legalEntity" data-id="${r.id}"`)])));
    }else if(page==='catalog'){
      target.innerHTML=heading('Публикация меню','Снимок → предпросмотр → публикация в приложении и на сайте.')+notice('Публикация витрины','Цены и фотографии из iiko. Перед отправкой заказа сервер проверяет стоимость и доступность.')+panel('Бренды',table(['Бренд','Действие'],overview.brands.map(b=>[esc(b.data.name),button('Предпросмотр и публикация','preview-catalog',`data-id="${b.id}"`)+button('Родительские категории','menu-parents',`data-id="${esc(b.id)}"`)+button('Видео первого экрана','cover-video',`data-id="${b.id}"`)+button('Блюда и видео','menu-videos',`data-id="${b.id}"`)+button('Проверить цену и наличие','check-menu-item',`data-id="${b.id}"`)])));
    }else if(page==='push'){
      const path=endpoint('push'),data=await api(path);
      const groups={all:'Все подписчики',personal:'Один покупатель',new:'Без завершённых заказов',regular:'От трёх завершённых заказов',inactive:'Без повторных заказов 30 дней'};
      target.innerHTML=heading('Уведомления','Только для подписчиков акций. Время указано по вашему часовому поясу.')+
        (data.enabled?'':notice('Firebase не настроен','Отправка недоступна до подключения FCM.',true))+
        panel('Новая рассылка',`<form id="pushForm">
        <label>Заголовок<input required name="title" maxlength="80"></label>
        <label>Сообщение<textarea required name="body" maxlength="250"></textarea></label>
        <label>Получатели<select name="audience">${Object.entries(groups).map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')}</select></label>
        <label hidden>Телефон<input type="tel" name="phone"></label>
        <label>Дата и время (пусто — сразу)<input type="datetime-local" name="due"></label>
        <button type="submit" ${data.enabled?'':'disabled'}>Создать рассылку</button></form>`)+
        panel('История',table(['Заголовок','Аудитория','Время','Принято FCM / всего','Ошибки',''],data.jobs.map(j=>[esc(j.title),groups[j.audience],new Date(j.due).toLocaleString('ru'),j.sent+' / '+j.total,j.failed,j.cancelled?'Отменена':j.expanded&&j.sent===j.total?'Завершена':'<button data-stop="'+esc(j.id)+'">Отменить</button>'])));
      const form=$('#pushForm');
      form.elements.audience.onchange=()=>{const el=form.elements.phone;el.required=form.elements.audience.value==='personal';el.parentNode.hidden=!el.required;};
      form.onsubmit=async e=>{
        e.preventDefault();const body=Object.fromEntries(new FormData(form));
        if(body.due)body.due=new Date(body.due).toISOString();else delete body.due;
        if(!confirm('Подтвердить рассылку: '+groups[body.audience]+'?'))return;
        form.querySelector('button').disabled=true;
        try{await api(path,{method:'POST',body});location.reload();}catch(err){alert(err.message);form.querySelector('button').disabled=false;}
      };
      target.querySelectorAll('[data-stop]').forEach(b=>b.onclick=async()=>{try{await api(path+'/'+b.dataset.stop+'/cancel',{method:'POST',body:{}});location.reload();}catch(err){alert(err.message);}});
    }else if(page==='loyalty'){
      pageRows=await api(endpoint('promo'));target.innerHTML=heading('Лояльность','Баланс, начисления и списания — в iikoCard.',button('+ Промокод','create','data-kind="promo"',true))+notice('iikoCard пока не подключён','Лимиты сохраняются, но не создают собственный бонусный баланс. Промокод начнёт работать только после подтверждённой интеграции с iikoCard.',true)+panel('Лимиты применения бонусов',table(['Бренд','Лимит на заказ',''],overview.brands.map(b=>[esc(b.data.name),b.data.bonusLimit+(b.data.bonusLimitType==='percent'?' %':' бонусов'),button('Изменить','edit',`data-kind="brand" data-id="${b.id}"`)])))+panel('Промокоды',pageRows.length?table(['Код','Название','Бренд',''],pageRows.map(r=>[esc(r.data.code),esc(r.data.name),esc(brandName(r.data.brandId)),button('Настроить','edit',`data-kind="promo" data-id="${r.id}"`)])):empty('Промокоды ещё не добавлены','Настройте соответствие акции iikoCard'));
    }else if(page==='guests'||page==='segments'){
      await guestPage(target,undefined,guestViews[page]);
    }else if(page==='guestSync'){
      await guestSettings(target);
    }else if(page==='appSettings'){await renderAppIcons({target,path:endpoint('app-icons'),api,heading,panel,toast});}
    else if(page==='appearance'){await appearance(target);}
    else if(page==='reports'){
      const r=await api(endpoint('reports?'+reportQuery()));target.innerHTML=heading('Аналитика','Показатели заказов приложения. Время — Москва.',button('↓ Экспорт CSV','export','',true))+`<form id="filters" class="filter-row"><label>С<input type="date" name="from" value="${filters.from}" required></label><label>По<input type="date" name="to" value="${filters.to}" required></label><label>Данные<select name="mode"><option value="live" ${mode==='live'?'selected':''}>Реальные</option></select></label><button class="btn primary" type="submit">Применить</button></form>`+stats(r.summary)+panel('Динамика суммы заказов','<div class="panel-body">'+chart(r.byDay)+'</div>')+`<div class="equal-columns">${[['По брендам',r.byBrand,true,'brand'],['По точкам',r.byBranch,true,'branch'],['Статусы заказов',r.byStatus,false,'status'],['Способы оплаты',r.byPayment,false,'method'],['Способы получения',r.byFulfillment,false,'fulfillment'],['Заказы по часам',r.byHour,false,'hour'],['Популярные блюда · выполненные',r.products,true,'product']].map(([title,data,m,kind])=>panel(title,bars(data,m,kind))).join('')}</div><p class="report-note">${esc(r.coverage)}. «Сумма заказов» включает отменённые; оплаченная сумма и возвраты считаются отдельно.</p>`+notice('Дополнительные отчёты требуют данных',r.unavailable.join('. '));
    }else if(page==='team'){
      pageRows=await api(endpoint('users'));target.innerHTML=heading('Команда','Доступ сотрудников ограничен вашим бизнесом.',button('+ Сотрудник','new-user','',true))+panel('Пользователи',table(['Имя','Почта','Роль','Состояние',''],pageRows.map(u=>[esc(u.name),esc(u.email),esc(label(u.role)),pill(u.active?'Активен':'Отключён',u.active?'':'warn'),u.id!==user.id&&(u.role!=='owner'||user.role==='platform')?button(u.active?'Отключить':'Включить','user-active',`data-id="${u.id}" data-active="${!u.active}"`):'Вы'])));
    }else if(page==='billing'){
      const [plans,invoices]=await Promise.all([api(endpoint('tariff')),api(endpoint('invoices'))]);pageRows=invoices;
      target.innerHTML=heading('Тариф и счета','История условий обслуживания и оплаты платформы.',user.role==='platform'?button('+ Тариф','create','data-kind="tariff"')+button('+ Счёт','new-invoice','',true):'')+notice('Просрочка не отключает приложение','Напоминания отправляются владельцу. Ограничения может включить только оператор платформы вручную.')+panel('Тарифы',plans.length?table(['С даты','Модель','Стоимость','Внедрение'],plans.map(p=>[esc(p.data.effectiveFrom),p.data.type==='subscription'?'Подписка':'Процент с заказов',p.data.type==='subscription'?rub(p.data.monthly):p.data.commissionBps/100+' %',rub(p.data.implementation)])):empty('Тариф пока не назначен','Его назначит оператор платформы'))+panel('Счета',invoices.length?table(['Период','Сумма','Срок','Статус',''],invoices.map(i=>[esc(i.period),rub(i.amount),date(i.due_at),pill(label(i.status),i.status==='unpaid'?'warn':''),user.role==='platform'&&i.status==='unpaid'?button('Отметить оплату','invoice-paid',`data-id="${i.id}"`):''])):empty('Счетов пока нет','После назначения тарифа оператор может сформировать счёт'));
    }else if(page==='integrations'){
      target.innerHTML=heading('Интеграции','Доступы хранятся на сервере в зашифрованном виде.')+notice('Подключение и проверка — отдельные этапы','Наличие ключа ещё не означает готовность реальных заказов, чеков, возвратов или списания бонусов.')+`<div class="cards">${overview.brands.map(b=>`<article class="brand-card"><div class="brand-info"><h2>${esc(b.data.name)}</h2><p class="sub">iiko: ${overview.integrations.some(i=>i.id==='iiko_'+b.id)?'ключ сохранён':'нет ключа'}<br>Т-Банк: ${overview.integrations.some(i=>i.id==='tbank_'+b.id)?'доступ сохранён':'нет доступа'}</p><div class="actions">${button('Ключ iiko','credentials',`data-provider="iiko" data-id="${b.id}"`)}${button('Настроить Т-Банк','credentials',`data-provider="tbank" data-id="${esc(b.id)}"`)}${button('Проверить iiko','check-iiko',`data-id="${b.id}"`)}${button('Снимок меню','menu-preview',`data-id="${b.id}"`)}</div></div></article>`).join('')}</div>`;
      await messengerPanel(target);
    }else if(page==='audit'){
      pageRows=await api(user.role==='platform'?'/platform/audit':endpoint('audit'));target.innerHTML=heading('Журнал действий','Кто и когда менял настройки или обрабатывал заказы.')+panel('Последние 200 событий',pageRows.length?table(['Время','Действие','Объект','Сотрудник'],pageRows.map(e=>[date(e.created_at),`<span class="log-line">${esc(e.action)}</span>`,esc(e.target),esc(e.actor.slice(0,8))])):empty('Событий пока нет','Операции будут записываться автоматически'));
    }else if(page==='mail'){
      pageRows=await api('/platform/mail');target.innerHTML=heading('Почтовые уведомления','Письма об оплате и результаты отправки.',button('Сформировать напоминания','queue-mail','',true))+notice('Отправка отключена до настройки SMTP','Сейчас можно проверять очередь. Включение отправки требует адреса отправителя и доступа к почтовому сервису.')+panel('Очередь',pageRows.length?table(['Дата','Получатель','Тема','Статус'],pageRows.map(m=>[date(m.created_at),esc(m.recipient),esc(m.subject),pill(label(m.status),m.status==='unknown'?'bad':'warn')])):empty('Очередь пуста','Напоминания создаются по неоплаченным счетам после срока оплаты'));
    }else if(page==='security'){
      renderSecurity(target);
    }
  }catch(e){$('#content').innerHTML=heading('Не удалось загрузить раздел',e.message,button('Повторить','refresh'));}}
  const brandName=id=>overview?.brands.find(b=>b.id===id)?.data.name||id;
  const branchName=id=>overview?.branches.find(b=>b.id===id)?.data.name||id;
  const modeFilter=()=>`<div class="filter-row"><label>Режим<select id="orders-mode"><option value="sandbox" ${mode==='sandbox'?'selected':''}>Тестовые заказы</option><option value="live" ${mode==='live'?'selected':''}>Реальные заказы</option></select></label></div>`;
  const orderStatusOptions=['new','unconfirmed','accepted','preparing','ready','delivering','delivered','closed','completed','preorders','cancelled','transferred','sending','review','rejected'];
  document.addEventListener('input',e=>{
    if(!user)return;
    const form=e.target.form;
    if(form?.id==='order-filters'){
      captureOrderFilters();
      orderPage=1;
      remember();
    }else if(form?.id==='filters'&&form.checkValidity()){
      const {from,to}=formData(form);
      if(from<=to){filters={from,to};remember();}
    }else if(form?.id==='guest-search'&&['number','registered','sort'].includes(e.target.name)){
      guestViews[page]={...guestViews[page],page:1,[e.target.name]:e.target.value};
      remember();
    }
  });
  function captureOrderFilters(){const f=$('#order-filters');if(f)orderFilters={...orderFilters,...formData(f)};}
  async function loadOrderResults(){
    remember();const request=++orderRequest,target=$('#order-results');if(!target)return;
    $('.order-statuses').innerHTML=button(orderFilters.preorders?'В работе':'Все статусы','orders-status',`data-status="" aria-pressed="${!orderStatuses.length}"`)+orderStatusOptions.map(s=>{
      if(s==='preorders')return reportDrill?'':button('Предзаказы','orders-view',`data-view="${orderFilters.preorders?'all':'preorders'}" aria-pressed="${!!orderFilters.preorders}"`,!!orderFilters.preorders);
      return button(label(s),'orders-status',`data-status="${s}" aria-pressed="${orderStatuses.includes(s)}"`);
    }).join('');
    const params=new URLSearchParams({mode,page:orderPage,...Object.fromEntries(Object.entries(orderFilters).filter(([,v])=>v)),statuses:orderStatuses.join(',')});
    target.setAttribute('aria-busy','true');
    try{const result=params.has('phone')
      ?await api(endpoint('orders/search'),{method:'POST',body:Object.fromEntries(params)})
      :await api(endpoint('orders?'+params));if(request!==orderRequest||!target.isConnected)return;
      orderPage=result.page;pageRows=result.orders;remember();
      const start=Math.max(1,Math.min(orderPage-2,result.pages-4));
      const numbers=Array.from({length:Math.min(5,result.pages)},(_,i)=>start+i);
      if(!numbers.includes(result.pages))numbers.push(result.pages);
      let previous=0;
      const pages=numbers.map(n=>{const gap=previous&&n>previous+1?'<span class="dim">…</span>':'';previous=n;return gap+button(n,'orders-page',`data-page="${n}" ${n===orderPage?'aria-current="page"':''}`);}).join('');
      target.innerHTML=(reportDrill?`<div class="report-drill-summary"><span>Заказов: <strong>${result.total}</strong></span><span>Сумма заказов: <strong>${rub(result.totalMinor)}</strong></span>${reportDrill.kind==='completed'?`<span>Средний заказ: <strong>${rub(result.averageMinor)}</strong></span>`:''}${reportDrill.kind==='refunds'?`<span>Возвраты: <strong>${rub(result.refundMinor)}</strong></span>`:''}${reportDrill.kind==='product'?`<span>Выбранное блюдо: <strong>${rub(result.productTotalMinor)}</strong></span>`:''}</div>`:'')+panel((orderFilters.preorders?'Предзаказы · ':'Заказы · ')+result.total,result.orders.length?orderTable(result.orders,true):empty('Заказы не найдены','Измените фильтры'))+
        `<nav class="orders-pagination" aria-label="Страницы заказов">${button('←','orders-page',`data-page="${orderPage-1}" aria-label="Предыдущая страница" ${orderPage===1?'disabled':''}`)}${pages}${button('→','orders-page',`data-page="${orderPage+1}" aria-label="Следующая страница" ${orderPage===result.pages?'disabled':''}`)}<span class="dim">По 20 заказов</span></nav>`;
    }catch(error){if(request===orderRequest&&target.isConnected)target.innerHTML=notice('Не удалось загрузить заказы',error.message,true);}finally{if(request===orderRequest)target.removeAttribute('aria-busy');}
  }
  function orderAmount(o){
    if(o.status!=='cancelled'||o.total!==0||o.data.source!=='iiko-import')return rub(o.total);
    const {originalTotalMinor:amount,originalTotalSource:source}=o.data;
    if(!amount)return '<span class="dim" title="iiko не передала исходную сумму">Нет данных</span>';
    const note=source==='gross'?'До скидок':source==='items'?'По позициям':'';
    return rub(amount)+(note?'<div class="dim">'+note+'</div>':'');
  }
  function orderTable(orders,detailed=false){
    const headers=['Заказ','Бренд / точка',...(detailed?['Клиент','Телефон','Адрес / получение','Получение · МСК']:[]),'Создан','Сумма','Статус','Оплата'];
    return `<div class="table-wrap"><table class="orders-table"><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${orders.map(o=>`<tr data-action="order" data-id="${esc(o.id)}" tabindex="0" aria-label="Открыть заказ ${esc(o.data.number??'без номера')}"><td><strong>${o.data.number!=null?'№ '+esc(o.data.number):'Ожидает номера'}</strong></td><td>${esc(o.data.brandName)}<br><span class="dim">${esc(o.data.branchName)}</span></td>${detailed?`<td>${esc(o.customer?.name||'Не указано')}</td><td class="order-phone">${esc(o.customer?.phone||'Не указан')}</td><td class="order-address">${o.data.fulfillment==='pickup'?'Самовывоз':esc(o.customer?.address||'Адрес не указан')}</td><td>${o.data.promisedAt?`<strong>${orderDate(o.data.promisedAt)}</strong>`:'—'}</td>`:''}<td>${orderDate(o.created_at)}</td><td>${orderAmount(o)}</td><td>${pill(label(o.status),o.status==='cancelled'?'bad':'')}</td><td>${pill(label(o.payment_status),o.payment_status==='unpaid'?'warn':'')}</td></tr>`).join('')}</tbody></table></div>`;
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
  function dialog(title,body,submitText=null,submit=null){modalSubmit=submit;$('#modal').innerHTML=`<div class="modal-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="dialog-head"><h2>${esc(title)}</h2><button class="btn ghost" data-action="close" aria-label="Закрыть">✕</button></div><form id="dialog-form"><div class="dialog-body"><div id="dialog-error" class="error hidden"></div>${body}</div><div class="dialog-footer">${button('Закрыть','close')}${submitText?`<button class="btn primary" type="submit">${submitText}</button>`:''}</div></form></section></div>`;$('.dialog input, .dialog select, .dialog button')?.focus();}
  function close(){modalSubmit=null;$('#modal').innerHTML='';}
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
    dialog('Способы оплаты · '+branch.data.name,notice('Настройки точки','Название и тип общие для бренда. Сопоставление с iiko и доступность задаются отдельно для каждой точки.')+
      (methods.length?table(['Название','Тип','Статус',''],settings):notice('Нет способов оплаты','Добавьте первый способ.'))+
      '<div class="actions">'+button('+ Способ оплаты','branch-payment-create',`data-branch="${esc(branchId)}"`,true)+
      (allowed('integrations')?button('Настроить Т-Банк','credentials',`data-provider="tbank" data-id="${esc(branch.data.brandId)}"`):'')+
      button('Назад к точке','branch-payment-back',`data-branch="${esc(branchId)}"`)+'</div>');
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
    dialog((r?'Изменить: ':'Добавить: ')+({legalEntity:'продавец',brand:'бренд',branch:'точка',paymentMethod:'способ оплаты',promo:'промокод',tariff:'тариф'}[kind]),`<div class="form-grid">${fields}</div>`, 'Сохранить',async form=>{
      const x=formData(form);let data={...d,...x};
      if(kind==='brand'){data.active=!!x.active;data.bonusLimit=Number(x.bonusLimit);}
      if(kind==='branch'){data.pickupMinutes=Number(x.pickupMinutes);data.contactPhone=x.contactPhone.trim().replace(/[ ()-]/g,'').replace(/^[78](?=\d{10}$)/,'+7');data.modes=Object.fromEntries(['delivery','pickup','scheduled','dinein'].map(k=>[k,!!x[k]]));for(const k of ['delivery','pickup','scheduled','dinein'])delete data[k];for(const k of ['minimum','deliveryFee','freeDelivery'])data[k]=Math.round(Number(x[k])*100);data.active=!!x.active;data.acceptingOrders=!!x.acceptingOrders;}
      if(kind==='paymentMethod')data.enabled=!!x.enabled;
      if(kind==='promo'||kind==='legalEntity')data.active=!!x.active;
      if(kind==='tariff'){data.monthly=Math.round(Number(x.monthly)*100);data.implementation=Math.round(Number(x.implementation)*100);data.commissionBps=Math.round(Number(x.commission)*100);delete data.commission;data.includeDelivery=!!x.includeDelivery;}
      await api(endpoint(kind+(r?'/'+r.id:'')),{method:r?'PUT':'POST',body:r?{revision:r.revision,data}:data});close();toast('Настройки сохранены');if(branchContext)await branchPayments(branchContext);else {branchFormDraft=null;await loadPage();}
    });
    if(kind==='branch'&&branchFormDraft?.id===recordId){
      for(const saved of branchFormDraft.fields){const input=document.querySelector(`#dialog-form [name="${saved.name}"]`);if(input){if(input.type==='checkbox')input.checked=saved.checked;else input.value=saved.value;}}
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
  function paletteButtons(){
    return `<div class="panel-body"><h3>Цветовые профили</h3><div class="palette-grid">${palettes.map((p,i)=>`<button type="button" class="palette-btn" data-action="palette" data-id="${i}"><span></span>${p.name}</button>`).join('')}</div><p class="sub">Выберите профиль или измените любой цвет вручную. Нажмите «Опубликовать», чтобы обновить приложение.</p></div>`;
  }
  async function appearance(target){
    selectedBrand=overview.brands.some(b=>b.id===selectedBrand)?selectedBrand:overview.brands[0]?.id;
    if(!selectedBrand){target.innerHTML=heading('Оформление','Сначала создайте бренд');return;}
    themeRecord=await api(endpoint('themes/'+selectedBrand));const d=themeRecord.data.draft;
    const colors=[['background','Фон приложения'],['card','Фон карточек'],['text','Основной текст'],['muted','Вторичный текст'],['primary','Основные кнопки'],['onPrimary','Текст на кнопках'],['secondary','Акцентный фон'],['price','Цена']];
    target.innerHTML=heading('Оформление приложения','Черновик можно проверить перед публикацией.',button('Опубликовать','publish-theme','',true))+`<div class="filter-row">${select('brand','Бренд',selectedBrand,brandOptions()).replace('<select','<select id="theme-brand"')}</div><div class="theme-layout"><section class="panel"><div class="panel-head"><h2>Настройки бренда</h2>${pill(themeRecord.data.version?'Версия '+themeRecord.data.version:'Не опубликовано','warn')}</div><form id="theme-form">${paletteButtons()}<div class="panel-body form-grid">${colors.map(([k,t])=>`<label class="field"><span>${esc(t)}</span><div class="color-pair"><input type="color" name="${k}" value="${esc(d[k])}"><input type="text" data-hex="${k}" aria-label="${esc(t)} HEX" value="${esc(d[k])}" maxlength="7" pattern="#[a-fA-F0-9]{6}" required></div></label>`).join('')}${field('radius','Скругление карточек, px',d.radius,'number','min="0" max="32" required')}${select('layout','Расположение',d.layout,[['grid','Сетка'],['list','Список']])}${field('headline','Заголовок',d.headline,'text','maxlength="100"')}${field('logo','Логотип: HTTPS URL',d.logo,'url')}${field('cover','Обложка: HTTPS URL',d.cover,'url')}</div><div class="panel-body"><div class="actions"><button class="btn primary" type="submit">Сохранить черновик</button>${themeRecord.data.history.length>1?button('Вернуть предыдущую версию','restore-theme'):''}</div><p class="sub">Предпросмотр показывает цвета и основные элементы. Изменение иконки установленного приложения требует новой сборки.</p></div></form></section><div><div class="phone" id="phone-preview"><div class="phone-status">9:41　　● ▰</div><div class="phone-logo">${esc(brandName(selectedBrand))}</div><div class="phone-hero" id="preview-headline">${esc(d.headline)}</div><h3>Что попробуем?</h3><div class="section-space phone-grid"><div class="phone-product"><div class="phone-art">🍣</div>Филадельфия<div class="phone-price">590 ₽</div><div class="phone-button">В корзину</div></div><div class="phone-product"><div class="phone-art">🍱</div>Вечер вдвоём<div class="phone-price">1 490 ₽</div><div class="phone-button">В корзину</div></div></div></div><p class="report-note">Условный предпросмотр, не реальные цены бренда.</p></div></div>`;paintTheme(d);
  }
  function paintTheme(d){
    document.querySelectorAll('.palette-btn').forEach(button=>{
      const colors=palettes[button.dataset.id].colors;
      button.querySelector('span').style.background=colors.primary;
      button.setAttribute('aria-pressed',String(Object.entries(colors).every(([k,v])=>d[k]?.toLowerCase()===v)));
    });
    const p=$('#phone-preview');if(!p)return;for(const [key,value] of Object.entries(d))if(/^#[0-9a-f]{6}$/i.test(String(value)))p.style.setProperty('--preview-'+(key==='background'?'bg':key.toLowerCase()),value);p.style.setProperty('--preview-radius',Math.min(32,Math.max(0,Number(d.radius)))+'px');const [r,g,b]=d.secondary.slice(1).match(/../g).map(x=>parseInt(x,16));
    $('#preview-headline').style.color=r*.299+g*.587+b*.114>150?'#191919':'#ffffff';
    $('#preview-headline').textContent=d.headline||'';}
  async function orderDialog(orderId){const o=await api(endpoint('orders/'+orderId));const transition={new:['accepted','cancelled'],accepted:['preparing','cancelled'],preparing:['ready','cancelled'],ready:['delivering','completed','cancelled'],delivering:['completed','cancelled'],completed:[],cancelled:[]};const actions=o.mode==='sandbox'?[...(transition[o.status]||[]),...(o.payment_status==='unpaid'&&o.status!=='cancelled'?['mark_paid']:[]),...(o.payment_status==='paid'&&['platform','owner','manager'].includes(user.role)?['refund']:[])]:[];
    dialog('Заказ '+(o.data.number!=null?'№ '+o.data.number:'без номера'),`<div class="detail-grid"><div><span>Бренд</span>${esc(o.data.brandName)}</div><div><span>Точка</span>${esc(o.data.branchName)}</div><div><span>Клиент</span>${esc(o.customer?.name||'Не указано')}</div><div><span>Телефон</span>${esc(o.customer?.phone||'Не указан')}</div><div><span>Получение</span>${o.data.fulfillment==='pickup'?'Самовывоз':esc(o.customer?.address||'Адрес не указан')}</div><div><span>Создан · МСК</span>${orderDate(o.created_at)}</div><div><span>${o.data.fulfillment==='pickup'?'Самовывоз':'Доставка'} · МСК</span>${o.data.promisedAt?orderDate(o.data.promisedAt):'—'}</div><div><span>Статус</span>${esc(label(o.status))}</div></div>${o.mode==='live'?notice('Заказ iiko',esc(o.data.methodName||'Способ оплаты не указан')):notice('Тестовый заказ','Все операции ниже локальные: в iiko и банк ничего не отправляется.')}${table(['Блюдо','Кол-во','Сумма'],o.data.lines.map(l=>[esc(l.name),l.quantity,rub(l.sum)]))}<div class="section-space"><strong>Итого: ${orderAmount(o)}</strong></div><div class="timeline">${o.events.map(e=>`<div class="timeline-item">${esc(e.type)}<small>${date(e.created_at)}</small>${e.details.reason?'<small>'+esc(e.details.reason)+'</small>':''}</div>`).join('')}</div>${actions.length?'<div class="form-grid">'+select('action','Действие',actions[0],actions.map(k=>[k,k==='mark_paid'?'Отметить тестовую оплату':k==='refund'?'Тестовый возврат':label(k)]))+field('reason','Причина / комментарий','','text','required minlength="3" maxlength="300"')+'</div>':''}`,actions.length?'Выполнить тестовое действие':null,async form=>{await api(endpoint('orders/'+o.id+'/action'),{method:'POST',body:{...formData(form),revision:o.revision}});close();toast('Тестовый заказ обновлён');await loadPage();});}
  async function loginPage(){user=null;$('#app').innerHTML=`<div class="login"><section class="login-story"><div class="wordmark"><img src="/assets/unagi-logo.png" alt="UNAGI"></div><div><div class="eyebrow">Одно пространство для вашего бизнеса</div><h1>Больше внимания<br>вашим гостям.</h1><p>Заказы, бренды и работа заведений — в одном кабинете. Всё под контролем, от первого блюда до последнего заказа.</p></div><footer>UNAGI · кабинет бизнеса</footer></section><section class="login-form"><form id="login" class="login-box"><span class="login-badge">Кабинет бизнеса</span><h2>С возвращением</h2><p class="sub">Войдите с учётной записью сотрудника.</p><div id="login-error" class="error hidden"></div>${field('email','Электронная почта','','email','required autocomplete="username"')}${field('password','Пароль','','password','required autocomplete="current-password"')}<button class="btn primary" type="submit">Войти в кабинет →</button><p class="account-note">Используйте доступ, выданный администратором вашего бизнеса.</p></form></section></div>`;}
  let invitationToken=new URLSearchParams(location.hash.slice(1)).get('invite');
  if(invitationToken)history.replaceState(null,'',location.pathname);
  function invitationPage(){
    $('#app').innerHTML=`<main class="login-form"><form id="accept-invitation" class="login-box"><h1>Создать бизнес</h1><p>Регистрация владельца по приглашению. Приём заказов включит оператор после проверки.</p><div class="error hidden"></div>${field('name','Ваше имя','','text','required maxlength="100"')}${field('businessName','Название бизнеса','','text','required maxlength="120"')}${field('password','Пароль — от 14 символов','','password','required minlength="14" maxlength="200" autocomplete="new-password"')}<button type="submit" class="btn primary">Создать кабинет</button></form></main>`;
  }
  async function initialize(){if(invitationToken){invitationPage();return;}try{user=await api('/auth/me');const expected='/business';if(location.pathname!==expected){location.replace(expected);return;}document.title=portalTitle()+' · UNAGI';if(user.role==='platform'){tenants=await api('/platform/tenants');tenant=tenants[0]?.id||'unagi';}else tenant=user.tenantId;restore(true);await loadPage();}catch{loginPage();}}
  document.addEventListener('submit',async e=>{const form=e.target;e.preventDefault();const submit=form.querySelector('button[type=submit]');if(submit?.disabled)return;if(submit)submit.disabled=true;
    try{
      if(form.id==='accept-invitation'){const result=await api('/auth/invitations/accept',{method:'POST',body:{...formData(form),token:invitationToken}});invitationToken=null;user=null;loginPage();$('#login [name=email]').value=result.email;toast('Кабинет создан. Войдите с вашим паролем.');}
      else if(form.id==='login'){const b=formData(form);if(!b.code)delete b.code;await api('/auth/login',{method:'POST',body:{...b,portal}});await initialize();}
      else if(form.id==='dialog-form'&&modalSubmit)await modalSubmit(form);
      else if(form.id==='order-filters'){captureOrderFilters();orderPage=1;await loadOrderResults();}
      else if(form.id==='filters'){const b=formData(form);mode=b.mode;filters={from:b.from,to:b.to};await loadPage();}
      else if(form.id==='theme-form'){await saveTheme(form);toast('Черновик сохранён');}
    }catch(error){const block=form.querySelector('.error');if(block){block.textContent=error.message;block.classList.remove('hidden');}else toast(error.message);}finally{if(submit?.isConnected)submit.disabled=false;}
  });
  document.addEventListener('change',async e=>{try{if(e.target.id==='tenant-select'){tenant=e.target.value;restore();await loadPage();}if(e.target.id==='orders-mode'){mode=e.target.value;await loadPage();}if(e.target.id==='theme-brand'){selectedBrand=e.target.value;await loadPage();}}catch(error){toast(error.message);}});
  document.addEventListener('input',e=>{const f=e.target.closest('#theme-form');if(!f)return;
    const input=e.target;
    if(input.dataset.hex&&input.validity.valid)f.elements[input.dataset.hex].value=input.value;
    if(input.type==='color')input.nextElementSibling.value=input.value;
    paintTheme(themeFields(f));});
  document.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.matches('tr[data-action=order],.chart-hit')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));}if(e.key==='Escape')close();if(e.key==='Tab'&&$('.dialog')){const inputs=[...$('.dialog').querySelectorAll('button,input,select,textarea')].filter(x=>!x.disabled);if(e.shiftKey&&document.activeElement===inputs[0]){e.preventDefault();inputs.at(-1).focus();}else if(!e.shiftKey&&document.activeElement===inputs.at(-1)){e.preventDefault();inputs[0].focus();}}});
  document.addEventListener('click',async e=>{const b=e.target.closest('[data-action]');if(!b||b.disabled)return;e.preventDefault();const a=b.dataset.action;try{
    if(a==='nav'){if(b.dataset.page==='orders'&&reportDrill){orderFilters={};orderStatuses=[];orderPage=1;reportDrill=null;}page=b.dataset.page;await loadPage();}
    else if(a==='report-back'){page='reports';await loadPage();}
    else if(a==='report-drill'){
      const kind=b.dataset.kind,value=b.dataset.value;reportDrill={kind,title:b.dataset.title};orderFilters={from:filters.from,to:filters.to};orderStatuses=[];orderPage=1;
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
    else if(a==='close')close();
    else if(a==='logout'){await api('/auth/logout',{method:'POST'});forgetViews();close();loginPage();}
    else if(a==='create'||a==='edit'){branchFormDraft=null;await recordForm(b.dataset.kind,a==='edit'?b.dataset.id:undefined);}
    else if(a==='orders-page'){orderPage=Number(b.dataset.page);await loadOrderResults();}
    else if(a==='orders-status'){captureOrderFilters();const status=b.dataset.status;orderStatuses=status?(orderStatuses.includes(status)?orderStatuses.filter(s=>s!==status):[...orderStatuses,status]):[];orderPage=1;await loadOrderResults();}
    else if(a==='orders-reset'||a==='orders-view'){
      const preorders=a==='orders-reset'?!!orderFilters.preorders:b.dataset.view==='preorders';
      if(page==='orders'&&a==='orders-view'&&preorders===!!orderFilters.preorders)return;
      const row=a==='orders-view'?$('.order-statuses'):null;
      const scrollLeft=row?.scrollLeft;
      page='orders';
      reportDrill=null;orderFilters=preorders?{preorders:'yes',dateBy:'delivery'}:{};
      orderStatuses=[];orderPage=1;await loadPage();
      if(scrollLeft&&$('.order-statuses'))$('.order-statuses').scrollLeft=scrollLeft;
    }
    else if(a==='order')await orderDialog(b.dataset.id);
    else if(a==='brand-theme'){selectedBrand=b.dataset.id;page='appearance';await loadPage();}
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
      dialog('Т-Банк · '+brand.data.name,info+'<p class="sub">Скопируйте оба значения из настроек терминала интернет-эквайринга Т-Банка. Пароль от личного кабинета здесь не нужен.</p><div class="form-grid">'+fields+'</div>'+
        (saved?'<label><input type="checkbox" required> Заменить сохранённые данные терминала у всех точек бренда</label>':''),
        saved?'Заменить данные':'Сохранить данные',async f=>{
          const values=formData(f);
          await api(endpoint('integrations'),{method:'POST',body:{provider:'tbank',brandId,revision:saved?.revision??0,terminalKey:values.terminalKey.trim(),password:values.password.trim()}});
          f.reset();close();toast('Данные Т-Банка сохранены. Подключение ещё не проверено.');await loadPage();
        });
    }
    else if(a==='credentials'){const provider=b.dataset.provider,brandId=b.dataset.id;dialog('Доступ · iiko',notice('Ключ не попадёт в приложение','После сохранения секретные значения обратно не показываются.')+`<div class="form-grid">${field('apiLogin','API-ключ ресторана iiko','','password','required autocomplete="off"')+field('appId','appId приложения iiko (для v2)','','text','autocomplete="off"')+field('clientSecret','clientSecret приложения iiko (для v2)','','password','autocomplete="off"')}</div>`,'Сохранить доступ',async f=>{await api(endpoint('integrations'),{method:'POST',body:{provider,brandId,...formData(f)}});close();toast('Доступ сохранён. Проверка интеграции ещё требуется.');await loadPage();});}
    else if(a==='check-iiko'||a==='menu-preview'){b.disabled=true;const result=await api(endpoint('integrations/'+b.dataset.id+'/'+a),{method:'POST'});dialog('Результат проверки',a==='check-iiko'?table(['Организация','ID'],result.organizations.map(o=>[esc(o.name),esc(o.id)])):`<p class="sub">${esc(result.message)}</p>`+table(['Категория','Позиций'],result.categories.map(c=>[esc(c.name),c.items])));}
    else if(a==='branch-payments'){
      branchFormDraft={id:b.dataset.branch,fields:[...document.querySelectorAll('#dialog-form [name]')].map(e=>({name:e.name,value:e.value,checked:e.checked}))};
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
      dialog(result.branch.name+' · '+result.method.name,notice('Настройки точки','Выберите тип из iiko. Перед запуском оплаты потребуется отдельно проверить банк и фискализацию.')+
        (!chosen&&saved.iikoPaymentTypeId?notice('Тип недоступен','Ранее выбранный тип удалён или недоступен в iiko. Выберите действующий тип.',true):'')+form,'Сохранить',async form=>{
          const x=formData(form);
          await api(route,{method:'PUT',body:{revision,iikoPaymentTypeId:x.iikoPaymentTypeId,enabled:!!x.enabled,delivery:!!x.delivery,pickup:!!x.pickup,app:!!x.app,site:!!x.site,isDefault:!!x.isDefault}});
          close();toast('Сопоставление сохранено для точки');await branchPayments(branch);
        });
    }
    else if(a==='check-menu-item'){
      const brandId=b.dataset.id,menu=await api('/public/'+encodeURIComponent(tenant)+'/published-menu/'+encodeURIComponent(brandId));
      const points=overview.branches.filter(x=>x.data.brandId===brandId&&x.data.active);
      const dishes=menu.products.filter(p=>!p.modifierGroups?.length&&p.canAddToCart);
      if(!points.length||!dishes.length)throw new Error('Для проверки нужна включённая точка и опубликованное меню.');
      dialog('Проверка меню iiko',notice('Проверка без отправки заказа','Сверяются цена и стоп-лист. Сейчас доступны блюда без добавок. Заказ не создаётся.')+
        select('branchId','Точка',points[0].id,points.map(p=>[p.id,p.data.name]))+
        select('productId','Блюдо',dishes[0].id,dishes.map(p=>[p.id,p.name]))+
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
    else if(a==='remove-video'){await api(endpoint('menu-videos/'+b.dataset.brand+'/'+b.dataset.id),{method:'DELETE'});close();toast('Видео убрано. Карточка снова обычная.');}
    else if(a==='preview-catalog'){
      const brandId=b.dataset.id,r=await api(endpoint('menu-preview/'+brandId));
      dialog('Предпросмотр меню',notice('Меню готово к публикации',`${r.products.length} вариантов блюд. ${r.categories.length-1} групп. Публикация заменит текущую витрину этого бренда.`)+(r.warnings.length?notice('Замечания',r.warnings.join('; '),true):'')+table(['Блюдо','Цена','Добавки'],r.products.map(p=>[esc(p.name),rub(p.priceMinor),p.modifierGroups.length?'Есть · выбор в карточке блюда':'Нет'])),'Опубликовать',async()=>{await api(endpoint('menu-publish/'+brandId),{method:'POST',body:{snapshotId:r.snapshotId,revision:r.publishedRevision}});close();toast('Меню опубликовано. Перезапустите приложение, чтобы загрузить его.');});
    }
    else if(a==='new-invitation')dialog('Пригласить владельца',field('email','Почта владельца','','email','required')+field('days','Срок действия, дней',7,'number','required min="1" max="30"'),'Создать ссылку',async f=>{const b=formData(f);const r=await api('/platform/invitations',{method:'POST',body:{email:b.email,days:Number(b.days)}});await loadPage();dialog('Приглашение создано',notice('Сохраните ссылку','Она даёт право создать кабинет владельца и больше не будет показана.')+field('url','Ссылка для клиента',r.url,'text','readonly'));});
    else if(a==='revoke-invitation'){await api('/platform/invitations/'+b.dataset.id+'/revoke',{method:'POST'});await loadPage();}
    else if(a==='new-user')dialog('Новый сотрудник',`<div class="form-grid">${field('name','Имя','','text','required')}${field('email','Почта','','email','required')}${select('role','Роль','operator',(user.role==='platform'?['owner','manager','operator','analyst']:['manager','operator','analyst']).map(k=>[k,label(k)]))}${field('password','Начальный пароль — от 14 символов','','password','required minlength="14" autocomplete="new-password"')}</div>`,'Создать',async f=>{await api(endpoint('users'),{method:'POST',body:formData(f)});close();await loadPage();});
    else if(a==='user-active'){await api(endpoint('users/'+b.dataset.id),{method:'PATCH',body:{active:b.dataset.active==='true'}});await loadPage();}
    else if(a==='new-invoice')dialog('Сформировать счёт',field('period','Месяц',new Date().toISOString().slice(0,7),'month','required'),'Сформировать',async f=>{await api(endpoint('invoices'),{method:'POST',body:formData(f)});close();await loadPage();});
    else if(a==='invoice-paid')dialog('Подтверждение оплаты счёта',field('reference','Номер документа / комментарий','','text','required minlength="3"'),'Отметить оплату',async f=>{await api(endpoint('invoices/'+b.dataset.id+'/paid'),{method:'POST',body:formData(f)});close();await loadPage();});
    else if(a==='queue-mail'){const result=await api('/platform/mail/reminders',{method:'POST'});toast('Писем добавлено: '+result.queued);await loadPage();}
    else if(a==='export'){const response=await fetch('/api'+endpoint('reports?'+reportQuery()+'&format=csv'),{credentials:'same-origin'});if(!response.ok)throw new Error('Экспорт не выполнен');const url=URL.createObjectURL(await response.blob());const link=document.createElement('a');link.href=url;link.download='unagi-orders.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }catch(error){toast(error.message);}finally{if(b.isConnected)b.disabled=false;}});
  function navItem([key,icon,title]){
    const link=(k,name,i='')=>`<button class="nav-link ${page===k?'active':''}" data-action="nav" data-page="${k}">${i?'<span class="ico">'+i+'</span>':''}${name}</button>`;
    if(!['guests','appSettings'].includes(key))return link(key,title,icon);
    const group=key==='guests'?[['guests','Гости'],['segments','Сегментация гостей']]:
      [['appSettings','Настройки приложения'],...(user.role==='platform'?[['guestSync','Синхронизация гостей']]:[])];
    return `<details class="nav-group" ${group.some(([k])=>page===k)?'open':''}>
      <summary class="nav-link"><span class="ico">${icon}</span>${title}</summary>
      <div>${group.map(([k,n])=>link(k,n)).join('')}</div></details>`;
  }

  const guestMetrics=[['registered','Регистрация в приложении'],['iiko','Есть в iiko'],['orders','Завершённых заказов'],
    ['recent','Заказов за 30 дней'],['total','Потрачено, ₽'],['average','Средний чек, ₽'],['days','Дней с последнего заказа'],
    ['first','Дата первого заказа'],['last','Дата последнего заказа'],['delivery','Доставок'],['pickup','Самовывозов'],
    ['cancelled','Отменённых заказов'],['branch','Точка'],['brand','Бренд'],['product','Название блюда содержит'],['payment','Способ оплаты']];
  const guestTemplates=[
    ['Все гости',null],['Без регистрации',{field:'registered',value:false}],['В приложении',{field:'registered',value:true}],
    ['Без заказов',{field:'orders',op:'eq',value:0}],['Постоянные',{field:'orders',op:'gte',value:3}],
    ['Не заказывали 30 дней',{field:'days',op:'gte',value:30}],['Высокий чек',{field:'average',op:'gte',value:2000}]
  ];
  function ruleFields({field:key,op='gte',value}){
    if(['registered','iiko'].includes(key))return select('value','Значение',String(value??true),[['true','Да'],['false','Нет']]);
    if(['branch','brand'].includes(key))return select('value','Значение',value,(key==='branch'?overview.branches:overview.brands).map(b=>[b.id,b.data.name]));
    if(['product','payment'].includes(key))return field('value','Значение',value,'text','required maxlength="180"');
    const dateField=['first','last'].includes(key);
    return select('op','Сравнение',op,[['gte',dateField?'С даты':'Не меньше'],['lte',dateField?'По дату':'Не больше'],['eq',dateField?'В дату':'Равно']])+
      field('value','Значение',value??(dateField?'':1),dateField?'date':'number',dateField?'required':'required min="0" step="any"');
  }
  function guestRule(rule={field:'orders',op:'gte',value:1}){
    return `<div class="guest-rule">${select('metric','Параметр',rule.field,guestMetrics)}<div class="rule-values">${ruleFields(rule)}</div>
      ${button('✕','remove-rule','aria-label="Удалить условие"')}</div>`;
  }
  function readRules(form){
    const rules=[...form.querySelectorAll('.guest-rule')].map(row=>{
      const get=name=>row.querySelector('[name="'+name+'"]');
      const field=get('metric').value,input=get('value'),op=get('op')?.value;
      const value=['registered','iiko'].includes(field)?input.value==='true':input.type==='number'?input.valueAsNumber:input.value;
      return {field,op,value};
    });
    return rules.length?{match:form.elements.match.value,rules}:undefined;
  }
  async function guestPage(target,selected='',view){
    if(view)selected=view.saved||'';
    const path=endpoint('guest-segments'),builder=page==='segments';
    const {segments,sync}=await api(path);
    if(!target.isConnected)return;
    const saved=segments.find(x=>x.id===selected);
    const controls=builder?button('+ Создать сегмент','guest-create','',true):button('Импорт CSV из iiko','guest-import')+button('Сегментация гостей','nav','data-page="segments"',true);
    const info=builder?'Объединяйте условия и проверяйте состав сегмента перед сохранением. Список обновляется при каждом открытии.':
      'Профили приложения, гости из заказов iiko и импорта CSV. Совпадающие номера объединены.'+(sync?.last_run?' Последняя синхронизация '+orderDate(sync.last_run)+' МСК.':'');
    const tabs=builder?`<div class="guest-tabs">${guestTemplates.map(([name],i)=>button(name,'guest-template',`data-index="${i}"`)).join('')}</div>
      <div class="guest-saved">${select('saved','Мои сегменты',selected,[['','Новый сегмент'],...segments.map(x=>[x.id,x.name])])}
      ${saved?button('Дублировать','guest-copy')+button('Удалить','guest-delete'):''}</div>`:'';
    const editor=builder?`<div class="guest-saved">${field('name','Название сегмента',saved?.name,'text','maxlength="80" placeholder="Например, постоянные гости"')}
      ${select('match','Гость соответствует',saved?.definition.match,[['all','Всем условиям'],['any','Любому условию']])}</div>
      <div id="guest-rules">${(saved?.definition.rules||[]).map(guestRule).join('')}</div>
      <div class="guest-actions">${button('+ Условие','add-rule')}${button(saved?'Сохранить изменения':'Сохранить сегмент','guest-save','',true)}</div>
      <p class="dim">Суммы и даты учитывают завершённые заказы. Время московское. Условия по блюду, точке, бренду и оплате проверяются по истории гостя.</p>`:'';
    target.innerHTML=heading(builder?'Сегментация гостей':'Гости',info,controls)+
      `<form id="guest-search" class="guest-editor">${tabs}${editor}<div class="guest-saved">
      ${builder?'':select('registered','Регистрация в приложении','',[['','Все гости'],['yes','Зарегистрированы'],['no','Без регистрации']])}
      ${field('number','Поиск по телефону','','tel','placeholder="+7 999 000-00-00"')}
      ${select('sort','Сортировка','last',[['last','Последний заказ'],['first','Первый заказ'],['orders','Количество заказов'],['total','Сумма заказов'],['average','Средний чек']])}
      <button class="btn primary" type="submit">${builder?'Показать гостей':'Найти'}</button>${button('Сбросить','guest-reset')}</div></form>
      <div id="guest-results" aria-live="polite"></div>`;
    const form=$('#guest-search'),results=$('#guest-results'),rules=$('#guest-rules');
    if(view){
      for(const field of ['number','sort','registered']){
        if(form.elements[field]&&typeof view[field]==='string')form.elements[field].value=view[field];
      }
      if(builder&&view.definition?.rules){
        form.elements.match.value=view.definition.match;
        rules.innerHTML=view.definition.rules.map(guestRule).join('');
      }
    }
    let request=0,displayed=[];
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
        if(el)el.onclick=e=>{e.preventDefault();openGuest(g,n+step).catch(error=>toast(error.message));};
      }
    }
    async function render(n=1){
      const token=++request;
      const body={page:n,segmentView:builder,number:form.elements.number.value.trim(),sort:form.elements.sort.value,
        registered:form.elements.registered?.value,definition:builder?readRules(form):undefined};
      const data=await api(path+'/search',{method:'POST',body});
      if(!results.isConnected||token!==request)return;
      guestViews[page]={...body,saved:selected};
      remember();
      displayed=data.guests;
      const list=displayed.map((g,index)=>[`<button class="guest-link" data-action="guest-orders" data-index="${index}"><strong>${esc(g.anonymous?'Служебный номер':g.name||'Имя не указано')} ↗</strong><br>${esc(g.phone||'—')}</button>`,
        pill(g.registered?'Да':'Нет',g.registered?'good':''),g.iiko?(g.registered?'iiko и приложение':'iiko'):'Приложение',
        g.orders,rub(g.total),rub(g.average),g.last?orderDate(g.last):'—']);
      const pages=Math.ceil(data.count/20);
      results.innerHTML=panel('Гости · '+data.count,list.length?table(['Гость и телефон','В приложении','Источник','Заказов','Сумма','Средний чек','Последний заказ · МСК'],list):
        empty('Гости не найдены','Измените условия или сбросьте фильтр'),`<span class="dim">В базе ${data.overall} · зарегистрированы ${data.registered}</span>`)+
        (pages>1?`<nav class="orders-pagination">${button('Назад','guest-page',`data-n="${n-1}" ${n===1?'disabled':''}`)} ${n} / ${pages} ${button('Далее','guest-page',`data-n="${n+1}" ${n>=pages?'disabled':''}`)}</nav>`:'');
    }
    const safe=fn=>async e=>{try{await fn(e);}catch(error){toast(error.message);}};
    form.onsubmit=safe(async e=>{e.preventDefault();e.stopPropagation();await render();});
    form.onchange=safe(async e=>{
      if(e.target.name==='saved')return guestPage(target,e.target.value);
      if(e.target.name==='metric')e.target.closest('.guest-rule').querySelector('.rule-values').innerHTML=ruleFields({field:e.target.value});
      if(['registered','sort'].includes(e.target.name)&&form.reportValidity())await render();
    });
    target.onclick=safe(async e=>{
      const btn=e.target.closest('[data-action]');if(!btn)return;
      const a=btn.dataset.action;
      if(!a.startsWith('guest-')&&!['add-rule','remove-rule'].includes(a))return;
      e.stopPropagation();e.preventDefault();
      if(a==='guest-orders')return openGuest(displayed[Number(btn.dataset.index)]);
      if(a==='guest-page'&&form.reportValidity())await render(Number(btn.dataset.n));
      if(a==='guest-reset')return guestPage(target);
      if(a==='guest-create'){await guestPage(target);target.querySelector('[name=name]')?.focus();}
      if(a==='add-rule'){
        if(rules.children.length>=20)return toast('Максимум 20 условий');
        rules.insertAdjacentHTML('beforeend',guestRule());
      }
      if(a==='remove-rule')btn.closest('.guest-rule').remove();
      if(a==='guest-template'||a==='guest-copy'){
        const [name,rule]=guestTemplates[Number(btn.dataset.index)]||[];
        await guestPage(target);
        if(!target.isConnected)return;
        const next=target.querySelector('form');
        next.elements.name.value=rule?name:a==='guest-copy'?(saved.name+' (копия)').slice(0,80):'';
        next.elements.match.value=a==='guest-copy'?saved.definition.match:'all';
        next.querySelector('#guest-rules').innerHTML=(a==='guest-copy'?saved.definition.rules:rule?[rule]:[]).map(guestRule).join('');
        next.requestSubmit();
      }
      if(a==='guest-save'){
        if(!form.reportValidity())return;
        const name=form.elements.name.value.trim(),definition=readRules(form);
        if(!name){form.elements.name.focus();return toast('Введите название сегмента');}
        if(!definition)return toast('Добавьте хотя бы одно условие');
        btn.disabled=true;
        try{
          const entry=await api(saved?path+'/'+saved.id:path,{method:saved?'PUT':'POST',body:{name,definition,revision:saved?.revision}});
          if(target.isConnected){await guestPage(target,entry.id);toast('Сегмент сохранён');}
        }finally{btn.disabled=false;}
      }
      if(a==='guest-delete')dialog('Удалить сегмент?',`<p>«${esc(saved.name)}» исчезнет из списка. Все гости останутся в базе.</p>`,'Удалить',async()=>{
        await api(path+'/'+saved.id+'?revision='+saved.revision,{method:'DELETE'});close();await guestPage(target);
      });
      if(a==='guest-import')importGuests(path,()=>guestPage(target));
    });
    await render(view?.page||1);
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
  async function guestSettings(target){
    const path=endpoint('guest-segments/sync/settings'),data=await api(path);
    target.innerHTML=heading('Синхронизация гостей','Настройка действует для выбранного бизнеса. В справочник попадают только новые номера из импортированных заказов iiko.')+
      `<form class="guest-editor" id="sync-settings">${field('minutes','Интервал в минутах',data.minutes,'number','min="1" max="1440" required')}
      <p class="dim">${data.last_run?'Последняя проверка '+orderDate(data.last_run)+' МСК · добавлено '+data.added:'Первая проверка ещё не выполнена'}</p>
      <button class="btn primary" type="submit">Сохранить</button></form>`;
    target.querySelector('form').onsubmit=async e=>{
      e.preventDefault();e.stopPropagation();
      try{await api(path,{method:'PUT',body:{minutes:e.target.elements.minutes.valueAsNumber}});toast('Интервал сохранён');}
      catch(error){toast(error.message);}
    };
  }


  async function checkDelays(){
    const content=$('#content'),scope=tenant;
    if(!content||!user||!['platform','owner','manager','operator'].includes(user.role))return;
    try{
      const list=await api(endpoint('delays'));
      if(!content.isConnected||tenant!==scope)return;
      const old=content.querySelector('[data-delays]');
      if(!list.length){old?.remove();return;}
      const box=old||document.createElement('div');
      if(!old){
        box.dataset.delays='';box.setAttribute('role','region');box.setAttribute('aria-label','Заказы, требующие внимания');
        box.addEventListener('wheel',e=>{
          if(e.ctrlKey||e.deltaX||!e.deltaY||box.scrollWidth<=box.clientWidth)return;
          const before=box.scrollLeft;
          box.scrollLeft+=e.deltaY*(e.deltaMode===1?16:1);
          if(box.scrollLeft!==before)e.preventDefault();
        },{passive:false});
        content.prepend(box);
      }
      const left=box.scrollLeft,focused=box.contains(document.activeElement)?document.activeElement.dataset.id:null;
      box.innerHTML=list.map(o=>{
        const address=o.mode==='delivery'?' · '+esc(o.customer?.address||'Адрес не указан'):'';
        const minutes=Math.max(1,Math.floor((Date.now()-o.due)/60000));
        return `<button type="button" class="delay-card" data-action="order" data-id="${esc(o.id)}">
          <span><strong>№ ${esc(o.number)} · ${esc(o.branch)}</strong><b>${o.attention?'Проверить':'+'+minutes+' мин'}</b></span>
          <span title="${esc(label(o.mode))}${address}">${o.attention?esc(o.attention):esc(label(o.mode))+address}</span>
          <span>${esc(o.customer?.name||'Имя не указано')} · ${esc(o.customer?.phone||'Телефон не указан')}</span></button>`;
      }).join('');
      box.scrollLeft=left;
      if(focused)Array.from(box.children).find(el=>el.dataset.id===focused)?.focus({preventScroll:true});
    }catch{}
  }
  async function checkImport(){
    const box=$('#import-warning'),scope=tenant;
    if(!box||!user||document.hidden)return;
    try{
      const list=await api(endpoint('order-import-status'));
      if(!box.isConnected||tenant!==scope)return;
      const details=list.map(x=>[x.branch,x.failed?'сбой за '+x.failed.split('-').reverse().join('.'):'',x.synced?'последняя синхронизация '+orderDate(x.synced)+' МСК':''].filter(Boolean).join(' · '));
      box.innerHTML=list.length?notice('Часть заказов из iiko может отсутствовать',details.join(' / '),true):'';
    }catch{if(box.isConnected&&tenant===scope)box.innerHTML=notice('Не удалось проверить синхронизацию с iiko','Проверка повторится через минуту.',true);}
  }
  setInterval(checkImport,60000);
  setInterval(checkDelays,20000);
  initialize();
  setInterval(()=>{if(user&&!document.hidden&&!$('#modal').children.length&&['overview','orders','reports'].includes(page))loadPage();},300000);
})();
