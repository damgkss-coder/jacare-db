import {isDeepStrictEqual} from 'node:util';
import {comboCents} from '../public/combo-plan.js';

export const COMBO_PLAN_PATH='/api/combo-plans';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const limit=75;
const validKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));
function label(value,size,message){
  if(typeof value!=='string'||!value.trim()||value.trim().length>size||/[\x00-\x1f\x7f]/u.test(value))throw Error(message);
  return value.trim();
}
function amount(value,field,optional=false){
  if(optional&&value==='')return '';
  const n=comboCents(value);
  if(n===null)throw Error('Ingresa '+field+' en Bs, con hasta dos decimales.');
  return (n/100).toFixed(2);
}
const optionalLabel=(value,max,message)=>value===undefined||value===''?'':label(value,max,message);
function normalize(body){
  if(!validKeys(body,['id','version','name','duration','items','finalPrice','targetProfit'])||typeof body.id!=='string'||!uuid.test(body.id)||
    !Number.isSafeInteger(body.version)||body.version<0)throw Error('Plantilla inválida. Recarga el generador.');
  const {id,version}=body;
  const name=label(body.name,100,'Escribe el nombre del combo (máximo 100 caracteres).');
  const duration=label(body.duration,40,'Indica la duración (máximo 40 caracteres).');
  if(!Array.isArray(body.items)||body.items.length<2||body.items.length>10)throw Error('Incluye entre 2 y 10 servicios.');
  const items=body.items.map(row=>{
    if(!validKeys(row,['name','providerId','duration','accountType','cost','standalone']))throw Error('La plantilla solo admite los campos definidos por servicio.');
    const providerId=optionalLabel(row.providerId,150,'Proveedor de plantilla inválido.');
    const duration=optionalLabel(row.duration,40,'Duración del servicio inválida (máx. 40 caracteres).');
    const accountType=optionalLabel(row.accountType,55,'Tipo de cuenta inválido (máx. 55 caracteres).');
    return {name:label(row.name,120,'Indica el nombre de cada servicio.'),
      ...(providerId?{providerId}:{}),...(duration?{duration}:{}),...(accountType?{accountType}:{}),
      cost:amount(row.cost,'el costo'),standalone:amount(row.standalone,'la venta por separado')};
  });
  const finalPrice=amount(body.finalPrice,'el precio del combo');
  if(comboCents(finalPrice)===0)throw Error('El precio del combo debe ser mayor a cero.');
  const targetProfit=amount(body.targetProfit,'la ganancia objetivo',true);
  return {id,version,name,duration,items,finalPrice,targetProfit};
}

export function validateRestoredComboPlans(value){
  if(value===undefined)return;
  if(!Array.isArray(value)||value.length>limit)throw Error('Plantillas de combos inválidas en el respaldo.');
  const ids=new Set();
  for(const plan of value){
    normalize(plan);
    if(plan.version<1||ids.has(plan.id))throw Error('Plantilla repetida o inválida en el respaldo.');
    ids.add(plan.id);
  }
}
export function persistComboPlan(state,body){
  const proposed=normalize(body), plans=state.comboPlans||[], existing=plans.find(x=>x.id===proposed.id);
  const {version,...content}=proposed;
  if(existing){
    // Un reintento del mismo guardado no crea otra plantilla ni incrementa la revisión.
    const {version:previousVersion,...previous}=existing;
    if(previousVersion===version+1&&isDeepStrictEqual(previous,content))return {ok:true,duplicate:true,plan:existing};
    if(previousVersion!==version)throw Error('Este combo cambió en otra pestaña. Recarga el combo antes de editarlo.');
  }else{
    if(version!==0)throw Error('Este combo ya no existe. Abre el generador de nuevo.');
    if(plans.length>=limit)throw Error('Se alcanzó el límite de 75 combos guardados.');
  }
  for(const item of content.items){
    if(item.providerId&&!(state.providers||[]).some(p=>p.id===item.providerId&&!p.archived)&&
      !existing?.items.some(previous=>previous.providerId===item.providerId))
      throw Error('El proveedor de la plantilla no está disponible.');
  }
  const plan={...content,version:version+1};
  state.comboPlans=existing?plans.map(x=>x.id===plan.id?plan:x):[...plans,plan];
  return {ok:true,plan};
}
export async function comboPlanApi({store,actor,method,body,send}){
  if(actor?.role!=='admin')return send(403,{error:'Solo la administración tiene acceso al generador.'});
  if(method==='GET')return send(200,{plans:await store.readComboPlans()});
  if(method==='POST'){
    const input=await body();
    return send(200,await store.change('combos:template',null,state=>persistComboPlan(state,input),actor));
  }
  return send(405,{error:'Método no admitido.'});
}
