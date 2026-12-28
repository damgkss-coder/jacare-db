import { normalizeRenewability } from './renewability.mjs';
import {isAdmin} from './scope.mjs';
import {ADMIN_ID} from './users.mjs';
import {units,decimal} from './ledger.mjs';
import {createHmac,randomUUID} from 'node:crypto';
import {seal,unseal} from './accounts.mjs';
import {providerWalletPolicyAllowsDebit} from './provider-charge-policy.mjs';

export const RESELLER_SALES_PATH='/api/reseller-sales';
const uuidPattern='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const validId=new RegExp('^'+uuidPattern+'$','i');
const itemPath=new RegExp('^'+RESELLER_SALES_PATH+'/('+uuidPattern+')$','i');
const secretPath=new RegExp('^'+RESELLER_SALES_PATH+'/('+uuidPattern+')/secret$','i');
export const resellerSalePathId=path=>itemPath.exec(path)?.[1].toLowerCase()||null;
export const resellerSaleSecretPathId=path=>secretPath.exec(path)?.[1].toLowerCase()||null;
const own=(obj,key)=>Object.hasOwn(obj,key);
class SaleError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
const invalid=(message='Datos de la venta no válidos.')=>{throw new SaleError(400,message);};
const forbidden=()=>{throw new SaleError(403,'Esta acción solo la puede hacer el administrador.');};
const missing=()=>{throw new SaleError(404,'Venta de revendedor no encontrada.');};
const conflict=(message)=>{throw new SaleError(409,message);};
function fields(body,allowed){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!allowed.includes(k)))invalid();
}
function cents(value,label,{optional=false,zero=false}={}){
  if(optional&&(value===undefined||value===null||value===''))return null;
  const m=(typeof value==='number'||typeof value==='string')&&/^(0|[1-9][0-9]{0,6})(?:[.,]([0-9]{1,2}))?$/.exec(String(value).trim());
  if(!m)invalid(label+': usa un importe en Bs con hasta dos decimales.');
  const amount=100*Number(m[1])+Number((m[2]||'').padEnd(2,'0'));
  if(!zero&&amount===0)invalid(label+': debe ser mayor que cero.');
  return amount;
}
const quoteFields=['supplierAmount','supplierCurrency','supplierRate'];
const hasQuote=body=>quoteFields.some(k=>own(body,k));
const empty=value=>value==null||value==='';
const toDecimal=micros=>micros==null?null:micros/1_000_000;
function supplierMicros(value,label){
  const m=(typeof value==='number'||typeof value==='string')&&/^(0|[1-9][0-9]{0,6})(?:[.,]([0-9]{1,6}))?$/.exec(String(value).trim());
  if(!m)invalid(label+': indica un importe con hasta seis decimales.');
  return BigInt(m[1])*1_000_000n+BigInt((m[2]||'').padEnd(6,'0'));
}
function supplierQuotation(body){
  const currency=body.supplierCurrency;
  if(!['BOB','USD','USDT'].includes(currency))invalid('Elige BOB, USD o USDT como moneda de compra.');
  const amount=supplierMicros(body.supplierAmount,'Monto de compra');
  let rate=null,price;
  if(currency==='BOB'){
    if(!empty(body.supplierRate))invalid('Una compra en bolivianos no usa tipo de cambio.');
    price=(amount+5_000n)/10_000n;
  }else{
    rate=supplierMicros(body.supplierRate,'Tipo de cambio en Bs');
    if(rate===0n)invalid('El tipo de cambio debe ser mayor que cero.');
    // amount y rate están en millonésimas. Redondear una sola vez a centavos.
    price=(amount*rate+5_000_000_000n)/10_000_000_000n;
  }
  if(price>999_999_999n)invalid('El costo en bolivianos es demasiado alto.');
  return {supplierCostCents:Number(price),supplierQuote:{currency,amountMicros:Number(amount),rateMicros:rate===null?null:Number(rate)}};
}
function sameQuote(a,b){
  if(!a||!b)return !a&&!b;
  return a.currency===b.currency&&a.amountMicros===b.amountMicros&&a.rateMicros===b.rateMicros;
}
function supplierCostEdit(s,body){
  const existing=s.supplierQuote??null;
  let next={supplierCostCents:s.supplierCostCents,supplierQuote:existing};
  if(hasQuote(body)){
    if(own(body,'supplierCostBs'))invalid('Envía el monto y moneda de compra, o el costo directo en Bs, no los dos.');
    next=supplierQuotation(body);
  }else if(own(body,'supplierCostBs')){
    const supplierCostCents=cents(body.supplierCostBs,'Costo proveedor',{optional:true,zero:true});
    next={supplierCostCents,supplierQuote:supplierCostCents===s.supplierCostCents?existing:null};
  }
  const unchanged=s.supplierCostCents===next.supplierCostCents&&sameQuote(existing,next.supplierQuote);
  if(!unchanged&&s.supplierSettlement)conflict('El costo ya quedó conciliado con el distribuidor.');
  if(!unchanged&&s.accountId&&s.supplierCostCents!==null)
    invalid('El costo viene de la ficha de Central y no se puede editar desde esta venta.');
  return {...next,unchanged};
}
function saleDate(date){
  if(typeof date!=='string'||!/^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(date))invalid('Indica una fecha válida.');
  const value=new Date(date+'T00:00:00.000Z');
  if(!Number.isFinite(value.getTime())||value.toISOString().slice(0,10)!==date)invalid('Indica una fecha válida.');
  return date;
}
const toBs=amount=>amount===null?null:amount/100;

