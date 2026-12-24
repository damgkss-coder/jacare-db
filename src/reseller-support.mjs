// Solicitudes de soporte independientes de caja, HQ y catálogo.
import {isAdmin} from './scope.mjs';
import {isActiveReseller} from './reseller-sales.mjs';
export const RESELLER_SUPPORT_PATH='/api/reseller-support';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const keys=['id','saleId','message'];
const isRequest=b=>b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===3&&keys.every(k=>Object.hasOwn(b,k))&&typeof b.id==='string'&&UUID.test(b.id)&&typeof b.saleId==='string'&&UUID.test(b.saleId)&&typeof b.message==='string'&&b.message.trim().length>0&&b.message.trim().length<=2000;
export function supportSaleContext(s){
  return {product:s.product??null,serviceType:s.serviceType??null,date:s.date??null,expiresAt:s.expiresAt??null,
    clientName:s.clientName??null,clientPhone:s.clientPhone??null,accountEmail:s.accountEmail??null,
    accountId:s.accountId??null,accountLabel:s.accountLabel??null,providerName:s.providerName??null};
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
  // No se envía el mensaje de texto libre ni credenciales a Telegram; el dueño lo lee en Central autenticado.
  if(created&&notify){
    let notice='unconfirmed';
    try{await notify(ticket.id);notice='sent';}catch{}
    try{await store.setResellerSupportNotice(ticket.id,notice);}catch{}
    ticket.notice=notice;
  }
  return send(200,{ticket:ticketView(ticket,false),duplicate:!created});
}
