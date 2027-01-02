import { Web } from 'sip.js';

type State='offline'|'connecting'|'ready'|'ringing'|'talking';
let client:Web.SimpleUser|undefined;
let state:State='offline';
const audio=new Audio();
audio.autoplay=true;
export function phoneState(){return state;}
function change(next:State){
  state=next;
  window.dispatchEvent(new Event('unagi-phone'));
}
export async function phoneOff(){
  const old=client;
  client=undefined;
  change('offline');
  audio.srcObject=null;
  if(old)await old.disconnect().catch(()=>{});
}
export async function phoneOn(credentials:{login:string,password:string}){
  if(client)return;
  change('connecting');
  try{
    const mic=await navigator.mediaDevices.getUserMedia({audio:true});
    mic.getTracks().forEach(t=>t.stop());
    if(state!=='connecting')return;
    const set=(s:State)=>{if(client===ua)change(s);};
    const ua:Web.SimpleUser=new Web.SimpleUser('wss://'+location.host+'/mango-ws',{
      aor:'sip:'+credentials.login+'@'+location.hostname,
      media:{constraints:{audio:true,video:false},remote:{audio}},
      userAgentOptions:{authorizationUsername:credentials.login,authorizationPassword:credentials.password,logBuiltinEnabled:false},
      delegate:{
        onRegistered:()=>{if(state==='connecting')set('ready');},
        onCallReceived:()=>set('ringing'),
        onCallAnswered:()=>set('talking'),
        onCallHangup:()=>set('ready'),
        onUnregistered:()=>{if(client===ua)void phoneOff();},
        onServerDisconnect:()=>{if(client===ua)void phoneOff();}
      }
    });
    client=ua;
    await ua.connect();
    if(client===ua)await ua.register();
    setTimeout(()=>{if(client===ua&&state==='connecting')void phoneOff();},15000);
  }catch{
    await phoneOff();
    throw new Error('Проверьте разрешение на микрофон и подключение к шлюзу.');
  }
}
export async function phoneAction(action:string){
  const ua=client;
  if(!ua)return;
  if(state==='ringing'){
    if(action==='answer')await ua.answer();
    if(action==='decline')await ua.decline();
  }else if(state==='talking'){
    if(action==='hangup')await ua.hangup();
    if(action==='mute')ua.mute();
    if(action==='unmute')ua.unmute();
    if(action==='hold')await ua.hold();
    if(action==='unhold')await ua.unhold();
  }
}