const isActiveSaleProvider=p=>!!p&&p.archived!==true&&!!p.id&&!!p.name;
export function eligibleSupplierWallet(state,p){
  const wallet=isActiveSaleProvider(p)&&p.paymentMode==='prepago'&&p.walletId&&p.walletId!=='loan-petty'?
    (state.wallets||[]).find(w=>w.id===p.walletId&&w.providerId===p.id&&!w.archived&&!w.migratedTo&&
      ['BOB','USDT','PEN'].includes(w.currency))||null:null;
  return wallet&&providerWalletPolicyAllowsDebit(state.providers,p,wallet.currency)?wallet:null;
}
function supplierSettlementView(s){
  return s?{mode:s.mode,amount:toDecimal(s.amountMicros),currency:s.currency,walletId:s.walletId,postedAt:s.postedAt}:null;
}
function providerAttribution(s,context){
  const hasSnapshot=own(s,'providerId')||own(s,'providerName');
  const account=!hasSnapshot&&s.accountId?context?.accountsById.get(s.accountId):null;
  const source=hasSnapshot?s:account;
  const providerId=source?.providerId||'';
  return {providerId,providerName:source?.providerName||context?.providersById.get(providerId)?.name||''};
}
function providerContext({providers,accounts}){
  return {providers,providersById:new Map(providers.map(p=>[p.id,p])),accountsById:new Map(accounts.map(a=>[a.id,a]))};
}
async function viewOneSale(store,s,admin){
  // No se consulta la ficha de Central para un vendedor, ni se devuelven sus datos.
  const needsAccount=s.accountId&&!own(s,'providerId')&&!own(s,'providerName');
  const context=admin&&(needsAccount||(s.providerId&&!s.providerName))?
    providerContext(await store.readResellerSaleSuppliers(needsAccount?[s.accountId]:[])):undefined;
  return resellerSaleView(s,admin,context);
}
export function resellerSaleView(s,admin,context){
  return {
    id:s.id,resellerId:s.resellerId,resellerName:s.resellerName,product:s.product,date:s.date,
    wholesaleBs:toBs(s.wholesaleCents),retailBs:toBs(s.retailCents),
    resellerMarginBs:s.retailCents===null?null:toBs(s.retailCents-s.wholesaleCents),
    status:s.status,createdAt:s.createdAt,confirmedAt:s.confirmedAt,
    manual:s.manual===true,
    ...(s.manual?{
      clientName:s.clientName,clientPhone:s.clientPhone,serviceType:s.serviceType,
      durationDays:s.durationDays,expiresAt:s.expiresAt,renewability:s.renewability??'unknown',accountEmail:s.accountEmail,hasPassword:s.hasPassword===true||!!s.sealed,
      editVersion:s.sellerEditVersion??0,editedAt:s.sellerEditedAt??null,
      ...(s.clientId?{clientId:s.clientId}:{}),
    }:{}),
    ...(admin?{
      ...(s.accountId?{accountId:s.accountId,accountLabel:s.accountLabel}:{}),
      ...providerAttribution(s,context),
      ...(s.accountArchived===true?{accountArchived:true}:{}),
      supplierCostBs:toBs(s.supplierCostCents),
      supplierSettlement:supplierSettlementView(s.supplierSettlement),
      supplierSettlementSuggested:s.supplierSettlementSuggested===true,
      sellerReviewRequired:s.sellerReviewRequired===true,
      supplierAmount:toDecimal(s.supplierQuote?.amountMicros),
      supplierCurrency:s.supplierQuote?.currency??null,
      supplierRate:toDecimal(s.supplierQuote?.rateMicros),
      centralSaleBs:toBs(s.centralSaleCents??null),
      adminMarginBs:s.supplierCostCents===null?null:toBs((s.centralSaleCents??s.wholesaleCents)-s.supplierCostCents),
    }:{}),
  };
}
export function isActiveReseller(user){return !!user&&user.role==='seller'&&user.active!==false;}
export function resellerSaleInput(body,actor){
  const admin=isAdmin(actor);
  fields(body,['id','resellerId','product','date','wholesaleBs','retailBs','supplierCostBs']);
  if(!admin&&(own(body,'supplierCostBs')||(own(body,'resellerId')&&body.resellerId!==actor.id)))forbidden();
  if(typeof body.id!=='string'||!validId.test(body.id))invalid('No se pudo identificar el formulario. Vuelve a abrirlo.');
  const product=typeof body.product==='string'&&body.product.trim();
  if(!product||product.length>160||/[\p{Cc}\p{Cf}]/u.test(product))invalid('Indica un producto de hasta 160 caracteres.');
  const resellerId=admin?body.resellerId:actor.id;
  if(typeof resellerId!=='string'||!resellerId||resellerId.length>80)invalid('Selecciona un revendedor activo.');
  return {
    id:body.id.toLowerCase(),resellerId,product,date:saleDate(body.date),
    wholesaleCents:cents(body.wholesaleBs,'Monto para Central'),
    retailCents:cents(body.retailBs,'Precio al cliente',{optional:admin}),
    supplierCostCents:admin?cents(body.supplierCostBs,'Costo proveedor',{optional:true,zero:true}):null,
  };
}
const manualFields=['id','product','clientId','clientName','clientPhone','serviceType','date','wholesaleBs','retailBs',
  'durationDays','expiresAt','accountEmail','accountPassword','renewability'];
