import { offerAvailability } from './offer-availability.mjs';

const LIMIT=6;
const clean=(value,max=200)=>typeof value==='string'?value.trim().slice(0,max):'';
const scalar=(value,max=24)=>typeof value==='number'&&Number.isFinite(value)?value:
  typeof value==='string'&&/^-?\d{1,15}(?:\.\d{1,6})?$/.test(value)?value.slice(0,max):null;
const iso=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/.test(value)?value:null;
const currency=value=>['USD','USDT','BOB','CREDIT','NGN'].includes(value)?value:null;
export function privacyText(value,max){
  return clean(value,max+2048)
    .replace(/https?:\/\/[^\s]+/gi,'[enlace omitido]')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi,'[correo omitido]')
    .replace(/\+\d[\d ().-]{7,20}\d|\b\d{8,15}\b/g,'[número omitido]')
    .replace(/\b(?:AIza[\w-]{20,}|dz_live_[\w-]{12,}|sk-[\w-]{16,}|bearer\s+[\w.-]{12,})\b/gi,'[clave omitida]')
    .replace(/\b(?:contraseña|password|api[ _-]?key|token|(?:clave|c[oó]digo)\s+otp)\s*[:=]\s*[^\s,;]+/giu,'[credencial omitida]').slice(0,max);
}

export function geminiConversation(input){
  if(!Array.isArray(input))return [];
  const turns=input.slice(-LIMIT).filter(t=>t&&['user','model'].includes(t.role))
    .map(t=>({role:t.role,parts:[{text:privacyText(t.text,t.role==='user'?850:1200)}]}))
    .filter(t=>t.parts[0].text);
  // Only completed adjacent user/model pairs precede the current user turn.
  const pairs=[];
  for(let i=0;i+1<turns.length;i++){
    if(turns[i].role==='user'&&turns[i+1].role==='model')pairs.push(turns[i],turns[++i]);
  }
  return pairs;
}

const words=value=>(value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z0-9]+/g)||[])
  .filter(x=>x.length>=3&&!/^(?:los|las|una|uno|del|que|hay|por|para|tiene|precio|dame|cual|cuales|mis|tus|caso|con|sobre|segun|como|sus|hoy|servicio|proveedor|productos|ofertas|stock|disponibilidad)$/.test(x));
const normalized=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

export function geminiBusinessContext({state,report,providers,question,conversation=[],date,now=new Date()}){
  const providerMap=new Map((providers||[]).filter(p=>!p.archived).map(p=>[p.id,p]));
  const freshWords=[...new Set(words(question))];
  const previousWords=[...new Set(conversation.filter(t=>t.role==='user').slice(-2).flatMap(t=>words(t.parts[0].text)))];
  const fitting=value=>{
    const content=normalized(value);
    return freshWords.filter(t=>content.includes(t)).length*4+previousWords.filter(t=>content.includes(t)).length;
  };
  const offers=(state.offers||[]).filter(o=>!o.archived&&providerMap.has(o.providerId));
  const ranked=offers.map(o=>[o,fitting([o.product,o.variant,o.category,providerMap.get(o.providerId).name].join(' '))])
    .sort((a,b)=>b[1]-a[1]||String(b[0].checkedAt||'').localeCompare(String(a[0].checkedAt||'')));
  const matches=ranked.filter(([,score])=>score>0),offerSlice=(matches.length?matches:ranked).slice(0,matches.length?20:8);
  const selected=new Set(offerSlice.map(([o])=>o.providerId));
  const projectedOffers=offerSlice.map(([o])=>{
    const p=providerMap.get(o.providerId),obs=offerAvailability(o,p,p.apiConnection,now);
    const status=({pending:'pendiente',stale:'dato antiguo',out_of_stock:'sin stock',available:'observado por proveedor',unavailable:'no disponible',disconnected:'sin conexión'})[obs.status]||'pendiente';
    return {servicio:privacyText(o.product,150),modalidad:privacyText(o.variant,100),duracion:scalar(o.duration),unidad:clean(o.unit,12),
      precioGuardado:scalar(o.price),moneda:currency(o.currency),fechaPrecio:iso(o.checkedAt),
      disponibilidadExterna:status,fechaComprobada:iso(obs.checkedAt),ultimoDatoExterno:iso(obs.lastObservedAt),
      stockObservado:scalar(obs.stock),precioObservado:scalar(obs.price),monedaObservada:currency(obs.currency),fuenteObservada:obs.source,
      proveedor:privacyText(p.name,80),historial:(o.history||[]).slice(-3).map(h=>({precio:scalar(h.price),moneda:currency(h.currency),fecha:iso(h.date)}))};
  });
  const purchases=(state.inventory||[]).filter(x=>!x.cancelled);
  const recentPurchases=purchases.slice().sort((a,b)=>String(b.purchasedAt||'').localeCompare(String(a.purchasedAt||''))).slice(0,8)
    .map(x=>({servicio:privacyText(x.product,120),proveedor:privacyText(providerMap.get(x.providerId)?.name,80),fecha:iso(x.purchasedAt),costoRegistrado:scalar(x.cost),moneda:currency(x.currency)}));
  const eligible=purchases.filter(b=>validBusinessDate(b.purchasedAt)&&validBusinessDate(b.expiresAt)&&b.purchasedAt<=date&&b.expiresAt>=date);
  return {
    fecha:date,monedaTotales:'USDT',capital:scalar(report.totalUSDT),liquido:scalar(report.liquidUSDT),retenido:scalar(report.retainedUSDT),
    ingresos:scalar(report.incomeUSDT),costo:scalar(report.costUSDT),comisiones:scalar(report.feesUSDT),ganancia:scalar(report.profitUSDT),tasa:scalar(state.settings?.rate),
    ventas:scalar(report.saleCount),resultadoBOB:scalar(report.finance?.netResultBOB),resultadoPendienteBOB:scalar(report.finance?.pendingProfitBOB),
    margenPct:scalar(report.finance?.marginPct),ventasPorMes:(report.months||[]).slice(-6).map(x=>({mes:clean(x.month,7),ingresos:scalar(x.income),rentabilidad:scalar(x.profit)})),
    rentabilidadPorProveedor:(report.providers||[]).slice(0,10).map(x=>({proveedor:privacyText(providerMap.get(x.name)?.name,80),ventas:scalar(x.sales),gananciaUSDT:scalar(x.profitUSDT)})),
    deuda:(state.loans||[]).slice(-20).map(l=>({moneda:currency(l.currency),pendiente:scalar(l.outstanding)})),
    comprasRegistradas:{cantidad:purchases.length,recientes:recentPurchases},
    inventarioPropio:{lotesVigentes:eligible.length,perfilesLibres:eligible.reduce((n,b)=>n+(b.slots||[]).filter(s=>s&&!s.saleId&&!s.reserved).length,0)},
    proveedores:[...providerMap.values()].sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id))||fitting(b.name)-fitting(a.name)).slice(0,18).map(p=>({nombre:privacyText(p.name,80),conexion:clean(p.apiConnection?.status,30)||'pendiente',ultimaConsulta:iso(p.apiConnection?.checkedAt||p.publicScan?.checkedAt),ultimaSincronizacion:iso(p.apiConnection?.lastSyncedAt)})),
    catalogo:{total:offers.length,coincidencias:matches.length,muestra:!matches.length,ofertas:projectedOffers}
  };
}
function validBusinessDate(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);}
