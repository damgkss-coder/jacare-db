// Solicitudes de soporte independientes de caja, HQ y catálogo.
import {isAdmin} from './scope.mjs';
import {isActiveReseller} from './reseller-sales.mjs';
import {privacyText} from './gemini-context.mjs';
export const RESELLER_SUPPORT_PATH='/api/reseller-support';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const keys=['id','saleId','message'];
const isRequest=b=>b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===3&&keys.every(k=>Object.hasOwn(b,k))&&typeof b.id==='string'&&UUID.test(b.id)&&typeof b.saleId==='string'&&UUID.test(b.saleId)&&typeof b.message==='string'&&b.message.trim().length>0&&b.message.trim().length<=2000;
export function supportSaleContext(s){
  return {product:s.product??null,serviceType:s.serviceType??null,date:s.date??null,expiresAt:s.expiresAt??null,
    clientName:s.clientName??null,clientPhone:s.clientPhone??null,accountEmail:s.accountEmail??null,
    accountId:s.accountId??null,accountLabel:s.accountLabel??null,providerId:s.providerId??null,providerName:s.providerName??null};
}
// El contenido libre puede contener contraseñas, códigos o instrucciones. No se copia
// a Telegram ni se envía a un modelo externo: se redacta una descripción orientativa
// a partir de categorías de soporte, sin repetir fragmentos de la entrada.
export function supportProblemSummary(message){
  const m=String(message??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const rules=[
    [/reactiv|reactivar|habilitar de nuevo|activar de nuevo/,'Solicita reactivar la cuenta.'],
    [/(?:cerr[oó]|cerrad[ao]|cierre|se salio|deslogue|cerro sesion|sesion cerrada)/,'Reporta cierre de cuenta o sesión.'],
    [/suspend|bloque|deshabilit|inhabilit/,'Reporta cuenta suspendida o bloqueada.'],
    [/venci|expir|caduc|renov/,'Reporta vencimiento o necesita revisar la renovación.'],
    [/contrase|password|credencial|pin\b|codigo|verificacion/,'Reporta un inconveniente con los datos de acceso o verificación.'],
    [/no (?:abre|entra|puede entrar|puede ingresar|inicia|permite entrar)|inicio de sesion|acceder|acceso|login/,'Reporta un problema para iniciar sesión o acceder al servicio.'],
    [/perfil|pantalla|dispositivo|hogar|familia/,'Reporta un inconveniente con el perfil, pantalla o dispositivo.'],
    [/no reproduce|reproduc|carga|buffer|video|audio/,'Reporta un problema de reproducción o carga.'],
    [/caida|caido|no funciona|fuera de servicio|error|falla/,'Reporta una falla del servicio.'],
    [/cambio.*correo|correo.*cambio|correo incorrecto/,'Solicita revisar el correo de la cuenta.'],
    [/reembolso|devolucion|garantia/,'Solicita revisión de garantía o reembolso.']
  ];
  const matches=rules.filter(([pattern])=>pattern.test(m)).map(([,summary])=>summary);
  return matches.slice(0,2).join(' ')||'Solicita revisar un inconveniente; el detalle completo está en Central.';
}
function noticeLabel(value,max=160){
  // Los campos identificativos, a diferencia del mensaje libre, se comparten con el
  // propietario por solicitud expresa. El correo se valida por separado.
  return privacyText(String(value??'').replace(/[\p{Cc}\p{Cf}]/gu,' '),max).trim()||'No registrado';
}
const noticeEmail=value=>typeof value==='string'&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)&&!/[\p{Cc}\p{Cf}]/u.test(value)?value:'No registrado';
async function notificationProvider(store,context){
  if(context?.providerName)return context.providerName;
  if(!context?.providerId&&!context?.accountId)return null;
  try{
    const {providers,accounts}=await store.readResellerSaleSuppliers(context.accountId?[context.accountId]:[]);
    const account=accounts.find(a=>a.id===context.accountId);
    return (context.providerId?null:account?.providerName)||providers.find(p=>p.id===(context.providerId||account?.providerId))?.name||null;
  }catch{return null;}
}
export async function supportNoticeText(store,ticket){
  const a=ticket.context||{},provider=await notificationProvider(store,a);
  const seller=noticeLabel(ticket.resellerName,100),client=noticeLabel(a.clientName,150),
    service=noticeLabel(a.product),type=a.serviceType?noticeLabel(a.serviceType,150):'';
  return [
    '🐊 Jacaré Central · Nueva solicitud de soporte',
    '',
    'Tu revendedor '+seller+' necesita soporte con la cuenta de '+client+'.',
    'Servicio: '+service+(type?' · '+type:''),
    'Correo de la cuenta: '+noticeEmail(a.accountEmail),
    'Distribuidor: '+noticeLabel(provider,150),
    '',
    'Problema reportado: '+supportProblemSummary(ticket.message),
    '',
    'Referencia: '+ticket.id,
    'Consulta el mensaje original y la ficha en Central.'
  ].join('\n');
}
const ticketView=(t,admin)=>({
  id:t.id,saleId:t.saleId,resellerName:t.resellerName,message:t.message,createdAt:t.createdAt,
  notice:t.notice,context:admin?t.context:Object.fromEntries(['product','serviceType','date','expiresAt','clientName','clientPhone','accountEmail'].map(k=>[k,t.context?.[k]??null]))
});
export async function resellerSupportApi({store,me,method,body,send,notify}){
  const admin=isAdmin(me);
  if(!admin&&!isActiveReseller(me))return send(403,{error:'Acceso restringido.'});
  if(method==='GET'){
    const items=await store.listResellerSupport(admin?null:me.id);
    return send(200,{tickets:items.map(t=>ticketView(t,admin))});
  }
  if(method!=='POST')return send(405,{error:'Método no permitido.'});
  if(admin)return send(403,{error:'Las solicitudes se registran desde el panel del revendedor.'});
  const b=await body();
  if(!isRequest(b))return send(400,{error:'Indica la venta y un mensaje de soporte entre 1 y 2000 caracteres.'});
  const input={id:b.id.toLowerCase(),saleId:b.saleId.toLowerCase(),message:b.message.trim(),
    resellerId:me.id,resellerName:me.name,createdAt:new Date().toISOString(),notice:notify?'pending':'not_configured'};
  const {ticket,created}=await store.createResellerSupport(input);
  if(!ticket)return send(404,{error:'No encontramos una venta propia registrada.'});
  if(ticket.saleId!==input.saleId||ticket.message!==input.message)return send(409,{error:'Esta referencia ya pertenece a otra solicitud.'});
  // Solo el INSERT que ganó puede emitir un aviso. Persistir primero; un timeout no se reenvía a ciegas.
  // El aviso redactado incluye solo los campos autorizados y una categoría del problema.
  // El texto íntegro y las contraseñas permanecen en Central autenticado.
  if(created&&notify){
    let notice='unconfirmed';
    try{await notify(ticket.id,await supportNoticeText(store,ticket));notice='sent';}catch{}
    try{await store.setResellerSupportNotice(ticket.id,notice);}catch{}
    ticket.notice=notice;
  }
  return send(200,{ticket:ticketView(ticket,false),duplicate:!created});
}
