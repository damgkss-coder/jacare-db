// Herramienta de migración de la lista original, no se ejecuta en producción.
import fs from 'node:fs'; import vm from 'node:vm';
const base = new URL('../',import.meta.url), context = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('catalogo-lista-v3.js',base),'utf8'),context);
const rows=vm.runInContext('userCatalogRows()',context);
const providers=[
 {id:'tecno',name:'TecnoStream',url:'https://streamingtecno.com/',paymentMode:'prepago',walletId:'tecno',loginRequired:true},
 {id:'tio',name:'Tío Streaming',url:'https://provstreaming.vendraly.com/app.html',paymentMode:'prepago',walletId:'tio',loginRequired:true},
 {id:'discount',name:'Discount Stream / DiscountZAR',url:'https://www.discountzar.com/',paymentMode:'prepago',walletId:'discount',loginRequired:false},
 {id:'gudfy',name:'Gudfy',url:'https://gudfy.com/cuentas/netflix',paymentMode:'directo_binance',walletId:'binance',loginRequired:false},
 {id:'premium',name:'Premium Latam',url:'https://premium-latam-31.marketflixmedia.com/search?page=1',paymentMode:'sin_configurar',walletId:'',loginRequired:false}
].map(p=>({...p,commissionPct:'0',commissionKnown:false,archived:false,scan:{status:'manual',message:'Requiere revisión manual. Conector no validado.'}}));
const lookup={'Gudfy':'gudfy','Tecno Streaming':'tecno','Tío Streaming':'tio'};
const offers=rows.map((r,i)=>({id:'seed-'+i,providerId:lookup[r.provider],product:r.service,category:r.category,variant:r.variant,duration:r.duration,unit:r.unit,kind:r.kind,access:r.access,profiles:r.profiles,devices:r.devices,quantity:r.quantity,stock:null,price:null,currency:lookup[r.provider]==='gudfy'?'USD':'CREDIT',guarantee:'Por confirmar',seller:'',url:providers.find(p=>p.id===lookup[r.provider]).url,checkedAt:null,notes:r.notes,history:[],archived:false}));
const observed={vendors:[{id:'gudfy',name:'Gudfy'},{id:'premium',name:'Premium Latam'}],services:[],offers:[],research:[]};
let counter=0;const obsContext=vm.createContext({uid:()=>`observed-${++counter}`,d:observed});
vm.runInContext(fs.readFileSync(new URL('revisiones-iniciales.js',base),'utf8')+';seedResearch(d);',obsContext);
for(const o of observed.offers) offers.push({id:o.id,providerId:o.vendorId,product:observed.services.find(s=>s.id===o.serviceId).name,category:'Observación anterior',variant:o.label,duration:o.duration,unit:o.unit,kind:o.kind,access:o.access,profiles:o.profiles,devices:o.devices,quantity:null,stock:null,price:String(o.cost),currency:o.currency,guarantee:'Por confirmar',seller:o.seller,url:o.url,checkedAt:o.checked,notes:o.notes,history:[],archived:false});
const seed={schemaVersion:4,settings:{rate:'13',brand:'JACARE STORE',rateHistory:[]},wallets:[{id:'bank',name:'Banca Móvil',currency:'BOB',balance:'0',archived:false},{id:'binance',name:'Binance',currency:'USDT',balance:'0',archived:false},...providers.filter(p=>p.paymentMode==='prepago').map(p=>({id:p.walletId,name:p.name,currency:'CREDIT',providerId:p.id,balance:'0',basisUSDT:'0',archived:false}))],providers,offers,legacy:null};
fs.writeFileSync(new URL('src/seed.json',import.meta.url),JSON.stringify(seed,null,2));
console.log(`${offers.length} opciones, sin saldos de ejemplo.`);
