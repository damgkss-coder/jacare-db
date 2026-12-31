import { normalizeRenewability } from './renewability.mjs';
import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {units,decimal} from './ledger.mjs';
const text=(v,max=300)=>{if(typeof v!=='string'||v.length>max)throw Error('Texto de cuenta inválido o demasiado largo.');return v.trim();};
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
// El contexto separa esta clave del uso del secreto como firma de sesión.
function key(secret){return createHash('sha256').update('jacare-account-v1\0'+secret).digest();}
export function seal(value,secret,id){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(secret),iv);cipher.setAAD(Buffer.from(id));
 const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return {v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};
}
export function unseal(a,secret){
 if(!a.sealed)return {password:'',pin:''};
 try{
  const c=a.sealed,d=createDecipheriv('aes-256-gcm',key(secret),Buffer.from(c.iv,'base64'));d.setAAD(Buffer.from(a.id));d.setAuthTag(Buffer.from(c.tag,'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(c.data,'base64')),d.final()]).toString('utf8'));
 }catch{throw Error('No se pudieron leer las credenciales. Comprueba que SESSION_SECRET sea el mismo con el que se guardaron.');}
}
export function publicAccount(a){const {sealed,...safe}=a;return safe;}
// The supplier is operational metadata, independent of the original sale and wallet.
function accountSupplier(state,previous,input){
 if(!Object.hasOwn(input,'providerId')&&!Object.hasOwn(input,'providerName'))return {};
 const id=text(input.providerId??'',150),name=text(input.providerName??'',150);
 if(!id)return {providerId:'',providerName:name};
 const match=(state.providers||[]).find(p=>p.id===id);
 if(name&&name!==match?.name&&!(previous.providerId===id&&name===previous.providerName))throw Error('Elige un proveedor registrado o escribe uno manual, no ambos.');
 if((!match||match.archived)&&previous.providerId!==id)throw Error('El proveedor seleccionado no está disponible.');
 // Keep a name even if the supplier is later removed. Existing legacy links
 // remain editable when the supplier is already archived or missing.
 return {providerId:id,providerName:match?text(match.name,150):previous.providerName||''};
}
const accountKey=(value)=>String(value??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
const duplicatePersonalAccount=(state,values,id)=>!!values.username&&!!values.accountType&&state.accounts.some(other=>
  other.id!==id&&other.personal===true&&!other.archived&&accountKey(other.product)===accountKey(values.product)&&
  accountKey(other.username)===accountKey(values.username)&&accountKey(other.accountType)===accountKey(values.accountType));
export function toggleAccountArchive(state,id){
 const a=state.accounts?.find(a=>a.id===id);
 if(!a)throw Error('Cuenta no encontrada.');
 if(a.personal===true&&a.archived&&duplicatePersonalAccount(state,a,a.id))throw Error('Ya existe una cuenta personal activa con ese servicio, correo y perfil. Edita la ficha existente.');
 a.archived=!a.archived;
}
export function saveAccount(state,b,secret,actor=null){
 state.accounts??=[];
 let a=b.id?state.accounts.find(a=>a.id===b.id):null;
 if(b.id&&!a)throw Error('Cuenta no encontrada.');
 if((b.personal===true||a?.personal===true)&&actor?.role!=='admin')throw Error('Cuenta no disponible.');
 if(a&&b.personal===true&&a.personal!==true)throw Error('No se puede convertir una cuenta comercial en personal.');
 const personal=a?.personal===true||b.personal===true;

 if(!a){if(state.accounts.length>=10000)throw Error('Límite de cuentas alcanzado.');a={id:randomUUID(),code:'P-'+randomBytes(4).toString('hex').toUpperCase(),saleId:'',createdAt:new Date().toISOString(),archived:false,...(actor?.id&&actor.id!=='admin'?{ownerId:actor.id}:{})};}
 if(personal&&(a.saleId||a.inventoryId||a.ownerId&&a.ownerId!=='admin'))throw Error('La ficha personal no puede estar vinculada a una venta, inventario o revendedor.');
 if(a.cancelled)throw Error('La venta vinculada fue anulada. Crea otra cuenta si corresponde.');
 const product=text(b.product),username=text(b.username||''),name=text(b.clientName||''),phone=text(b.phone||'',20);
 if(!product)throw Error('Indica el producto.');
 const accountType=text(b.accountType||'Individual',150);
 const notes=personal?text(b.notes??a.notes??'',1000):'';
 if(personal&&!name)throw Error('Indica quién usa la cuenta.');
 if(personal&&duplicatePersonalAccount(state,{product,username,accountType},a.id))throw Error('Ya existe una cuenta personal activa con ese servicio, correo y perfil. Edita la ficha existente.');

 if(phone&&!/^\+[1-9]\d{6,14}$/.test(phone))throw Error('Escribe WhatsApp con código de país.');
 if(!date(b.purchasedAt)||(b.expiresAt&&(!date(b.expiresAt)||b.expiresAt<b.purchasedAt)))throw Error('Las fechas de compra y vencimiento deben ser coherentes.');
 const renewability=normalizeRenewability(b.renewability??a.renewability);
 const shared=a.comboCostBasis==='total_bob';
 if(shared&&['cost','costBOB','currency','rate'].some(key=>Object.hasOwn(b,key)))throw Error('El costo se guardó para el combo completo, sin desglose por cuenta.');
 const cost=shared?null:units(b.cost),rate=units(shared?a.rate:b.rate),currency=shared?'BOB':b.currency;
 if(rate===0n)throw Error('La tasa debe ser positiva.');
 if(!['BOB','USDT','CREDIT','PEN'].includes(currency))throw Error('Moneda inválida.');
 if(currency==='CREDIT'&&a.currency!=='CREDIT')throw Error('Las cuentas nuevas usan BOB o USDT.');
 const supplier=accountSupplier(state,a,b);
 const old=unseal(a,secret);
 for(const k of ['password','pin'])if(b[k]!=null&&(typeof b[k]!=='string'||b[k].length>(k==='password'?500:40)))throw Error('Credencial demasiado larga.');
 const password=b.clearPassword===true?'':b.password||old.password;
 const pin=b.clearPin===true?'':b.pin||old.pin;
 const keepValuation=!shared&&a.saleId&&a.costBOB!=null&&units(a.cost)===cost&&units(a.rate)===rate&&a.currency===b.currency;
 if(currency==='PEN'&&!keepValuation)throw Error('El costo en soles se establece desde la venta original; no se cambia en esta ficha.');
 const costBOB=shared?null:keepValuation?a.costBOB:currency==='BOB'?decimal(cost):currency==='USDT'?decimal((cost*rate+500000n)/1000000n):a.costBOB;
 Object.assign(a,{product,username,client:{name,phone},purchasedAt:b.purchasedAt,expiresAt:b.expiresAt||'',renewability,cost:shared?null:decimal(cost),currency,rate:decimal(rate),costBOB,accountType,...(personal?{personal:true,notes}:{}),updatedAt:new Date().toISOString(),hasPassword:!!password,hasPin:!!pin,...supplier});
 a.sealed=seal({password,pin},secret,a.id);
 if(!state.accounts.some(x=>x.id===a.id))state.accounts.push(a);
 return {ok:true,id:a.id};
}
export function savePersonalAccounts(state,rows,secret,actor){
 if(actor?.role!=='admin')throw Error('Cuenta no disponible.');
 if(!Array.isArray(rows)||rows.length<1||rows.length>50)throw Error('Registra entre 1 y 50 fichas por lote.');
 // Store.change serializa y revierte el lote entero; las fichas no crean movimientos.
 const working={...state,accounts:structuredClone(state.accounts||[])};
 const ids=[];
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||row.id)throw Error('El lote solo admite fichas nuevas.');
  ids.push(saveAccount(working,{...row,personal:true},secret,actor).id);
 }
 state.accounts=working.accounts;
 return {ok:true,count:ids.length,ids};
}
export function validateAccounts(state){
 if(state.accounts===undefined)return;
 if(!Array.isArray(state.accounts)||state.accounts.length>10000)throw Error('Cuentas inválidas.');
 const ids=new Set(),sales=new Set();
 for(const a of state.accounts){
  if(typeof a.id!=='string'||ids.has(a.id)||!date(a.purchasedAt)||(a.expiresAt&&(!date(a.expiresAt)||a.expiresAt<a.purchasedAt))||!['BOB','USDT','CREDIT','PEN'].includes(a.currency))throw Error('Ficha de cuenta inválida.');
  normalizeRenewability(a.renewability);
  if(a.lastRenewalId!==undefined&&(typeof a.lastRenewalId!=='string'||!a.lastRenewalId||a.lastRenewalId.length>200||a.personal))throw Error('Referencia de renovación inválida.');
  if(a.personal!==undefined&&a.personal!==true)throw Error('Tipo de cuenta inválido.');
  if(a.personal===true){
   if(a.saleId||a.inventoryId||a.comboItem||a.ownerId&&a.ownerId!=='admin')throw Error('Ficha personal vinculada incorrectamente.');
   text(a.notes??'',1000);
  }
  ids.add(a.id);if(a.saleId){
   if(a.comboItem!==undefined&&(!Number.isInteger(a.comboItem)||a.comboItem<1||a.comboItem>10||!text(a.comboName,300)||!date(a.comboDate)))throw Error('Ficha de combo inválida.');
   const link=JSON.stringify([a.saleId,a.comboItem??null]);if(sales.has(link))throw Error('Venta vinculada duplicada.');sales.add(link);
  }
  for(const k of ['product','username','code','accountType'])text(a[k],500);
  for(const k of ['providerId','providerName'])if(a[k]!=null)text(a[k],150);
  if(!a.client||typeof a.client.name!=='string'||typeof a.client.phone!=='string')throw Error('Cliente de cuenta inválido.');
  if(a.comboCostBasis===undefined){units(a.cost);units(a.costBOB);}
  else if(a.comboCostBasis!=='total_bob'||a.historical!==true||!a.saleId||!a.comboItem||a.inventoryId||
          a.currency!=='BOB'||a.cost!==null||a.costBOB!==null)throw Error('Ficha de costo total de combo inválida.');
  if(units(a.rate)===0n)throw Error('Tasa de cuenta inválida.');
  if(a.password!==undefined||a.pin!==undefined)throw Error('El respaldo no debe tener contraseñas de cuentas en texto plano.');
  if(a.sealed){const c=a.sealed;if(c.v!==1||typeof c.iv!=='string'||typeof c.tag!=='string'||typeof c.data!=='string'||c.data.length>5000||Buffer.from(c.iv,'base64').length!==12||Buffer.from(c.tag,'base64').length!==16)throw Error('Credenciales cifradas inválidas.');}
 }
}