const manualPayload=b=>b&&(typeof b==='object')&&manualFields.slice(2).some(k=>!['date','wholesaleBs','retailBs'].includes(k)&&own(b,k));
function manualText(value,max,label,{optional=false}={}){
  if(optional&&(value==null||value===''))return '';
  const val=typeof value==='string'?value.trim():'';
  if(!val||val.length>max||/[\p{Cc}\p{Cf}]/u.test(val))invalid(label+' no válido.');
  return val;
}
function manualExpiry(date,override){
  if(!override)return '';
  const expiresAt=saleDate(override);
  if(expiresAt<date)invalid('El vencimiento no puede ser anterior a la venta.');
  return expiresAt;
}
function manualSaleInput(body,actor,secret){
  if(!isActiveReseller(actor))forbidden();
  fields(body,manualFields);
  if(typeof body.id!=='string'||!validId.test(body.id))invalid('No se pudo identificar el formulario. Vuelve a abrirlo.');
  const id=body.id.toLowerCase(),date=saleDate(body.date);
  const expiryInput=manualText(body.expiresAt,10,'Vencimiento',{optional:true});
  const clientId=manualText(body.clientId,100,'Cliente',{optional:true});
  if(clientId&&!/^[a-zA-Z0-9_-]+$/.test(clientId))invalid('Cliente no válido.');
  const clientName=manualText(body.clientName,150,'Nombre del cliente',{optional:!!clientId});
  const clientPhone=manualText(body.clientPhone,20,'WhatsApp',{optional:true});
  if(clientPhone&&!/^\+[1-9][0-9]{6,14}$/.test(clientPhone))invalid('Usa WhatsApp con + y código de país.');
  const accountEmail=manualText(body.accountEmail,254,'Correo de acceso',{optional:true});
  if(accountEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountEmail))invalid('Correo de acceso no válido.');
  const password=body.accountPassword??'';
  if(typeof password!=='string'||password.length>500||password.includes('\0'))invalid('Contraseña de acceso no válida.');
  const duration=body.durationDays==null||body.durationDays===''?null:String(body.durationDays);
  if(duration!==null&&(!/^[1-9][0-9]{0,3}$/.test(duration)||Number(duration)>3650))invalid('Registra entre 1 y 3650 días.');
  const durationDays=duration===null?null:Number(duration);
  let renewability;
  try{renewability=normalizeRenewability(body.renewability);}catch(e){invalid(e.message);}
  const record={
    id,resellerId:actor.id,product:manualText(body.product,160,'Producto'),manual:true,clientId,clientName,clientPhone,
    serviceType:manualText(body.serviceType,150,'Tipo de servicio'),date,
    wholesaleCents:cents(body.wholesaleBs,'Costo del revendedor',{zero:true}),retailCents:cents(body.retailBs,'Precio cobrado'),
    supplierCostCents:null,durationDays,expiresAt:manualExpiry(date,expiryInput),accountEmail,
    ...(renewability!=='unknown'?{renewability}:{}),
  };
  // Una huella con clave permite comparar un reintento sin duplicar datos personales ni guardar
  // la contraseña en original. Se sella con un contexto separado de las cuentas inventariadas.
  const fingerprint=createHmac('sha256',secret).update('jacare-reseller-manual-v1\0'+JSON.stringify([record,password])).digest('hex');
  const credentialId='reseller-sale:'+id;
  return {record,original:{fingerprint},sealed:password?seal({password},secret,credentialId):null};
}
// La corrección de una venta manual nunca modifica el vínculo, su huella de creación,
 // la liquidación del distribuidor ni el libro de Capital. Solo corrige lo declarado por el vendedor.
