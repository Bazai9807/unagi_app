document.getElementById('deletion-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=document.getElementById('submit'),status=document.getElementById('status');
  button.disabled=true;status.textContent='Отправляем запрос…';
  try{
    const body=Object.fromEntries(new FormData(form));
    const response=await fetch('/api/public/account-deletion',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const result=await response.json();
    if(!response.ok)throw new Error(result.message||'Не удалось отправить запрос');
    form.reset();status.textContent='Запрос отправлен. Сотрудник свяжется с вами для подтверждения номера.';
  }catch(error){status.textContent=error.message||'Не удалось отправить запрос. Попробуйте позже.';}
  finally{button.disabled=false;}
});
