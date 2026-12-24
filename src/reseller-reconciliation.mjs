import {randomUUID} from 'node:crypto';
import {applyOperation,decimal,units} from './ledger.mjs';

export const RESELLER_RECONCILE_PATH='/api/resellers/reconcile';
export const RESELLER_RECONCILE_KEY='reseller-recognition:';
export const resellerReconciliationId=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
class ReconcileError extends Error { constructor(status,message){super(message);this.status=status;} }
const reject=(status,message)=>{throw new ReconcileError(status,message);};
const cents=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const bob=n=>decimal(BigInt(n)*10_000n);
function sameAmount(value,c){try{return c!=null&&units(value)===BigInt(c)*10_000n;}catch{return false;}}
const service=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N} ]/gu,' ').replace(/\s+/g,' ').trim();
function similar(a,b){
  const x=service(a),y=service(b);
  return !!x&&!!y&&(x===y||(' '+x+' ').includes(' '+y+' ')||(' '+y+' ').includes(' '+x+' '));
}
const centralSale=o=>o.type==='sale'&&(o.userId||'admin')==='admin';
const usable=o=>centralSale(o)&&!o.pricePending&&o.costEvidence==='confirmed';
const readySale=s=>s&&['reported','confirmed'].includes(s.status)&&Number.isSafeInteger(s.retailCents)&&s.retailCents>0;

export function reconciliationPreview({sale,state,operations,archived=false},id){
  if(!sale)reject(404,'No se encontró la venta de revendedor.');
  const price=cents(sale.centralSaleCents),cost=cents(sale.supplierCostCents);
  const undone=new Set(operations.filter(o=>o.type==='reversal').map(o=>o.reverses));
  const existing=operations.find(o=>o.type==='sale'&&o.resellerRecognition?.resellerSaleId===id);
  const prior=existing||archived;
  const status=existing?(undone.has(existing.id)?'voided':existing.resellerRecognition.mode==='link'?'linked':'recognized'):archived?'voided':'unreconciled';
  const account=sale.accountId?(state.accounts||[]).find(x=>x.id===sale.accountId):null;
  const accountOp=account?.saleId??null;
  const match=o=>(accountOp?o.id===accountOp:similar(sale.product,o.product))&&sameAmount(o.incomeBOB,price);
  const relevant=operations.filter(o=>centralSale(o)&&!undone.has(o.id)&&match(o));
  const candidates=prior||sale.sellerReviewRequired||!readySale(sale)?[]:relevant.filter(o=>usable(o)&&sameAmount(o.costBOB,cost)&&!o.resellerRecognition)
     .slice(0,20).map(o=>({id:o.id,date:o.saleDate||String(o.date).slice(0,10),product:o.product,centralSaleCents:price,supplierCostCents:cost}));
  let blockedReason='';
  const provider=sale.providerId||account?.providerId;
  if(prior)blockedReason=status==='voided'?'El registro anterior se anuló o archivó. No se contabiliza otra vez.':'Esta venta ya está contabilizada.';
  else if(sale.sellerReviewRequired)blockedReason='El revendedor corrigió esta venta. Revisa origen y precios y confirma la revisión antes de contabilizar.';
  else if(!readySale(sale))blockedReason='Todavía no hay una venta al cliente registrada.';
  else if(!(price>0)||cost===null)blockedReason='Completa el precio cobrado por Central y el costo privado de la cuenta.';
  else if(accountOp||relevant.length)blockedReason=candidates.length?'Vincula la venta ya registrada; no vuelvas a sumar su ganancia.':
    'Hay una venta relacionada en Central. Revisa su importe, costo confirmado o anulación antes de continuar.';
  else if(sale.accountId&&!account)blockedReason='No se pudo comprobar el origen de la cuenta asignada.';
  else if(cost===0)blockedReason='El costo cero debe revisarse antes de contabilizar una venta nueva.';
  else if(!(state.providers||[]).some(p=>p.id===provider&&!p.archived))blockedReason='Registra un distribuidor activo en Origen y precios.';
  else if(!(state.wallets||[]).some(w=>w.currency==='BOB'&&!w.archived&&!w.providerId))blockedReason='Falta una cuenta en bolivianos en Central.';
  return {id,status,expectedCentralSaleCents:price,expectedSupplierCostCents:cost,
    canRecognize:!blockedReason,blockedReason,candidates,operationId:existing?.id??null};
}

