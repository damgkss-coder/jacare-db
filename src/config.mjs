import {mergeOfferLinks} from './offer-links.mjs';
import { CHANNEL } from './importer.mjs';
import {readFileSync} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { units,decimal } from './ledger.mjs';
import { providerChargePolicies } from './provider-charge-policy.mjs';
export const label=(v,max=150)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('Texto requerido o demasiado largo.');return v.trim();};
export function safeURL(value){if(!value)return '';const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)throw Error('Usa una dirección HTTPS sin credenciales.');return u.href;}
const amount=v=>decimal(units(v));
export function configure(s,type,b,actor=null,options={}){
  if(type==='restore-providers'){
    const seed=JSON.parse(readFileSync(new URL('./seed.json',import.meta.url),'utf8'));
    for(const id of ['tecno','tio','discount','gudfy']){
      const original=seed.providers.find(p=>p.id===id);if(!original)continue;
      let p=s.providers.find(p=>p.id===id);
      if(!p){p=structuredClone(original);s.providers.push(p);}
      p.archived=false;
      if(p.paymentMode==='sin_configurar'){p.paymentMode=original.paymentMode;p.walletId=original.walletId;}
      if(p.paymentMode==='prepago'&&!s.wallets.some(w=>w.id===p.walletId)){
        s.wallets.push({id:p.walletId||id,name:p.name,currency:'USDT',balance:'0',providerId:p.id,archived:false});p.walletId||=id;
      }
      const w=s.wallets.find(w=>w.id===p.walletId);if(w&&!w.migratedTo)w.archived=false;
    }return;
  }
  if(type==='client'){
    s.clients??=[];
    const name=label(b.name),phone=String(b.phone||'').trim();
    if(phone&&!/^\+[1-9]\d{6,14}$/.test(phone))throw Error('Usa el teléfono con + y código de país.');
    // Un vendedor solo ve y edita sus propios clientes; el administrador, todos.
    const seller=actor&&actor.role!=='admin',pool=seller?s.clients.filter(c=>c.ownerId===actor.id):s.clients;
    let c=b.id?pool.find(c=>c.id===b.id):pool.find(c=>phone?c.phone===phone:c.name.toLowerCase()===name.toLowerCase());
    if(b.id&&!c)throw Error('Cliente no encontrado.');
    if(!c){if(s.clients.length>=10000)throw Error('Límite de clientes alcanzado.');c={id:randomUUID(),...(actor?.id?{ownerId:actor.id}:{})};s.clients.push(c);}
    Object.assign(c,{name,phone});return;
  }
  if(type==='ai-model'){const model=label(b.model,100);if(!/^gemini-[a-z0-9.-]+$/.test(model)||/(tts|image|live|audio)/.test(model))throw Error('Selecciona un modelo de texto.');s.settings.aiModel=model;return;}
  if(type==='settings'){
    const rate=amount(b.rate);if(units(rate)===0n)throw Error('La tasa debe ser positiva.');
    if(rate!==s.settings.rate)s.settings.rateHistory.push({date:new Date().toISOString(),rate});
    s.settings.rate=rate;return;
  }
  if(type==='wallet'){
    if(s.wallets.length>=100)throw Error('Límite de 100 métodos.');
    const currency=b.currency;if(!['BOB','USDT'].includes(currency))throw Error('Selecciona BOB o USDT.');
    s.wallets.push({id:randomUUID(),name:label(b.name),currency,balance:'0',archived:false});return;
  }
  if(type==='provider'){
    let p=s.providers.find(p=>p.id===b.id);
    if(!p){if(s.providers.length>=100)throw Error('Límite de 100 proveedores.');p={id:randomUUID(),archived:false};s.providers.push(p);}
    const mode=b.paymentMode;if(!['prepago','directo_binance','directo_bob','sin_configurar'].includes(mode))throw Error('Regla de pago inválida.');
    const oldUrl=p.url,oldLoginRequired=p.loginRequired;
    p.name=label(b.name);p.url=safeURL(b.url);p.loginRequired=Boolean(b.loginRequired);
    const channel=String(b.telegramChannel||'').trim().replace(/^https?:\/\/t\.me\/(s\/)?/i,'').replace(/^@/,'').replace(/\/.*$/,'');
    if(channel&&!CHANNEL.test(channel))throw Error('Canal de Telegram inválido: escribe solo el nombre público del canal (5 a 32 letras, números o guion bajo).');
    p.telegramChannel=channel;
    const pct=amount(b.commissionPct||'0');if(units(pct)>=units('100'))throw Error('Comisión fuera de rango.');
    p.commissionPct=pct;p.commissionKnown=Boolean(b.commissionKnown);
    p.paymentMode=mode;
    const verified=providerChargePolicies(s.providers).get(p.id);
    if(mode==='directo_bob'&&verified?.mode!=='direct')throw Error('Revisa la regla confirmada o la identidad duplicada del distribuidor antes de cambiar el pago a Bs.');
    if(mode!=='directo_bob'&&verified?.mode==='direct')throw Error('Este distribuidor está confirmado como pago directo en Bs por compra.');
    if(mode==='prepago'){
      let w=s.wallets.find(w=>w.providerId===p.id&&!w.archived);
      if(!w){w={id:randomUUID(),name:p.name,currency:verified?.currency==='PEN'?'PEN':['BOB','USDT'].includes(b.currency)?b.currency:'USDT',...(verified?.currency==='PEN'?{basisUSDT:'0'}:{}),providerId:p.id,balance:'0',archived:false};s.wallets.push(w);}
      w.name=p.name;p.walletId=w.id;
    }else if(mode==='directo_binance'){
      const w=s.wallets.find(w=>w.id===b.walletId&&w.id!=='loan-petty'&&w.currency==='USDT'&&!w.archived);
      if(!w)throw Error('Selecciona una billetera USDT para el pago directo.');p.walletId=w.id;
    }else p.walletId='';
    if(!p.scan||(p.scan.status==='public'&&!p.scan.candidates?.length&&(p.url!==oldUrl||p.loginRequired!==oldLoginRequired)))p.scan={status:'manual',message:'Requiere revisión manual. No hay sesión autenticada.'};
    if(p.url!==oldUrl||p.loginRequired!==oldLoginRequired)delete p.publicScan;
    return;
  }
  if(type==='offer'){
    const existing=s.offers.find(o=>o.id===b.id);
    const o=existing||{id:randomUUID(),history:[],archived:false};
    const supplier=s.providers.find(p=>p.id===b.providerId&&!p.archived);if(!supplier)throw Error('Proveedor no disponible.');
    const links=mergeOfferLinks(existing?.providerId===b.providerId?existing:null,b,supplier.url,{imported:options.importedOffer===true});
    if(!existing&&s.offers.length>=5000)throw Error('Límite de 5000 opciones.');
    const currency=b.currency;if(!['BOB','USDT','USD','CREDIT','PEN'].includes(currency))throw Error('Moneda inválida.');
    const price=b.price===''||b.price==null?null:amount(b.price);
    if(price!==null&&units(price)===0n)throw Error('El precio debe ser positivo o quedar pendiente.');
    const nullableInt=v=>{if(v===''||v==null)return null;if(!/^\d{1,6}$/.test(String(v)))throw Error('Cantidad inválida.');return Number(v);};
    const duration=nullableInt(b.duration);if(!['dias','meses','unico','pendiente'].includes(b.unit))throw Error('Plazo inválido.');
    if(['dias','meses'].includes(b.unit)&&!duration)throw Error('Indica la duración.');
    const stock=b.stock===''||b.stock==null?null:Number(b.stock);
    if(stock!==null&&(!/^\d{1,10}$/.test(String(b.stock))||stock>1e9))throw Error('Stock inválido.');
    Object.assign(o,{providerId:b.providerId,product:label(b.product),variant:label(b.variant||'Por confirmar'),guarantee:label(b.guarantee||'Por confirmar'),category:label(b.category||'Otros'),duration,unit:b.unit,price,currency,profiles:nullableInt(b.profiles),devices:nullableInt(b.devices),stock,seller:String(b.seller||'').slice(0,150),...links,notes:String(b.notes||'').slice(0,2000),checkedAt:new Date().toISOString()});
    if(b.sourceId!=null)o.sourceId=String(b.sourceId).trim().slice(0,180);
    if(b.description!=null)o.description=String(b.description).trim().slice(0,1800);
    if(!existing)s.offers.push(o);
    o.history.push({price,currency,stock:o.stock,date:o.checkedAt,url:o.url,purchaseUrl:o.purchaseUrl});if(o.history.length>100)o.history.shift();return;
  }
  if(type==='archive'){
    if(!['wallets','providers','offers'].includes(b.collection))throw Error('Colección inválida.');
    const row=s[b.collection].find(x=>x.id===b.id);if(!row)throw Error('Registro no encontrado.');
    if(b.collection==='wallets'&&(units(row.balance)!==0n||s.providers.some(p=>!p.archived&&p.walletId===row.id)))throw Error('Vacía el saldo y desvincula el proveedor antes de archivar.');
    if(row.migratedTo)throw Error('El saldo antiguo fue reemplazado por una cuenta de dinero y no se puede reactivar.');row.archived=!row.archived;return;
  }
  throw Error('Configuración no admitida.');
}
