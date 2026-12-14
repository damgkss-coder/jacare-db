import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {recordBrowserBatch} from './browser-collector.mjs';

const lifetime=30*24*60*60*1000;
const digest=token=>createHash('sha256').update(token).digest();
const fail=(status,message)=>Object.assign(Error(message),{readerStatus:status});
const readers=Object.freeze({tecno:{field:'tecnoLocalReader',prefix:'jct_',label:'Tecno'},tiendastream:{field:'tiendaLocalReader',prefix:'jts_',label:'Tienda Stream'}});

export function tecnoReaderStatus(reader,now=Date.now()){
  if(!reader)return {active:false};
  return {active:Date.parse(reader.expiresAt)>now,expiresAt:reader.expiresAt,
    lastReceivedAt:reader.lastReceivedAt||null};
}
export function issueTecnoReader(state,now=Date.now(),source='tecno'){
  const {field,prefix}=readers[source];
  const token=prefix+randomBytes(32).toString('base64url');
  const expiresAt=new Date(now+lifetime).toISOString();
  state[field]={hash:digest(token).toString('hex'),expiresAt};
  return {token,expiresAt};
}
export function revokeTecnoReader(state,source='tecno'){delete state[readers[source].field];return {ok:true};}
export function tecnoReaderAuth(reader,authorization,now=Date.now(),source='tecno'){
  return new RegExp('^Bearer '+readers[source].prefix+'[a-zA-Z0-9_-]{43}$').test(authorization||'')&&/^[a-f0-9]{64}$/.test(reader?.hash||'')&&
    Date.parse(reader.expiresAt)>now&&timingSafeEqual(digest(authorization.slice(7)),Buffer.from(reader.hash,'hex'));
}
export function receiveTecnoReader(state,authorization,batch,now=Date.now(),source='tecno'){
  const {field,label}=readers[source];
  const reader=state[field];
  if(!tecnoReaderAuth(reader,authorization,now,source))throw fail(401,'Código de vinculación inválido o vencido.');
  if(batch.source!==source)throw fail(403,'Este código solo admite el catálogo de '+label+'.');
  const age=now-Date.parse(batch.checkedAt);
  if(!Number.isFinite(age)||age>10*60_000||age<-60_000)throw fail(400,'La observación no es reciente; revisa la hora de tu equipo.');
  const previous=Date.parse(reader.lastReceivedAt);
  if(Number.isFinite(previous)&&now-previous<5*60_000)throw fail(429,'Ya se recibió un informe de '+label+' hace menos de cinco minutos.');
  const result=recordBrowserBatch(state,batch);
  if(!result.duplicate)reader.lastReceivedAt=new Date(now).toISOString();
  return result;
}
