(() => {
  const native=location.hostname==='app.unagi.local';
  const key='unagi.login.pending';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let autoTimer,callTimer,callPolling=false,firstName='',lastName='',displayName='';
  const validName=value=>/^[\p{L}][\p{L}\p{M}]*(?:[ ’'‐‑-][\p{L}][\p{L}\p{M}]*)*$/u.test(value)&&value.length<=50;
  function branch(){
    try{return JSON.parse(localStorage.getItem('unagi.branch.unagi-1'))||undefined;}catch{return undefined;}
  }
  const normalized=raw=>raw.replace(/\D/g,'').replace(/^8(?=\d{10}$)/,'7');
  let pending=null,phone='',methods=null,account='',busy=false,notice='',timer;
  try{
    const saved=JSON.parse(sessionStorage.getItem(key));
    if(saved?.expires>Date.now()&&saved.firstName&&saved.lastName){firstName=saved.firstName;lastName=saved.lastName;pending=saved;phone=saved.phone;}else sessionStorage.removeItem(key);
  }catch{}
  function remember(value){
    if(value)value={...value,firstName,lastName};
    pending=value;
    try{if(value)sessionStorage.setItem(key,JSON.stringify(value));else sessionStorage.removeItem(key);}catch{}
  }
  async function request(action,data){
    const ordering=action.startsWith('orders');
    const headers={'X-Unagi-Client':native?'android':'site'};
    const options={cache:'no-store',headers,signal:AbortSignal.timeout(ordering?65000:16000)};
    if(native){
      headers['X-Unagi-Data']=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data||{}))));
    }else if(data){
      options.method='POST';headers['Content-Type']='application/json';options.body=JSON.stringify(data);
    }
    const response=await fetch((native?'/guest-auth/':ordering?'/api/public/unagi/':'/api/public/unagi/auth/')+action,options);
    if(response.status===401&&['me','logout'].includes(action))return {};
    const json=await response.json().catch(()=>({}));
    if(!response.ok){
      if(ordering&&response.status===401)account='';
      throw Object.assign(new Error(json.message||(ordering?'Проверьте вход и соединение.':'Сервис входа временно недоступен.')),{status:response.status});
    }
    return json;
  }
  const action=(id,label,style='secondary')=>`<button type="button" class="${style}" data-login="${id}" ${busy?'disabled':''}>${label}</button>`;
  function options(){
    if(!methods)return action('refresh','Проверить подключение');
    if(!methods.telegram&&!methods.whatsapp&&!methods.call)return '<p>Ресторан ещё не подключил вход по телефону.</p>'+action('refresh','Обновить');
    const hint=methods.direct?(methods.whatsapp?'Сначала отправим код в Telegram. Если отправка недоступна, попробуем WhatsApp.':'Отправим код в Telegram.'):
      methods.whatsapp?'Отправим код в WhatsApp.':methods.call?'Для входа можно позвонить на номер проверки.':'Для получения кода понадобится открыть Telegram-бота.';
    return `<label>Имя<input required autocomplete="given-name" name="login-first" maxlength="50" value="${esc(firstName)}"></label>
      <label>Фамилия<input required autocomplete="family-name" name="login-last" maxlength="50" value="${esc(lastName)}"></label>
      <label>Ваш телефон<input type="tel" inputmode="tel" autocomplete="tel" name="login-phone" maxlength="24" placeholder="+7 900 000-00-00" value="${esc(phone)}"></label>
      <small>После подтверждения номера имя и фамилия обновятся в программе лояльности ресторана.</small>
      <small>${hint} Проверка номера действует 5 минут.</small>
      ${methods.telegram||methods.whatsapp?action('auto','Получить код','primary'):''}
      ${methods.call?action('call','Войти звонком'):''}`;
  }
  function verification(){
    if(pending.provider==='call')return `<b>${esc(pending.phone)}</b><p>Позвоните со своего номера на номер ниже. Сервис сбросит звонок после проверки.</p>
      <a class="primary" href="tel:${esc(pending.callTo)}">Позвонить: ${esc(pending.callTo)}</a>
      <small data-login-clock></small><small>Ожидаем подтверждения звонка…</small>
      ${action('call-check','Проверить сейчас')}${action('change','Изменить данные')}`;
    const telegram=pending.provider==='telegram';
    const link=telegram&&typeof pending.username==='string'&&/^[a-zA-Z0-9_]{5,32}$/.test(pending.username)&&/^[a-f0-9-]{36}$/.test(pending.challengeId)?
      `https://t.me/${pending.username}?start=${pending.challengeId}`:'';
    const where=telegram?'Telegram':'WhatsApp';
    return `<b>${esc(pending.phone)}</b>
      ${!pending.challengeId?'<p>Не удалось запросить код. Попробуйте ещё раз.</p>':`
      ${link?`<p>Нажмите «Старт» в боте и поделитесь своим номером. Вернитесь сюда и введите код.</p>
        <a class="primary" href="${link}" ${native?'':'target="_blank" rel="noopener noreferrer"'}>Открыть Telegram</a>`:
        `<p>${pending.unconfirmed?'Отправка не подтверждена. Проверьте '+where+'.':'Введите код из сообщения в '+where+'.'}</p>`}
      <label>Код подтверждения<input class="login-code" name="login-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></label>
      ${action('verify','Подтвердить','primary')}`}
      <small data-login-clock></small>
      <div class="guest-login-retry" data-retry hidden>
        <small>Код не пришёл? Запросите новый</small>
        ${methods?.telegram?action('telegram','Через Telegram'):''}
        ${methods?.whatsapp?action('whatsapp','Через WhatsApp'):''}
        ${methods?.direct&&methods.bot?action('bot','Открыть бота Telegram'):''}
      </div>
      ${action('change','Изменить данные')}`;
  }
  function updateTime(){
    const clock=document.querySelector('[data-login-clock]');
    if(!clock||!pending){clearInterval(timer);return;}
    const now=Date.now(),seconds=Math.max(0,Math.ceil((pending.expires-now)/1000));
    if(!seconds){
      clearTimeout(autoTimer);
    if(busy)return;
      const byCall=pending.provider==='call';remember(null);notice=byCall?'Время проверки истекло. Запросите новый звонок.':'Время истекло. Запросите новый код.';draw();return;
    }
    const wait=Math.max(0,Math.ceil((pending.retryAt-now)/1000)||0);
    clock.textContent=pending.provider==='call'?'Проверка действует ещё '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):wait?'Запросить код повторно через '+wait+' с':pending.challengeId?
      'Код действует ещё '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'';
    const retry=document.querySelector('[data-retry]');if(retry)retry.hidden=wait>0;
  }
  function draw(){
    clearInterval(timer);
    clearTimeout(callTimer);callTimer=null;
    const box=document.querySelector('[data-login-panel]');
    if(!box)return;
    const profile=document.querySelector('[data-guest-name]');
    if(profile)profile.textContent=account?(displayName||'Мой номер'):'Привет, гость!';
    const detail=document.querySelector('[data-guest-detail]');
    if(detail)detail.textContent=account||'Хороший вкус объединяет.';
    box.innerHTML=(account?action('logout','Выйти из аккаунта'):pending?verification():options())+
      '<small role="status">'+esc(notice)+'</small>';
    if(pending&&!account){timer=setInterval(updateTime,200);updateTime();if(pending.provider==='call')callTimer=setTimeout(pollCall,2500);}
  }
  async function pollCall(){
    callTimer=null;
    if(!pending||pending.provider!=='call'||account||callPolling)return;
    if(document.hidden){callTimer=setTimeout(pollCall,3000);return;}
    callPolling=true;
    try{
      const result=await request('call/status',{challengeId:pending.challengeId,proof:pending.proof,profile:{firstName,lastName,branchId:branch()}});
      if(result.status==='authenticated'){
        account=result.phone;displayName=result.fullName||firstName+' '+lastName;firstName=lastName='';remember(null);
        window.dispatchEvent(new Event('guest-change'));notice='Вы вошли в профиль.';draw();return;
      }
    }catch(error){if(error.status===401){remember(null);notice='Время проверки истекло. Попробуйте ещё раз.';draw();return;}}
    finally{callPolling=false;}
    if(pending?.provider==='call')callTimer=setTimeout(pollCall,3000);
  }
  async function run(id){
    clearTimeout(autoTimer);
    if(busy)return;
    busy=true;notice='';
    const box=document.querySelector('[data-login-panel]');
    box?.querySelectorAll('button,input').forEach(el=>el.disabled=true);
    const status=box?.querySelector('[role=status]');
    if(status)status.textContent='Подождите…';
    const sending=['auto','telegram','whatsapp','bot','call'].includes(id);
    let retryAt;
    try{
      if(id==='refresh'){
        account='';
        const [profile,available]=await Promise.all([request('me'),request('methods')]);
        account=profile.phone||'';displayName=profile.fullName||'';methods=available;
        if(account)remember(null);
      }else if(id==='change'){remember(null);}
      else if(id==='call-check'){await pollCall();}
      else if(id==='logout'){
        await request('logout',{});remember(null);account=phone=firstName=lastName=displayName='';window.dispatchEvent(new Event('guest-change'));
      }else if(id==='verify'){
        const code=box.querySelector('[name=login-code]').value.trim();
        if(!/^\d{6}$/.test(code))throw new Error('Введите шесть цифр из сообщения.');
        const {challengeId,proof}=pending;
        const result=await request('verify',{challengeId,proof,code,profile:{firstName,lastName,branchId:branch()}});
        account=result.phone;window.dispatchEvent(new Event('guest-change'));displayName=result.fullName||firstName+' '+lastName;firstName=lastName='';remember(null);phone='';notice='Вы вошли в профиль.';
      }else if(sending){
        const raw=box.querySelector('[name=login-phone]')?.value||phone;
        const digits=normalized(raw);
        phone=raw;
        if(!pending){
          firstName=box.querySelector('[name=login-first]').value.trim().replace(/ +/g,' ');
          lastName=box.querySelector('[name=login-last]').value.trim().replace(/ +/g,' ');
        }
        if(!validName(firstName)||!validName(lastName))throw new Error('Укажите имя и фамилию буквами.');
        if(!/^7\d{10}$/.test(digits))throw new Error('Введите номер с кодом +7.');
        phone='+'+digits;
        retryAt=Date.now()+10000;
        const result=id==='call'?await request('call',{phone}):await request('start',{phone,provider:id});
        remember({...result,phone,provider:id==='call'?'call':result.provider,retryAt,expires:Date.now()+result.expiresIn*1000});
      }
    }catch(error){
      if(retryAt)remember({...pending,phone,retryAt,expires:pending?.expires||Date.now()+300000});
      notice=error instanceof TypeError||error.name==='TimeoutError'?'Нет связи с сервером. Попробуйте ещё раз.':error.message;
    }finally{busy=false;draw();}
  }
  document.addEventListener('click',e=>{
    const button=e.target.closest('button[data-login]');
    if(button)run(button.dataset.login);
  });
  document.addEventListener('input',e=>{
    if(e.target.name!=='login-phone'||busy||!e.isTrusted)return;
    clearTimeout(autoTimer);
    const input=e.target;
    if(/^7\d{10}$/.test(normalized(input.value))&&['first','last'].every(k=>validName(document.querySelector('[name=login-'+k+']')?.value.trim()||''))){
      autoTimer=setTimeout(()=>{
        if(input.isConnected&&!pending&&!busy&&!account&&document.visibilityState==='visible'&&(methods?.telegram||methods?.whatsapp))run('auto');
      },500);
    }
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&e.target.name==='login-phone'){e.preventDefault();run('auto');}
    if(e.key==='Enter'&&e.target.name==='login-code'){e.preventDefault();run('verify');}
  });
  window.UnagiCustomer={
    order:(action,data)=>request('orders'+action,data),
    card:()=>request('card'),
    async resume(){if(!account){const profile=await request('me');account=profile.phone||'';displayName=profile.fullName||'';}return !!account;},
    mount(){if(document.querySelector('[data-login-panel]'))run('refresh');},
    clear(){remember(null);firstName=lastName=phone='';notice='';},
    get identity(){return {name:displayName,phone:account};},
    get signedIn(){return !!account;}
  };
})();