const sellerEditableFields=manualFields.filter(k=>!['id','clientId','accountPassword'].includes(k));
export function editManualResellerSale(s,actor,body,now,secret){
  if(!isActiveReseller(actor))forbidden();
  if(!s||s.resellerId!==actor.id)missing();
  if(!s.manual||s.accountId||s.retailCents==null)conflict('Esta venta histórica requiere una revisión de administración.');
  fields(body,['edit','expectedEditVersion','accountPassword','clearPassword',...sellerEditableFields]);
  if(body.edit!==true||!Number.isSafeInteger(body.expectedEditVersion)||body.expectedEditVersion<0)invalid('Abre nuevamente el formulario de edición.');
  if(own(body,'clearPassword')&&typeof body.clearPassword!=='boolean')invalid('La opción de contraseña no es válida.');
  if(body.clearPassword&&body.accountPassword)invalid('Elige conservar, reemplazar o eliminar la contraseña.');
  const current={
    product:s.product,clientName:s.clientName,clientPhone:s.clientPhone||'',serviceType:s.serviceType,date:s.date,
    wholesaleBs:toBs(s.wholesaleCents),retailBs:toBs(s.retailCents),durationDays:s.durationDays??null,
    expiresAt:s.expiresAt||'',accountEmail:s.accountEmail||'',renewability:s.renewability??'unknown',
  };
  const input={...current,...Object.fromEntries(sellerEditableFields.filter(k=>own(body,k)).map(k=>[k,body[k]]))};
  // Se reutiliza exactamente la validación de una venta nueva, pero no su huella ni su costo administrativo.
  const {record}=manualSaleInput({id:s.id,...input,accountPassword:own(body,'accountPassword')?body.accountPassword: ''},actor,secret);
  const {product,clientName,clientPhone,serviceType,date,wholesaleCents,retailCents,durationDays,expiresAt,accountEmail}=record;
  const changes={product,clientName,clientPhone,serviceType,date,wholesaleCents,retailCents,durationDays,expiresAt,accountEmail,renewability:record.renewability??'unknown'};
  const keys=Object.keys(changes).filter(k=>(s[k]??(k==='renewability'?'unknown':k==='durationDays'?null:''))!==changes[k]);
  const password=body.accountPassword;
  let passwordChanged=body.clearPassword===true&&!!s.sealed;
  if(typeof password==='string'&&password){
    // Un reintento del mismo reemplazo es idempotente. La clave anterior jamás sale a la vista de edición.
    try{passwordChanged=!s.sealed||unseal({id:'reseller-sale:'+s.id,sealed:s.sealed},secret).password!==password;}catch{passwordChanged=true;}
  }
  if(!keys.length&&!passwordChanged)return s;
  const version=s.sellerEditVersion??0;
  if(body.expectedEditVersion!==version)conflict('Otra edición cambió esta venta. Actualiza la lista antes de volver a editar.');
  const updated={...s,...changes,sellerEditVersion:version+1,sellerEditedAt:now};
  if(keys.includes('clientName')||keys.includes('clientPhone'))updated.clientId='';
  if(passwordChanged){
    if(body.clearPassword){delete updated.sealed;delete updated.hasPassword;}
    else updated.sealed=seal({password},secret,'reseller-sale:'+s.id);
  }
  // Central mantiene sus importes reales y el marcador de liquidación. Un cambio económico,
  // de producto o fecha que afecta una revisión anterior requiere una nueva revisión de Central.
  if(keys.some(k=>['wholesaleCents','retailCents','product','date','serviceType'].includes(k))&&
    (s.supplierSettlement||s.supplierCostCents!=null||s.centralSaleCents!=null||s.status==='confirmed'||s.providerId))
    updated.sellerReviewRequired=true;
  return updated;
}
async function createManualResellerSale(store,body,actor,secret){
  const {record,original,sealed}=manualSaleInput(body,actor,secret);
  if(record.clientId){
    // Si se reintenta la misma venta, responde con la ficha histórica aunque el contacto se haya modificado.
    const old=await store.getResellerSale(record.id);
    if(old)return resendResellerSale(old,{createdBy:actor.id,original});
    const client=await store.getResellerSaleClient(actor.id,record.clientId);
    if(!client)invalid('Cliente guardado no encontrado.');
    record.clientName=manualText(client.name,150,'Nombre del cliente');
    record.clientPhone=client.phone||'';
  }
  return store.createResellerSale({
    ...makeResellerSale(record,actor,actor,new Date().toISOString()),original,supplierSettlementSuggested:true,...(sealed?{sealed}:{}),
  });
}
export function resellerAssignmentInput(body,actor){
  if(!isAdmin(actor))forbidden();
  fields(body,['id','resellerId','accountId','date','wholesaleBs']);
  if(typeof body.id!=='string'||!validId.test(body.id))invalid('No se pudo identificar el formulario. Vuelve a abrirlo.');
  if(typeof body.accountId!=='string'||!/^[a-zA-Z0-9_-]{1,200}$/.test(body.accountId))invalid('Selecciona una cuenta de Central.');
  if(typeof body.resellerId!=='string'||!body.resellerId||body.resellerId.length>80)invalid('Selecciona un revendedor activo.');
  return {id:body.id.toLowerCase(),resellerId:body.resellerId,accountId:body.accountId,date:saleDate(body.date),
    wholesaleCents:cents(body.wholesaleBs,'Monto para Central')};
}
export function isAssignableAccount(a,day){
  return !!a&&a.personal!==true&&(a.ownerId==null||a.ownerId===''||a.ownerId===ADMIN_ID)&&
    a.archived!==true&&a.cancelled!==true&&(!a.expiresAt||a.expiresAt>=day)&&
    typeof a.id==='string'&&/^[a-zA-Z0-9_-]{1,200}$/.test(a.id)&&
    typeof a.product==='string'&&!!a.product.trim();
}
function accountCostCents(account){
  const micro=value=>{try{return units(value);}catch{return null;}};
  let bob=micro(account.costBOB);
  if(bob===null){
    const cost=micro(account.cost),rate=micro(account.rate);
    if(cost===null)return null;
    if(account.currency==='BOB')bob=cost;
    if(account.currency==='USDT'&&rate!==null&&rate>0n)bob=(cost*rate+500000n)/1000000n;
  }
  if(bob===null)return null;
  const cent=(bob+5000n)/10000n;
  return cent>999999999n?null:Number(cent);
}
export function assignableAccountView(a){
  const product=a.product.trim();
  const code=typeof a.code==='string'&&/^P-[A-Z0-9]{1,24}(?:-[0-9]{1,2})?$/.test(a.code)?a.code:a.id;
  const accountType=typeof a.accountType==='string'?a.accountType.trim().slice(0,150):'';
  return {id:a.id,product,label:[product,code,accountType,a.expiresAt?'Vence '+a.expiresAt:''].filter(Boolean).join(' · '),
    supplierCostBs:toBs(accountCostCents(a))};
}
export function makeResellerAssignment(input,account,reseller,actor,day,now){
  if(!isAssignableAccount(account,day))invalid('Esa cuenta no está disponible para asignarla. Actualiza la lista.');
  return {...makeResellerSale({...input,retailCents:null,product:account.product.trim(),
    supplierCostCents:accountCostCents(account)},reseller,actor,now),
    accountLabel:assignableAccountView(account).label,original:{...input},
    ...(account.providerId||account.providerName?{providerId:account.providerId||'',providerName:account.providerName||''}:{})};
}
export const assignedAccountConflict=()=>conflict('Esa cuenta ya fue asignada. Actualiza la lista.');
export function makeResellerSale(input,reseller,actor,now){
  if(!isActiveReseller(reseller))invalid('Selecciona un revendedor activo.');
  return {
    ...input,resellerName:reseller.name,status:input.retailCents===null?'assigned':'reported',
    createdAt:now,confirmedAt:null,createdBy:actor.id,original:{...input},
  };
}
export function resendResellerSale(old,next){
  if(old.createdBy!==next.createdBy||Object.keys(old.original).length!==Object.keys(next.original).length||
     Object.keys(next.original).some(k=>old.original[k]!==next.original[k])){
    conflict('Ese identificador ya se usó para otro registro. Actualiza la lista.');
  }
  return old;
}
export function amendResellerSale(s,actor,body,now,providersById){
  const admin=isAdmin(actor);
  if(!s||(!admin&&s.resellerId!==actor.id))missing();
  if(body&&own(body,'acknowledgeSellerEdit')){
    if(!admin)forbidden();
    fields(body,['acknowledgeSellerEdit']);
    if(!Number.isSafeInteger(body.acknowledgeSellerEdit)||body.acknowledgeSellerEdit!==(s.sellerEditVersion??0))
      conflict('El revendedor hizo otra corrección. Actualiza la lista antes de revisar.');
    return s.sellerReviewRequired?{...s,sellerReviewRequired:false}:s;
  }
  if(body&&own(body,'accountArchived')){
    if(!admin)forbidden();
    fields(body,['accountArchived']);
    if(typeof body.accountArchived!=='boolean')invalid('Estado de archivo inválido.');
    if(!s.manual||s.accountId||s.retailCents==null)invalid('Esta cuenta debe archivarse desde su ficha de Central.');
    if(body.accountArchived&&(!s.expiresAt||s.expiresAt>=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now))))invalid('Solo se pueden archivar cuentas vencidas.');
    return !!s.accountArchived===body.accountArchived?s:{...s,accountArchived:body.accountArchived};
  }
  if(body&&(own(body,'providerId')||own(body,'centralSaleBs')||hasQuote(body)||(own(body,'supplierCostBs')&&!own(body,'status')))){
    if(!admin)forbidden();
    fields(body,['supplierCostBs','providerId','centralSaleBs',...quoteFields]);
    const {supplierCostCents,supplierQuote,unchanged}=supplierCostEdit(s,body);
    const centralSaleCents=own(body,'centralSaleBs')?cents(body.centralSaleBs,'Cobro de Central',{optional:true,zero:true}):(s.centralSaleCents??null);
    let provider={};
    if(own(body,'providerId')){
      if(typeof body.providerId!=='string'||body.providerId.length>150)invalid('El distribuidor no es válido.');
      const providerId=body.providerId.trim(),match=providersById?.get(providerId);
      if(s.supplierSettlement){
        if(providerId!==s.providerId)conflict('El distribuidor ya quedó conciliado con esta venta.');
      }else{
        if(providerId&&providerId!==s.providerId&&!isActiveSaleProvider(match))invalid('Elige un distribuidor activo.');
        provider={providerId,providerName:match?.name||((providerId&&providerId===s.providerId)?s.providerName||'':'')};
      }
    }
    return unchanged&&centralSaleCents===(s.centralSaleCents??null)&&Object.keys(provider).every(k=>provider[k]===s[k])?
      s:{...s,supplierCostCents,supplierQuote,centralSaleCents,...provider};
  }
  if(body?.status==='confirmed'){
    if(!admin)forbidden();
    fields(body,['status','supplierCostBs']);
    const {supplierCostCents,supplierQuote,unchanged}=supplierCostEdit(s,body);
    if(s.status==='confirmed'){
      if(!unchanged)conflict('El cobro ya fue confirmado con otros importes.');
      return s;
    }
    if(s.status!=='reported')conflict('Primero registra el precio de venta al cliente.');
    return {...s,supplierCostCents,supplierQuote,status:'confirmed',confirmedAt:now,confirmedBy:actor.id};
  }
  fields(body,['retailBs','date']);
  const retailCents=cents(body.retailBs,'Precio al cliente'),date=own(body,'date')?saleDate(body.date):s.date;
  if(s.status!=='assigned'){
    if(retailCents===s.retailCents&&date===s.date)return s;
    conflict('El precio de esta venta ya fue registrado. No se cambió nada.');
  }
  return {...s,retailCents,date,status:'reported',reportedAt:now,reportedBy:actor.id};
}

