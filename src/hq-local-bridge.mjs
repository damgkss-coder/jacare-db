import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';

export function createHQBridge({tokenHash,now=Date.now,timeout=95_000}={}){
 const enabled=typeof tokenHash==='string'&&/^[0-9a-f]{64}$/i.test(tokenHash);
 const expected=enabled?Buffer.from(tokenHash,'hex'):null;
 let active=null,lastHealthy=null,lastPoll=-Infinity;
 function authorized(header){
   const token=typeof header==='string'&&/^Bearer ([A-Za-z0-9_-]{43})$/.exec(header)?.[1];
   return Boolean(enabled&&token&&timingSafeEqual(expected,createHash('sha256').update(token).digest()));
 }
 function ready(){return enabled&&lastHealthy!==null&&now()-lastHealthy<55_000;}
 function handle(body){
   if(!body||typeof body!=='object'||Array.isArray(body))return {status:400};
   if(body.action==='poll'&&Object.keys(body).length===2&&typeof body.healthy==='boolean'){
     const at=now();if(at-lastPoll<3000)return {status:429};
     lastPoll=at;lastHealthy=body.healthy?at:null;
     if(!body.healthy||!active||active.lease)return {status:200,body:{task:null}};
     active.lease=randomBytes(24).toString('base64url');
     return {status:200,body:{task:{id:active.id,lease:active.lease,context:active.context}}};
   }
   if(body.action==='result'){
     if(!active||!active.lease||typeof body.lease!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(body.lease)||
         body.id!==active.id||!timingSafeEqual(Buffer.from(body.lease,'utf8'),Buffer.from(active.lease,'utf8')))return {status:409};
     const allowed=body.ok===true?['action','id','lease','ok','text']:['action','id','lease','ok'];
     if(typeof body.ok!=='boolean'||Object.keys(body).length!==allowed.length||Object.keys(body).some(k=>!allowed.includes(k)))return {status:400};
     if(body.ok&&(typeof body.text!=='string'||!body.text.trim()||body.text.length>5000))return {status:400};
     active.finish(body.ok?null:Error('El modelo local no completó el análisis.'),body.text?.trim());
     return {status:200,body:{ok:true}};
   }
   return {status:400};
 }
 function ask(context){
   if(!ready()||active||typeof context!=='string'||!context||context.length>4000)return Promise.reject(Error('Puente local no disponible.'));
   return new Promise((resolve,reject)=>{
     const id=randomUUID();
     const timer=setTimeout(()=>finish(Error('El análisis local venció sin respuesta. No se repitió.')),timeout);timer.unref?.();
     function finish(error,text){clearTimeout(timer);if(active?.id===id)active=null;error?reject(error):resolve(text);}
     active={id,context,lease:null,finish};
   });
 }
 return {enabled,authorized,ready,handle,ask,close:()=>active?.finish(Error('Puente local detenido.'))};
}
