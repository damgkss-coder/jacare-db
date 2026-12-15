import {catalogReview} from './catalog-review.mjs';
import {publicConnections} from './provider-connection.mjs';

const norm=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const safe=s=>String(s||'').replace(/(?:https?:\/\/|www\.)\S+|@[\w.]+/giu,' ')
  .replace(/(?:\$|\b(?:USD|USDT|BOB|Bs)\b)\s*\d[\d.,]*|\b\d[\d.,]*\s*(?:USD|USDT|BOB|Bs)\b/giu,' ')
  .replace(/[<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,150);
const types=[
  ['Cuenta completa',/\b(?:cuenta completa|cuenta privada|cuenta exclusiva|completa|full account)\b/],
  ['Perfil',/\b(?:perfil(?:es)?|pantalla(?:s)?|profile)\b/],
  ['Activación en tu cuenta',/\b(?:correo propio|correo del cliente|tu cuenta|tu correo|invitacion al correo|correo personal)\b/],
  ['Correo asignado',/\b(?:correo asignado|correo designado|correo provisto)\b/]
];
function withoutNames(title,names){
  let s=safe(title);
  for(const name of names){
    const n=safe(name);
    if(n.length<4)continue;
    const regex=n.split(/\s+/).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('[\\s_-]*');
    s=s.replace(new RegExp('(^|[^\\p{L}\\p{N}])'+regex+'(?=$|[^\\p{L}\\p{N}])','giu'),'$1');
  }
  return s.replace(/\s{2,}/g,' ').replace(/^[\s:|·_-]+|[\s:|·_-]+$/g,'');
}

export function sellerPortal(providers,integrations,config,now=Date.now()){
  const visible=publicConnections(providers,integrations,config,true);
  const {providers:catalog,latest}=catalogReview(visible,null,config,now);
  const groups=new Map(),names=[...catalog.map(p=>p.name)].sort((a,b)=>b.length-a.length);
  for(const p of catalog){
    for(const r of p.rows){
      // Web variants hold seller names, not product variants. Never publish them.
      const title=withoutNames(r.product,r.source==='Web'?[...names,r.variant]:names);
      if(!title||!norm(title))continue;
      const variant=r.source==='API'?withoutNames(r.variant,names):'';
      const hasVariant=norm(variant)&&norm(variant)!=='default'&&!norm(title).includes(norm(variant));
      const item=[title,hasVariant?variant:''].filter(Boolean).join(' · ');
      const explicitTerm=r.duration&&['meses','dias'].includes(r.unit)&&!(/\b\d+\s*(?:mes(?:es)?|d[ií]as?)\b/i.test(item))
        ?r.duration+' '+(r.unit==='meses'?(r.duration===1?'mes':'meses'):(r.duration===1?'día':'días')):'';
      const label=[item,explicitTerm].filter(Boolean).join(' · ').slice(0,160);
      const key=norm(label),type=types.find(([,pattern])=>pattern.test(norm(label)))?.[0]||'Sin especificar';
      if(!groups.has(key))groups.set(key,{product:label,type,items:[]});
      groups.get(key).items.push({fresh:r.fresh,stock:r.stock,availability:r.availability});
    }
  }
  const rows=[...groups.values()].map(({items,product,type})=>{
    const available=items.filter(r=>r.fresh&&r.availability==='available');
    const empty=items.every(r=>r.fresh&&['out_of_stock','unavailable'].includes(r.availability));
    const status=available.length?'available':empty?'out_of_stock':'unknown';
    const quantity=empty?0:items.length===1&&available.length===1?available[0].stock:null;
    return {product,type,price:null,status,quantity};
  }).sort((a,b)=>a.product.localeCompare(b.product,'es'));
  return {updatedAt:latest,rows};
}
