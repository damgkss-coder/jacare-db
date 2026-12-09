import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {offerUrl} from './offer-links.mjs';

const MAX_BODY=2_000_000,MAX_ROWS=500;
const clean=(v,n=200)=>String(v??'').trim().slice(0,n);
function publicIPv4(ip){
 const p=ip.split('.').map(Number);if(p.length!==4||p.some(x=>!Number.isInteger(x)||x<0||x>255))return false;
 const [a,b]=p;
 return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===0)||(a===192&&b===168)||(a===198&&(b===18||b===19))||(a===198&&b===51)||(a===203&&b===0));
}
function publicIPv6(ip){
 const x=ip.toLowerCase();
 return /^[23]/.test(x)&&!x.startsWith('2001:db8:');
}
export async function validatePublicApiUrl(value,resolver=lookup){
 let u;try{u=new URL(value);}catch{throw Error('La URL base de la API no es válida.');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)throw Error('Usa una URL HTTPS pública, sin usuario, contraseña, puerto, parámetros ni fragmento.');
 const host=u.hostname.toLowerCase();
 if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||isIP(host))throw Error('La API debe usar un nombre de dominio público, no una dirección local o IP.');
 let addresses;try{addresses=await resolver(host,{all:true,verbatim:true});}catch{throw Error('No se pudo verificar el dominio público de la API.');}
 if(!addresses.length||addresses.some(x=>isIP(x.address)===4?!publicIPv4(x.address):!publicIPv6(x.address)))throw Error('El dominio de la API resuelve a una dirección no pública y fue bloqueado.');
 return u;
}
function getPath(root,path){
 if(!path)return root;
 return String(path).split('.').reduce((v,k)=>v==null?undefined:/^\d+$/.test(k)?v[Number(k)]:v[k],root);
}
function safePath(value,label){
 const path=clean(value,240);
 if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\')||/^[a-z]+:/i.test(path)||/[\r\n]/.test(path))throw Error(label+' debe ser una ruta relativa que empiece con /.');
 return path;
}
function field(value,defaultValue){return clean(value||defaultValue,120);}
export function normalizeGenericProduct(raw,mapping,providerName){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const id=clean(getPath(raw,mapping.id),180),name=clean(getPath(raw,mapping.name),150);
 if(!name)return null;
 const rawPrice=getPath(raw,mapping.price),n=Number(rawPrice);let price=rawPrice!==null&&rawPrice!==undefined&&rawPrice!==''&&Number.isFinite(n)&&n>0&&n<1e9?String(Math.round(n*1e6)/1e6):null;
 const currency= mapping.currencyMode==='field'?clean(getPath(raw,mapping.currency),12).toUpperCase():mapping.currencyMode;
 const validCurrency=['USD','USDT','BOB','CREDIT'].includes(currency)?currency:null;
 if(!validCurrency)price=null;
 const rawStock=getPath(raw,mapping.stock);
 const stockNumber=typeof rawStock==='number'||typeof rawStock==='string'&&/^\d+$/.test(rawStock.trim())?Number(rawStock):null;
 const stock=Number.isInteger(stockNumber)&&stockNumber>=0&&stockNumber<=1e9?String(stockNumber):'';
 const explicit=mapping.available?getPath(raw,mapping.available):undefined;
 const availabilitySignal=explicit===false&&!(Number(stock)>0)?'unavailable':explicit===true&&stock===''?'available':null;
 const link=field=>{if(!field)return '';try{return offerUrl(getPath(raw,field));}catch{return '';}};
 const description=clean(getPath(raw,mapping.description),1800);
 const notes=[id?providerName+' product ID: '+id:providerName+' product ID: not supplied',description?'Description: '+description:''].filter(Boolean).join(' | ');
 const durationDays=mapping.durationDays?getPath(raw,mapping.durationDays):null;
 const duration=Number.isSafeInteger(durationDays)&&durationDays>0&&durationDays<=3650?durationDays:null;
 return {product:name,variant:id?'ID '+id.slice(0,147):'Por confirmar',guarantee:'Por confirmar',duration,unit:duration?'dias':'pendiente',price,currency:validCurrency,priceLabel:price?'':'Precio pendiente o campo no reconocido',stock,seller:providerName,url:link(mapping.sourceUrl),purchaseUrl:link(mapping.purchaseUrl),availabilitySignal,profiles:null,devices:null,sourceId:id,description,notes};
}
export function validateGenericConfig(input){
 const name=clean(input.name,80);if(!name)throw Error('Escribe el nombre del proveedor.');
 const baseUrl=clean(input.baseUrl,500);const productPath=safePath(input.productPath,'Endpoint de productos');
 const balancePath=input.balancePath? safePath(input.balancePath,'Endpoint de saldo'):'';
 const authMode=['query','header','bearer'].includes(input.authMode)?input.authMode:null;
 if(!authMode)throw Error('Selecciona el método de autenticación.');
 const authName=clean(input.authName||'key',80);
 if(!/^[A-Za-z0-9._-]+$/.test(authName))throw Error('El nombre del parámetro o encabezado de autenticación no es válido.');
 const productsPath=clean(input.productsPath||'products',200);
 const saved=input.mapping||{},currencyMode=input.currencyMode??saved.currencyMode;
 const optional=(value)=>{const field=clean(value,120);if(field&&!/^[A-Za-z0-9_.]+$/.test(field))throw Error('Revisa las rutas opcionales del catálogo.');return field||undefined;};
 const mapping={
  id:field(input.mapId??saved.id,'id'),name:field(input.mapName??saved.name,'name'),description:field(input.mapDescription??saved.description,'description'),
  price:field(input.mapPrice??saved.price,'price'),stock:field(input.mapStock??saved.stock,'stock'),
  currencyMode:['USD','USDT','BOB','CREDIT','field'].includes(currencyMode)?currencyMode:'USD',
  currency:field(input.mapCurrency??saved.currency,'currency'),
  ...(optional(input.mapSourceUrl??saved.sourceUrl)?{sourceUrl:optional(input.mapSourceUrl??saved.sourceUrl)}:{}),
  ...(optional(input.mapPurchaseUrl??saved.purchaseUrl)?{purchaseUrl:optional(input.mapPurchaseUrl??saved.purchaseUrl)}:{}),
  ...(optional(input.mapAvailable??saved.available)?{available:optional(input.mapAvailable??saved.available)}:{}),
  ...(optional(input.mapDurationDays??saved.durationDays)?{durationDays:optional(input.mapDurationDays??saved.durationDays)}:{})
 };
 if(!/^[A-Za-z0-9_.]+$/.test(productsPath)||Object.values(mapping).some(v=>!v))throw Error('Revisa las rutas de campos JSON; usa nombres separados por puntos.');
 return {name,baseUrl,productPath,balancePath,authMode,authName,productsPath,mapping};
}
export function createGenericApiClient({settings,apiKey,fetcher=fetch,resolver=lookup}={}){
 if(!settings||!apiKey)throw Error('Falta configuración o clave API.');
 const config=validateGenericConfig(settings),key=String(apiKey).trim();
 async function request(path){
  const base=await validatePublicApiUrl(config.baseUrl,resolver),url=new URL(safePath(path,'Endpoint'),base);
  if(url.origin!==base.origin)throw Error('El endpoint debe pertenecer al dominio base configurado.');
  const headers={Accept:'application/json'}; 
  if(config.authMode==='query')url.searchParams.set(config.authName,key);
  if(config.authMode==='header')headers[config.authName]=key;
  if(config.authMode==='bearer')headers.Authorization='Bearer '+key;
  const response=await fetcher(url,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(15000)});
  const reader=response.body?.getReader();let text='';
  if(reader){let total=0;while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_BODY){await reader.cancel();throw Error('La respuesta de la API supera 2 MB.');}text+=new TextDecoder().decode(value,{stream:true});}}
  else text=await response.text();
  let data;try{data=JSON.parse(text);}catch{throw Object.assign(Error('La API no devolvió JSON válido (HTTP '+response.status+').'),{status:response.status});}
  if(!response.ok)throw Object.assign(Error('La API respondió HTTP '+response.status+'.'),{status:response.status});
  if(data?.success===false||data?.ok===false)throw Error('El proveedor rechazó la consulta.');
  return data;
 }
 return {
  async products(){const payload=await request(config.productPath),rows=getPath(payload,config.productsPath);if(!Array.isArray(rows))throw Error('No se encontró una lista en el campo JSON "'+config.productsPath+'".');return rows.slice(0,MAX_ROWS).map(x=>normalizeGenericProduct(x,config.mapping,config.name)).filter(Boolean);},
  async balance(){if(!config.balancePath)return null;return request(config.balancePath);}
 };
}
