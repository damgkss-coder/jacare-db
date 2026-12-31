import {createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {sealIntegrationSecret,openIntegrationSecret} from './integration-secrets.mjs';
const ALPHABET='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function base32Encode(bytes){
 let bits=0,value=0,out='';
 for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=ALPHABET[(value>>>(bits-5))&31];bits-=5;}}
 if(bits)out+=ALPHABET[(value<<(5-bits))&31];return out;
}
export function base32Decode(encoded){
 let value=0,bits=0;const out=[];
 for(const c of encoded){const n=ALPHABET.indexOf(c);if(n<0)throw Error('Clave de autenticación inválida.');value=(value<<5)|n;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}
 return Buffer.from(out);
}
// RFC 6238 / HOTP: standard six-digit code, 30-second step.
export function totpAt(seed,step,digits=6){
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const mac=createHmac('sha1',base32Decode(seed)).update(counter).digest(),offset=mac[mac.length-1]&15;
 return String((mac.readUInt32BE(offset)&0x7fffffff)%(10**digits)).padStart(digits,'0');
}
function verifyStep(seed,code,now,last=-1){
 if(typeof code!=='string'||!/^\d{6}$/.test(code.trim()))return null;
 const step=Math.floor(now/30000);
 for(const t of [step,step-1,step+1])if(t>last&&safeEqual(totpAt(seed,t),code.trim()))return t;
 return null;
}
const recoveryHash=(code,secret)=>createHmac('sha256',secret).update('jacare-admin-recovery-v1\0'+code).digest('hex');
const recoverNormalize=code=>typeof code==='string'?code.trim().replace(/[-\s]/g,'').toUpperCase():'';
const envelopeKey=secret=>secret+'\0jacare-admin-mfa-v1';
export const adminSecurityDefault=()=>({enabled:false,version:''});
export const securityStatus=state=>({enabled:state?.enabled===true,recoveryRemaining:state?.enabled===true?(state.recovery||[]).length:0});
export function beginEnrollment(state,secret,now=Date.now()){
 if(state.enabled)throw Error('La verificación en dos pasos ya está activa.');
 const setupKey=base32Encode(randomBytes(20));
 const codes=Array.from({length:8},()=>randomBytes(12).toString('hex').toUpperCase().match(/.{4}/g).join('-'));
 const id=randomUUID();state.pending={id,expiresAt:now+10*60*1000,seed:sealIntegrationSecret(setupKey,envelopeKey(secret)),recovery:codes.map(c=>recoveryHash(recoverNormalize(c),secret))};
 return {id,setupKey,recoveryCodes:codes,expiresAt:state.pending.expiresAt};
}
export function finishEnrollment(state,{id,code,saved},secret,now=Date.now()){
 const p=state.pending;
 if(state.enabled||!p||p.id!==id||p.expiresAt<=now)throw Error('La configuración venció. Iníciala de nuevo.');
 if(saved!==true)throw Error('Guarda tus códigos de recuperación antes de activar.');
 const step=verifyStep(openIntegrationSecret(p.seed,envelopeKey(secret)),code,now);
 if(step===null)throw Error('Código de autenticación incorrecto o vencido.');
 Object.assign(state,{enabled:true,version:randomUUID(),seed:p.seed,recovery:p.recovery,lastStep:step});
 delete state.pending;
 return securityStatus(state);
}
export function consumeSecondFactor(state,code,secret,now=Date.now()){
 if(!state.enabled)return false;
 const normalized=recoverNormalize(code);
 if(/^[0-9A-F]{24}$/.test(normalized)){
  const hash=recoveryHash(normalized,secret);
  const i=state.recovery.findIndex(x=>safeEqual(x,hash));
  if(i>=0){state.recovery.splice(i,1);return true;}
  return false;
 }
 const step=verifyStep(openIntegrationSecret(state.seed,envelopeKey(secret)),code,now,state.lastStep??-1);
 if(step===null)return false;
 state.lastStep=step;return true;
}
export function disableMfa(state,code,secret,now=Date.now()){
 if(!state.enabled||!consumeSecondFactor(state,code,secret,now))throw Error('Código de autenticación o recuperación incorrecto.');
 for(const k of Object.keys(state))delete state[k];
 Object.assign(state,adminSecurityDefault(),{version:randomUUID()});
 return securityStatus(state);
}