export function settleResellerSupplier(s,state,actor,body,postedAt){
  if(!isAdmin(actor))forbidden();
  if(!s)missing();
  const {settlementAction:mode,walletAmount,...edit}=body;
  if(mode!=='debit'&&mode!=='already_reflected')invalid('Selecciona cómo quedó pagado el distribuidor.');
  fields(edit,['providerId','supplierCostBs','centralSaleBs',...quoteFields]);
  const hasWalletAmount=!empty(walletAmount);
  if(mode==='already_reflected'&&hasWalletAmount)invalid('No indiques un débito si el pago ya está reflejado.');
  const providersById=new Map((state.providers||[]).map(p=>[p.id,p]));
  let sale=Object.keys(edit).length?amendResellerSale(s,actor,edit,postedAt,providersById):s;
  // El marcador conserva la liquidación incluso si se archiva el libro o cambia la billetera.
  const previous=s.supplierSettlement;
  if(previous){
    if(previous.mode!==mode||(hasWalletAmount&&supplierMicros(walletAmount,'Débito real')!==BigInt(previous.amountMicros)))
      conflict('El pago de esta venta ya quedó registrado y no se puede repetir ni cambiar.');
    return {sale,journal:null};
  }
  const account=!own(sale,'providerId')&&!own(sale,'providerName')&&sale.accountId?
    (state.accounts||[]).find(a=>a.id===sale.accountId):null;
  const id=sale.providerId||account?.providerId,provider=providersById.get(id);
  if(!id)invalid('Selecciona el distribuidor de esta compra.');
  if(sale.supplierCostCents==null)invalid('Guarda el monto y la moneda de la compra antes de registrar el pago.');
  const quote=sale.supplierQuote||{currency:'BOB',amountMicros:sale.supplierCostCents*10_000,rateMicros:null};
  const sourceAmount=BigInt(quote.amountMicros);
  const providerName=sale.providerName||account?.providerName||provider?.name||'';
  if(mode==='already_reflected')return {
    sale:{...sale,providerId:id,providerName,supplierSettlement:{mode,amountMicros:Number(sourceAmount),currency:quote.currency,walletId:null,postedAt}},
    journal:null,
  };
  const wallet=eligibleSupplierWallet(state,provider);
  if(!wallet)invalid('El distribuidor necesita una billetera prepaga activa propia en su moneda real.');
  let amount=sourceAmount;
  if(wallet.currency!==quote.currency){
    if(!hasWalletAmount)invalid('Indica el importe real descontado en '+wallet.currency+'; la moneda de compra es '+quote.currency+'.');
    amount=supplierMicros(walletAmount,'Débito real');
  }else if(hasWalletAmount&&supplierMicros(walletAmount,'Débito real')!==amount){
    invalid('El débito debe coincidir con el monto de compra en '+wallet.currency+'.');
  }
  if(amount<=0n)invalid('El débito debe ser mayor que cero.');
  const balance=units(wallet.balance);
  if(amount>balance)conflict('Saldo insuficiente en la billetera del distribuidor. No se guardó ningún cambio.');
  const rate=units(state.settings?.rate);
  if(rate<=0n)invalid('Configura la tasa contable de Central.');
  const amountUSDT=wallet.currency==='USDT'?amount:wallet.currency==='PEN'?(amount===balance?units(wallet.basisUSDT):(units(wallet.basisUSDT)*amount+balance/2n)/balance):(amount*1_000_000n+rate/2n)/rate;
  const operationId=randomUUID(),settlement={mode,amountMicros:Number(amount),currency:wallet.currency,walletId:wallet.id,postedAt,operationId};
  const journal={
    id:operationId,type:'supplier_payment',date:postedAt,idempotencyKey:'reseller-supplier-payment:'+sale.id,
    fingerprint:JSON.stringify({resellerSaleId:sale.id,providerId:id,walletId:wallet.id,amount:decimal(amount)}),
    resellerSaleId:sale.id,providerId:id,rate:decimal(rate),userId:actor.id,userName:actor.name,
    entries:[{walletId:wallet.id,currency:wallet.currency,delta:decimal(-amount),valueUSDT:decimal(-amountUSDT)}],
    profitUSDT:'0.000000',profitBOB:'0.000000',note:'Pago interno a distribuidor vinculado a reventa',
  };
  sale={...sale,providerId:id,providerName,supplierSettlement:settlement};
  wallet.balance=decimal(balance-amount);
  if(wallet.currency==='PEN')wallet.basisUSDT=decimal(units(wallet.basisUSDT)-amountUSDT);
  return {sale,journal};
}

