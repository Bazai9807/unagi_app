import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { rootCertificates } from 'node:tls';
import { need, equal, Problem } from './security.js';

export async function post(url,body,headers={},signal=AbortSignal.timeout(20000)) {
  let response;
  try {response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body),signal,redirect:'error'});}
  catch {throw new Problem(502,'Провайдер не ответил. Результат операции нужно уточнить.','provider_unknown');}
  if(!response.ok && url==='https://api-ru.iiko.services/api/1/access_token') {
    let error={};try{error=await response.json();}catch{}
    if(response.status===403 && String(error.errorDescription||'').includes('/api/v2/access_token'))
      throw new Problem(409,'Этот ключ iiko требует авторизацию v2. Укажите appId и clientSecret приложения iiko вместе с API-ключом ресторана.','iiko_v2_required');
  }
  if(url.endsWith('/api/1/deliveries/create')&&[400,401,403,422].includes(response.status))
    throw new Problem(409,'iiko отклонила заказ','iiko_rejected');
  if(response.status===422&&url.endsWith('/api/1/deliveries/by_delivery_date_and_status')){
    const error=await response.json().catch(()=>({}));
    if(/too many data/i.test(error.errorDescription||error.message||''))throw new Problem(502,'Слишком много заказов за период','iiko_order_limit');
  }
  need(response.ok,502,'Провайдер вернул ошибку (HTTP '+response.status+'). Проверьте доступы и права интеграции.','provider_error');
  try{return await response.json();}catch{throw new Problem(502,'Некорректный ответ провайдера','provider_error');}
}
// T-Bank's Token signs only root scalar fields plus Password, sorted by key.
export function tbankToken(body,password) {
  const scalars={...body,Password:password}; delete scalars.Token;
  const string=Object.keys(scalars).filter(k=>scalars[k]!==null&&typeof scalars[k]!=='object').sort().map(k=>String(scalars[k])).join('');
  return createHash('sha256').update(string).digest('hex');
}
export function verifyTbank(body,password){return typeof body.Token==='string'&&equal(body.Token.toLowerCase(),tbankToken(body,password));}
// Optional trust anchor scoped to the acquiring host. Never extend global TLS trust.
const bankRoot=new URL('../tbank-root.pem',import.meta.url);
async function bankPost(method,body){
  const url='https://securepay.tinkoff.ru/v2/'+method;
  if(!existsSync(bankRoot))return post(url,body);
  const ca=new X509Certificate(readFileSync(bankRoot));
  need(ca.fingerprint256==='D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31',502,'Проверьте сертификат Т-Банка');
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(new Problem(502,'Не удалось подтвердить ответ Т-Банка','provider_unknown'));
    const req=httpsRequest(url,{method:'POST',ca:[...rootCertificates,ca.toString()],
      headers:{'content-type':'application/json'},signal:AbortSignal.timeout(20000)},res=>{
      let raw='';
      res.setEncoding('utf8');
      res.on('error',fail);
      res.on('data',chunk=>{raw+=chunk;if(raw.length>2000000)res.destroy(new Error('response too large'));});
      res.on('end',()=>{
        if(res.statusCode!==200)return fail();
        try{resolve(JSON.parse(raw));}catch{fail();}
      });
    });
    req.on('error',fail);
    req.end(JSON.stringify(body));
  });
}
export async function tbank(method,body,credentials) {
  need(['Init','GetState','GetQr','Cancel'].includes(method),400,'Метод оплаты не разрешён');
  const request={...body,TerminalKey:credentials.terminalKey};request.Token=tbankToken(request,credentials.password);
  const result=await bankPost(method,request);
  need(result.Success===true,502,'Т-Банк отклонил запрос','payment_provider_error');return result;
}
export async function callcheck(method,body,key) {
  need(key,503,'Провайдер авторизации звонком ещё не настроен','call_not_configured');
  need(['add','status'].includes(method),400,'Неверный метод');
  const payload=new URLSearchParams({...body,api_id:key,json:'1'});
  let response;
  try{response=await fetch('https://sms.ru/callcheck/'+method,{method:'POST',body:payload,signal:AbortSignal.timeout(15000),redirect:'error'});}
  catch{throw new Problem(502,'Сервис проверки звонка недоступен');}
  need(response.ok,502,'Ошибка проверки звонка');const result=await response.json();
  need(result.status==='OK'&&Number(result.status_code)===100,502,'Провайдер не создал или не нашёл проверку');return result;
}
export async function iikoRead(method,body,credentials) {
  // Read-only adapter. Creating production orders is separately gated until tenant mappings are verified.
  const calculate=method==='/api/1/loyalty/iiko/calculate';
  need(calculate||['/api/1/employees/couriers','/api/1/loyalty/iiko/customer/info','/api/1/deliveries/by_delivery_date_and_status','/api/1/commands/status','/api/1/organizations/settings','/api/1/deliveries/by_id','/api/1/delivery_restrictions','/api/1/organizations','/api/1/terminal_groups','/api/1/stop_lists','/api/2/menu','/api/2/menu/by_id','/api/menu/v3/by_id','/api/1/payment_types'].includes(method),400,'Метод не разрешён');
  const signal=calculate?AbortSignal.timeout(6500):undefined;
  return iikoRequest(method,body,credentials,signal);
}
export async function iikoOrderReader(credentials){
  const send=await authorizedIiko(credentials);
  return body=>send('/api/1/deliveries/by_delivery_date_and_status',body);
}
export async function deliverySender(credentials){
  const send=await authorizedIiko(credentials,AbortSignal.timeout(15000));
  return body=>send('/api/1/deliveries/create',body);
}
export function iikoGuest(body,credentials){
  return iikoRequest('/api/1/loyalty/iiko/customer/create_or_update',body,credentials,AbortSignal.timeout(12000));
}
async function iikoRequest(method,body,credentials,signal){
  const send=await authorizedIiko(credentials,signal);
  return send(method,body);
}
async function authorizedIiko(credentials,signal){
  const v2=!!credentials.appId;
  const auth=await post('https://api-ru.iiko.services'+(v2?'/api/v2/access_token':'/api/1/access_token'),
    v2?{appId:credentials.appId,clientSecret:credentials.clientSecret,apiKey:credentials.apiLogin}:{apiLogin:credentials.apiLogin},{},signal);
  need(auth.token,502,'iiko не вернула токен');
  return (method,body)=>post('https://api-ru.iiko.services'+method,body,{Authorization:'Bearer '+auth.token},signal);
}

// Share the access token so no extra login separates the last status read and cancellation.
export async function cancellationClient(credentials,organizationId){
  const send=await authorizedIiko(credentials,AbortSignal.timeout(14000));
  const causes=await send('/api/1/cancel_causes',{organizationIds:[organizationId]});
  const cause=causes.cancelCauses?.find(c=>!c.isDeleted&&c.name.trim().toLowerCase()==='отказ клиента');
  return {
    read:orderId=>send('/api/1/deliveries/by_id',{organizationId,orderIds:[orderId]}),
    cancel:orderId=>send('/api/1/deliveries/cancel',{organizationId,orderId,cancelCauseId:cause?.id,cancelComment:'Отказ клиента в приложении до подтверждения'})
  };
}