export function reconcileReseller(snapshot,input,actor,now,businessDate){
  const view=reconciliationPreview(snapshot,input.id);
  if(input.confirmReceived!==true)reject(400,'Confirma que Central ya recibió este cobro.');
  if(view.expectedCentralSaleCents!==input.expectedCentralSaleCents||view.expectedSupplierCostCents!==input.expectedSupplierCostCents)
    reject(409,'El precio o costo cambió. Abre nuevamente la revisión.');
  if(view.status==='linked'&&input.mode==='link'&&view.operationId===input.centralOperationId||view.status==='recognized'&&input.mode==='recognize')
    return {view};
  if(view.status!=='unreconciled')reject(409,view.blockedReason);
  if(!(view.expectedCentralSaleCents>0)||view.expectedSupplierCostCents===null||!readySale(snapshot.sale))reject(409,view.blockedReason);
  const marker={resellerSaleId:input.id,mode:input.mode,at:now,by:actor.id};
  if(input.mode==='link'){
    if(!view.candidates.some(x=>x.id===input.centralOperationId))reject(409,'La venta seleccionada no coincide o ya está vinculada.');
    return {linkedId:input.centralOperationId,marker,view:{...view,status:'linked',canRecognize:false,blockedReason:'Esta venta ya está contabilizada.',candidates:[],operationId:input.centralOperationId}};
  }
  if(!view.canRecognize)reject(409,view.blockedReason);
  if(input.confirmNotPreviouslyRecorded!==true)reject(400,'Confirma que el cobro no está registrado en otra venta de Central.');
  const {state,sale}=snapshot;
  const providerId=sale.providerId||(state.accounts||[]).find(a=>a.id===sale.accountId)?.providerId;
  const w=state.wallets.find(w=>w.currency==='BOB'&&!w.archived&&!w.providerId);
  // Usar el motor existente para validar y calcular la venta histórica; solo se guarda su asiento
  // sin entradas de caja. No se guardan las fichas/clientes que el formulario normal prepara.
  const {operation}=applyOperation({...state,operations:[]},{
    type:'sale',historical:true,saleDate:businessDate,providerId, destinationId:w.id,
    cost:bob(view.expectedSupplierCostCents),costCurrency:'BOB',received:bob(view.expectedCentralSaleCents),
    rate:state.settings.rate,product:sale.product,client:{name:('Revendedor · '+(sale.resellerName||'Sin nombre')).slice(0,100)},serviceType:sale.serviceType||''
  },{id:randomUUID(),idempotencyKey:RESELLER_RECONCILE_KEY+input.id,date:now,businessDate,userId:actor.id,userName:actor.name});
  if(operation.entries.length)throw Error('La contabilización de referencia no puede mover caja.');
  operation.resellerRecognition=marker;
  return {journal:operation,view:{...view,status:'recognized',canRecognize:false,blockedReason:'Esta venta ya está contabilizada.',candidates:[],operationId:operation.id}};
}

const normalizeId=id=>{
  if(typeof id!=='string'||!resellerReconciliationId.test(id))reject(400,'Identificador de venta inválido.');
  return id.toLowerCase();
};
export async function resellerReconciliationApi({store,me,method,id,body,send,today}){
  if(me?.role!=='admin')return send(403,{error:'Esta acción solo la puede hacer el administrador.'});
  try{
    if(method==='GET'){const key=normalizeId(id);return send(200,reconciliationPreview(await store.readReconciliation(key),key));}
    if(method==='POST'){
      const input=await body();
      if(!input||!['link','recognize'].includes(input.mode)||Object.keys(input).some(k=>!['id','mode','centralOperationId','expectedCentralSaleCents','expectedSupplierCostCents','confirmReceived','confirmNotPreviouslyRecorded'].includes(k)))
        reject(400,'Tipo de revisión inválido.');
      const key=normalizeId(input.id);
      if(input.mode==='link')input.centralOperationId=normalizeId(input.centralOperationId);
      return send(200,await store.saveReconciliation(key,me,snapshot=>reconcileReseller(snapshot,{...input,id:key},me,new Date().toISOString(),today())));
    }
    return send(405,{error:'Método no permitido.'});
  }catch(err){
    if(err instanceof ReconcileError)return send(err.status,{error:err.message});
    throw err;
  }
}