export async function resellerSalesApi({store,me,method,id,secretId,secret,body,send}){
  const admin=isAdmin(me);
  if(!admin&&!isActiveReseller(me))return send(403,{error:'Acceso restringido a revendedores activos.'});
  try{
    if(secretId){
      if(method!=='POST')return send(405,{error:'Método no permitido.'});
      fields(await body(),[]);
      const sale=await store.getResellerSale(secretId);
      if(!sale||(!admin&&sale.resellerId!==me.id)||!sale.manual||!sale.sealed)missing();
      const {password}=unseal({id:'reseller-sale:'+sale.id,sealed:sale.sealed},secret);
      return send(200,{password});
    }
    if(method==='GET'&&!id){
      const [records,users,accounts]=await Promise.all([store.listResellerSales(admin?null:me.id),
        admin?store.listUsers():[],admin?store.listAssignableResellerAccounts():[]]);
      const context=admin?providerContext(await store.readResellerSaleSuppliers(records
        .filter(r=>r.accountId&&!own(r,'providerId')&&!own(r,'providerName')).map(r=>r.accountId))):undefined;
      return send(200,{
        sales:records.map(record=>resellerSaleView(record,admin,context)),
        ...(admin?{resellers:users.filter(isActiveReseller).map(({id,username,name})=>({id,username,displayName:name})),
          eligibleAccounts:accounts.map(assignableAccountView),
          providers:context.providers.filter(isActiveSaleProvider).map(({id,name,walletCurrency})=>({id,name,walletCurrency:walletCurrency??null}))}:{}),
      });
    }
    if(method==='POST'&&!id){
      const payload=await body();
      if(payload&&own(payload,'accountId')){
        const input=resellerAssignmentInput(payload,me);
        const sale=await store.assignResellerSale(input,me,makeResellerAssignment);
        return send(200,{sale:await viewOneSale(store,sale,admin)});
      }
      if(manualPayload(payload)){
        const sale=await createManualResellerSale(store,payload,me,secret);
        return send(200,{sale:await viewOneSale(store,sale,admin)});
      }
      const input=resellerSaleInput(payload,me);
      // Los formularios antiguos pueden repetir una operación ya realizada, pero ya no crearla.
      const stored=await store.getResellerSale(input.id);
      if(!stored){if(!admin)forbidden();invalid('Selecciona una cuenta existente de Central para asignarla.');}
      const sale=resendResellerSale(stored,{createdBy:me.id,original:input});
      return send(200,{sale:await viewOneSale(store,sale,admin)});
    }
    if(method==='PATCH'&&id){
      const input=await body();
      if(input&&own(input,'edit')){
        const sale=await store.changeResellerSale(id,me,s=>editManualResellerSale(s,me,input,new Date().toISOString(),secret));
        return send(200,{sale:await viewOneSale(store,sale,admin)});
      }
      if(input&&own(input,'settlementAction')){
        if(!admin)forbidden();
        const sale=await store.settleResellerSale(id,me,(s,state)=>settleResellerSupplier(s,state,me,input,new Date().toISOString()));
        return send(200,{sale:await viewOneSale(store,sale,admin)});
      }
      const context=admin&&input&&own(input,'providerId')?providerContext(await store.readResellerSaleSuppliers([])):undefined;
      const sale=await store.changeResellerSale(id,me,s=>amendResellerSale(s,me,input,new Date().toISOString(),context?.providersById));
      return send(200,{sale:await viewOneSale(store,sale,admin)});
    }
    return send(405,{error:'Método no permitido.'});
  }catch(e){
    if(!(e instanceof SaleError))throw e;
    return send(e.status,{error:e.message});
  }
}
