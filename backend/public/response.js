/* Shared decoder for JSON APIs and proxy error pages. Never display raw HTML. */
globalThis.UnagiResponse=async function(response){
  const messages={413:'Файл слишком большой. Максимальный размер видео — 30 МБ.',502:'Сервер временно недоступен. Повторите загрузку немного позже.',503:'Сервер временно недоступен. Повторите загрузку немного позже.',504:'Сервер не успел обработать видео. Проверьте список видео перед повторной загрузкой.'};
  let result;
  try {result=await response.json();}catch {throw new Error(messages[response.status]||`Не удалось получить ответ сервера (HTTP ${response.status}). Обновите страницу и повторите попытку.`);}
  if(!response.ok)throw new Error(messages[response.status]||result?.message||`Ошибка сервера (HTTP ${response.status})`);
  return result;
};
