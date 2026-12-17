import {isAdmin} from './scope.mjs';

export const RESELLER_SALES_PATH='/api/reseller-sales';
const uuidPattern='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const validId=new RegExp('^'+uuidPattern+'$','i');
const itemPath=new RegExp('^'+RESELLER_SALES_PATH+'/('+uuidPattern+')$','i');
export const resellerSalePathId=path=>itemPath.exec(path)?.[1].toLowerCase()||null;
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
function saleDate(date){
  if(typeof date!=='string'||!/^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(date))invalid('Indica una fecha válida.');
  const value=new Date(date+'T00:00:00.000Z');
  if(!Number.isFinite(value.getTime())||value.toISOString().slice(0,10)!==date)invalid('Indica una fecha válida.');
  return date;
}
const toBs=amount=>amount===null?null:amount/100;

export function resellerSaleView(s,admin){
  return {
    id:s.id,resellerId:s.resellerId,resellerName:s.resellerName,product:s.product,date:s.date,
    wholesaleBs:toBs(s.wholesaleCents),retailBs:toBs(s.retailCents),
    resellerMarginBs:s.retailCents===null?null:toBs(s.retailCents-s.wholesaleCents),
    status:s.status,createdAt:s.createdAt,confirmedAt:s.confirmedAt,
    ...(admin?{
      supplierCostBs:toBs(s.supplierCostCents),
      adminMarginBs:s.supplierCostCents===null?null:toBs(s.wholesaleCents-s.supplierCostCents),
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
export function makeResellerSale(input,reseller,actor,now){
  if(!isActiveReseller(reseller))invalid('Selecciona un revendedor activo.');
  return {
    ...input,resellerName:reseller.name,status:input.retailCents===null?'assigned':'reported',
    createdAt:now,confirmedAt:null,createdBy:actor.id,original:{...input},
  };
}
export function resendResellerSale(old,next){
  if(old.createdBy!==next.createdBy||Object.keys(next.original).some(k=>old.original[k]!==next.original[k])){
    conflict('Ese identificador ya se usó para otro registro. Actualiza la lista.');
  }
  return old;
}
export function amendResellerSale(s,actor,body,now){
  const admin=isAdmin(actor);
  if(!s||(!admin&&s.resellerId!==actor.id))missing();
  if(body?.status==='confirmed'){
    if(!admin)forbidden();
    fields(body,['status','supplierCostBs']);
    const supplierCostCents=own(body,'supplierCostBs')?cents(body.supplierCostBs,'Costo proveedor',{optional:true,zero:true}):s.supplierCostCents;
    if(s.status==='confirmed'){
      if(supplierCostCents!==s.supplierCostCents)conflict('El cobro ya fue confirmado con otros importes.');
      return s;
    }
    if(s.status!=='reported')conflict('Primero registra el precio de venta al cliente.');
    return {...s,supplierCostCents,status:'confirmed',confirmedAt:now,confirmedBy:actor.id};
  }
  fields(body,['retailBs','date']);
  const retailCents=cents(body.retailBs,'Precio al cliente'),date=own(body,'date')?saleDate(body.date):s.date;
  if(s.status!=='assigned'){
    if(retailCents===s.retailCents&&date===s.date)return s;
    conflict('El precio de esta venta ya fue registrado. No se cambió nada.');
  }
  return {...s,retailCents,date,status:'reported',reportedAt:now,reportedBy:actor.id};
}

export async function resellerSalesApi({store,me,method,id,body,send}){
  const admin=isAdmin(me);
  if(!admin&&!isActiveReseller(me))return send(403,{error:'Acceso restringido a revendedores activos.'});
  try{
    if(method==='GET'&&!id){
      const [records,users]=await Promise.all([store.listResellerSales(admin?null:me.id),admin?store.listUsers():[]]);
      return send(200,{
        sales:records.map(record=>resellerSaleView(record,admin)),
        ...(admin?{resellers:users.filter(isActiveReseller).map(({id,username,name})=>({id,username,displayName:name}))}:{}),
      });
    }
    if(method==='POST'&&!id){
      const input=resellerSaleInput(await body(),me);
      const reseller=admin?await store.getUser(input.resellerId):me;
      const sale=await store.createResellerSale(makeResellerSale(input,reseller,me,new Date().toISOString()));
      return send(200,{sale:resellerSaleView(sale,admin)});
    }
    if(method==='PATCH'&&id){
      const input=await body();
      const sale=await store.changeResellerSale(id,me,s=>amendResellerSale(s,me,input,new Date().toISOString()));
      return send(200,{sale:resellerSaleView(sale,admin)});
    }
    return send(405,{error:'Método no permitido.'});
  }catch(e){
    if(!(e instanceof SaleError))throw e;
    return send(e.status,{error:e.message});
  }
}
