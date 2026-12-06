import {createHash} from 'node:crypto';
// Conector Canboso Buyer API. Solo lectura: no realiza compras ni usa el saldo.
const DEFAULT_BASE_URL = 'https://canboso.com';
const MAX_PRODUCTS = 500;
// Cooldown for the native client, including independent instances for test and sync.
const cooldowns = new Map();
function rateLimit(until){
  return Object.assign(Error('Canboso limitó las consultas temporalmente.'),{status:429,retryAt:until});
}
function retryAt(header,now){
  const v=String(header||'').trim();
  const deadline=/^\d{1,10}$/.test(v)?now+Number(v)*1000:Date.parse(v);
  return Number.isFinite(deadline)&&deadline>now?deadline:now+60000;
}

function clean(value, max=2000) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0,max);
}
function currency(value) {
  const c=String(value||'').trim().toUpperCase();
  return ['USD','USDT','BOB','CREDIT'].includes(c)?c:null;
}
function finitePositive(value) {
  const n=Number(value);
  return Number.isFinite(n)&&n>0&&n<1e9?String(Math.round(n*1e6)/1e6):null;
}
export function normalizeCanbosoProduct(raw={}) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const id=clean(raw._id||raw.product_id||raw.id,180);
  const product=clean(raw.product_name||raw.product_name_raw||raw.name||id,150);
  if(!product)return null;
  const walletCurrency=String(raw.walletCurrency||'').trim().toUpperCase();
  const usdPrice=finitePositive(raw.usdPricing);
  const walletPrice=finitePositive(raw.walletPricing??raw.pricing);
  const sourceCurrency=currency(walletCurrency);
  const price=usdPrice||((sourceCurrency&&walletPrice)?walletPrice:null);
  const priceCurrency=usdPrice?'USD':(price?sourceCurrency:'USD');
  const availableRaw=raw.stats?.available??raw.available;
  const available=typeof availableRaw==='number'||typeof availableRaw==='string'&&/^\d{1,10}$/.test(availableRaw.trim())?Number(availableRaw):null;
  const stock=Number.isInteger(available)&&available>=0&&available<=1e9?String(available):'';
  const description=clean(raw.description||raw.description_raw,1800);
  const notes=[
    id?'Canboso product_id: '+id:'Canboso product_id: no informado',
    description?'Descripción: '+description:'',
    raw.walletPricingText?'Precio de billetera: '+clean(raw.walletPricingText,150):'',
    walletCurrency&&!sourceCurrency?'Moneda original no compatible con el catálogo JACARE: '+walletCurrency:'',
    raw.isSlotProduct?'Producto por slot. Confirmar condiciones antes de vender.':'',
    Array.isArray(raw.slotDurations)&&raw.slotDurations.length?'Duraciones disponibles: '+raw.slotDurations.join(', '):'',
    raw.requiresCustomerEmail?'Requiere email del cliente.':'',
    raw.requiresSlotMonths?'Requiere meses de slot.':'',
    raw.quantityFixed!=null?'Cantidad fija: '+raw.quantityFixed:''
  ].filter(Boolean).join(' | ');
  return {
    product,variant:id?'Canboso ID '+id.slice(0,139):'Producto Canboso',
    guarantee:'Por confirmar',duration:null,unit:'pendiente',
    price,currency:priceCurrency,priceLabel:price?'':'Precio/moneda por confirmar',
    stock,seller:'Canboso',url:'https://canboso.com',
    profiles:null,devices:null,sourceId:id,description,notes
  };
}
export function createCanbosoClient({apiKey,baseUrl=DEFAULT_BASE_URL,fetcher=fetch}={}) {
  const key=String(apiKey||'').trim();
  if(!key)throw Error('Falta CANBOSO_API_KEY en las variables privadas de Render.');
  let base;
  try{base=new URL(baseUrl);}catch{throw Error('CANBOSO_API_BASE_URL no es válida.');}
  if(base.protocol!=='https:'||base.hostname!=='canboso.com'||base.port||base.username||base.password)throw Error('La API base debe ser https://canboso.com por seguridad.');
  const scope=createHash('sha256').update(key).digest('hex');
  async function request(path) {
    const now=Date.now();
    for(const [id,until] of cooldowns)if(until<=now)cooldowns.delete(id);
    const until=Math.max(cooldowns.get(scope)||0,cooldowns.get('source-ip')||0);
    if(until>now)throw rateLimit(until);
    const url=new URL(path,base);
    url.searchParams.set('key',key);
    const response=await fetcher(url,{method:'GET',headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
    if(response.status===429){
      const deadline=retryAt(response.headers.get('retry-after'),Date.now());
      const bucket=/^(?:global|auth|penalty|nginx)_ip$/.test(response.headers.get('x-ratelimit-scope')||'')?'source-ip':scope;
      cooldowns.set(bucket,Math.max(deadline,cooldowns.get(bucket)||0));
      throw rateLimit(deadline);
    }
    let payload;
    try{payload=await response.json();}catch{throw Object.assign(Error('Canboso no devolvió JSON válido.'),{status:response.status});}
    if(!response.ok)throw Object.assign(Error('Canboso respondió HTTP '+response.status+'.'),{status:response.status});
    if(payload?.success===false){
      const code=String(payload.code??payload.errorCode??'').toUpperCase();
      const rejected=['401','403','UNAUTHORIZED','FORBIDDEN','INVALID_API_KEY'].includes(code)||
        /^(?:api )?key invalid\.?$|^invalid (?:api )?key\.?$/i.test(String(payload.message||'').trim());
      throw Object.assign(Error(rejected?'Canboso rechazó la clave API (key invalid).':'Canboso rechazó la consulta.'),{status:rejected?401:422,httpStatus:response.status});
    }
    return {payload,httpStatus:response.status};
  }
  const catalog=async()=>{
    const {payload,httpStatus}=await request('/api/v2/telegram-buyer/products');
    const rows=payload?.products;
    if(!Array.isArray(rows))throw Object.assign(Error('La respuesta de Canboso no contiene la lista products esperada.'),{status:httpStatus});
    const inspected=rows.slice(0,MAX_PRODUCTS),products=inspected.map(normalizeCanbosoProduct).filter(Boolean);
    return {products,diagnostic:{httpStatus,received:rows.length,inspected:inspected.length,mapped:products.length,
      outcome:!rows.length?'empty':!products.length?'unmapped':'mapped'}};
  };
  return {catalog,async products(){return (await catalog()).products;},
    async balance(){return (await request('/api/v2/telegram-buyer/balance')).payload;}};

}

export function canbosoProblem(err){
  if(err?.status===429){
    const retryAt=Number.isFinite(err.retryAt)?new Date(err.retryAt).toISOString():null;
    const wait=retryAt?Math.max(1,Math.ceil((err.retryAt-Date.now())/1000)):null;
    return {error:'Canboso limitó las consultas temporalmente. '+(wait?'Espera '+wait+' s antes de volver a consultar. ':'')+'No se cambió el catálogo.',diagnostic:{httpStatus:429,outcome:'rate_limited',retryAt}};
  }
  const status=err?.status;
  const candidate=err?.httpStatus??status;
  const httpStatus=Number.isInteger(candidate)&&candidate>=100&&candidate<=599?candidate:null;
  const outcome=[401,403].includes(status)?'authentication':httpStatus==null||httpStatus>=500?'connection':'invalid_response';
  const message={authentication:'Canboso rechazó el acceso.',connection:'No se pudo conectar con Canboso.',invalid_response:'Canboso devolvió una respuesta que no pudo interpretarse.'};
  return {error:message[outcome]+' Se conservaron los datos anteriores.',diagnostic:{httpStatus,outcome}};
}
