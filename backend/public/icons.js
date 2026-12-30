async function renderAppIcons({target,path,api,heading,panel,toast}){
  const state=await api(path);
  if(!target.isConnected)return;
  const styles={default:'Улыбается',...{"roll01":"Сердится","roll02":"Ухмыляется","roll03":"Обижается","roll04":"Умиляется","roll05":"Удивляется","roll06":"Грустит","roll07":"В ярости","roll08":"Без сил","roll09":"С нимбом","roll10":"Проголодался","roll11":"Плачет","roll12":"Выглядывает"},sun:'Манго',night:'Ночь',rose:'Сакура'};
  const segments={new:'Без завершённых заказов',regular:'От трёх завершённых заказов',inactive:'Последний заказ более 30 дней назад',all:'Все клиенты'};
  const choices=(items,selected)=>Object.entries(items).map(([id,label])=>`<option value="${id}" ${id===selected?'selected':''}>${label}</option>`).join('');
  target.innerHTML=heading('Настройки приложения','Android · UNAGI с версии 212')+
    panel('Иконка приложения',`<div class="panel-body icon-settings">
      <div class="icon-gallery">${Object.entries(styles).map(([id,name])=>`<div><div class="icon-sample sample-${id}"><img alt="" src="/assets/${id.startsWith('roll')?id+'.webp':id==='default'?'unagi-roll.png':'unagi-logo.png'}"></div>${name}</div>`).join('')}</div>
      <p>На телефоне значок обновляется при фоновой проверке. Android может отложить её. В версии Google Play требуется согласие клиента. На iPhone фоновая смена не поддерживается.</p>
      <form id="icon-settings">
        <h3>После перерыва</h3><p>Сутки с последнего использования на этом телефоне. Действует последний достигнутый срок. При возвращении восстанавливается основная иконка.</p>
        <div id="thresholds"></div><button type="button" id="add-threshold">+ Добавить срок</button>
        <h3>Назначить по сегменту</h3><p>Первое совпадение сверху важнее сроков. Назначение действует до удаления правила или выхода из сегмента. Учитываются завершённые заказы.</p>
        <div id="segments"></div><button type="button" id="add-segment">+ Добавить сегмент</button>
        <p>Чтобы вернуть стандартный значок всем, удалите все правила и сохраните настройки.</p>
        <button type="submit" class="primary">Сохранить настройки</button>
      </form></div>`)+panel('Изображение для следующей сборки',`<div class="panel-body icon-settings">
      <p>Новые изображения требуют обновления приложения. Здесь можно передать разработчику один макет. Новый файл заменит предыдущий.</p>
      <form id="artwork"><label>PNG или JPEG · 1024 × 1024 · до 2 МБ<input required type="file" accept="image/png,image/jpeg"></label><button>Загрузить макет</button></form>
      <div id="draft"></div></div>`);
  const el=id=>target.querySelector('#'+id);
  function add(manual,item={}){
    const row=document.createElement('div');
    row.className='icon-rule';
    row.innerHTML=(manual?`<label>Сегмент<select name="segment">${choices(segments,item.segment)}</select></label>`:
      `<label>Дней без запуска<input required type="number" min="1" max="365" value="${Number(item.days)||''}"></label>`)+
      `<label>Иконка<select name="icon">${choices(styles,item.icon||'sun')}</select></label><button type="button">Удалить</button>`;
    row.querySelector('button').onclick=()=>row.remove();
    el(manual?'segments':'thresholds').append(row);
  }
  state.rules.forEach(r=>add(false,r));state.manual.forEach(r=>add(true,r));
  el('add-threshold').onclick=()=>add(false);
  el('add-segment').onclick=()=>add(true);
  el('icon-settings').onsubmit=async e=>{
    e.preventDefault();
    const read=(id,fn)=>Array.from(el(id).children,r=>({...fn(r),icon:r.querySelector('[name=icon]').value}));
    const rules=read('thresholds',r=>({days:Number(r.querySelector('input').value)}));
    const manual=read('segments',r=>({segment:r.querySelector('[name=segment]').value}));
    if(rules.length>12||manual.length>4)return toast('Можно указать до 12 сроков и 4 сегментов');
    try{const saved=await api(path,{method:'POST',body:{revision:state.revision,rules,manual}});
      state.revision=saved.revision;toast('Настройки иконки сохранены');
    }catch(err){toast(err.message)}
  };
  function draft(exists){
    el('draft').innerHTML=exists?`<a href="/api${path}/artwork?v=${Date.now()}" download="unagi.png"><img alt="Скачать макет" width="100" src="/api${path}/artwork?v=${Date.now()}"></a> <button type="button">Удалить макет</button>`:'';
    if(exists)el('draft').querySelector('button').onclick=()=>upload(null);
  }
  async function upload(image){
    try{const saved=await api(path+'/artwork',{method:'POST',body:{image}});
      draft(saved.draft);el('artwork').reset();toast(saved.draft?'Макет сохранён':'Макет удалён');
    }catch(err){toast(err.message)}
  }
  draft(state.draft);
  el('artwork').onsubmit=e=>{
    e.preventDefault();const file=el('artwork').querySelector('input').files[0];
    if(file.size>2097152)return toast('Максимальный размер файла 2 МБ');
    const reader=new FileReader();reader.onload=()=>upload(reader.result.split(',')[1]);reader.readAsDataURL(file);
  };
}
