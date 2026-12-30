import {GoogleAuth} from 'google-auth-library';
import {unseal} from './security.js';
const project=process.env.FCM_PROJECT_ID;
const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/firebase.messaging']});
export async function sendIcon(token){
 const client=await auth.getClient();
 const result=await client.request({
   url:'https://fcm.googleapis.com/v1/projects/'+project+'/messages:send',
   method:'POST',timeout:10000,retry:false,
   data:{message:{token,data:{type:'icon_refresh'},android:{
     priority:'NORMAL',ttl:'3600s',collapse_key:'unagi_icons'
   }}}
 });
 return !!result.data.name;
}

export async function notifyIcons(db,tenant,key,send=sendIcon){
 if(!project&&send===sendIcon)return;
 let cursor='';
 for(;;){
   const {rows}=await db.query(`SELECT fcm_id,fcm_secret FROM icon_devices d JOIN customer_sessions s ON s.token_hash=d.session_id
    WHERE s.tenant_id=$1 AND s.expires_at>now() AND fcm_id>$2 ORDER BY fcm_id LIMIT 10`,[tenant,cursor]);
   if(!rows.length)return;
   await Promise.all(rows.map(async row=>{
     try{await send(unseal(row.fcm_secret,key))}
     catch(e){
       if(e.response?.data?.error?.details?.some(d=>d.errorCode==='UNREGISTERED')){
         await db.query('UPDATE icon_devices SET fcm_secret=NULL,fcm_id=NULL WHERE fcm_id=$1',[row.fcm_id]);
       }else console.warn('Icon refresh deferred',e.response?.status||'offline');
     }
   }));
   cursor=rows.at(-1).fcm_id;
 }
}
