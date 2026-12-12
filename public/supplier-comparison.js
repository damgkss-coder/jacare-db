const endpoint='/api/supplier-comparison';
const $=s=>document.querySelector(s);
const num=new Intl.NumberFormat('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2});
const fold=t=>String(t||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const pageSize=24;
let data={rows:[],stats:{}}, page=1;
const names={tecno:'Tecno Streaming',sky:'SkyStreaming'};
function el(tag,text,cls){
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function line(parent,label,value){if(value){const p=el('div');p.append(el('strong',label+': '),document.createTextNode(value));parent.append(p);}}
function vendor(key,list,empty='No observado en los registros.'){
  const cell=el('section',null,'vendor');
  cell.append(el('h3',names[key]));
  if(!list.length)cell.append(el('p',empty));
  for(const offer of list){
    const box=el('div',null,'offer');
    const price=offer.price==null?'Sin precio documentado':num.format(offer.price)+' '+offer.currency+(offer.priceBob==null||offer.currency==='BOB'?'':' → Bs '+num.format(offer.priceBob));
    box.append(el('b',price),el('div',[offer.variant,offer.seller,offer.availability].filter(Boolean).join(' · ')));
    const panel=el('details');
    panel.append(el('summary','Ver cómo funciona'));
    line(panel,'Funcionamiento',offer.description||'Descripción no observada.');
    line(panel,'Entrega',offer.delivery);
    line(panel,'Garantía',offer.guarantee||'No indicada.');
    line(panel,'Renovación',offer.renewal);
    line(panel,'Condiciones',offer.conditions);
    line(panel,'Fecha de observación',offer.observedAt||'No documentada');
    if(offer.url){const a=el('a','Ver ficha o listado de origen');a.href=offer.url;a.target='_blank';a.rel='noopener noreferrer';panel.append(a);}
    box.append(panel);cell.append(box);
  }
  return cell;
}
function render(){
  const q=fold($('#query').value);
  const category=$('#category').value, match=$('#match').value;
  const chosen=data.rows.filter(r=>(!category||r.category===category)&&(!match||r.state===match)&&(!q||fold([r.product,r.variant,r.term,...r.tecno.concat(r.sky).flatMap(o=>[o.variant,o.description,o.seller])].join(' ')).includes(q)));
  const groups=new Map();
  for(const r of chosen){
    if(!groups.has(r.productTermKey))groups.set(r.productTermKey,[]);
    groups.get(r.productTermKey).push(r);
  }
  const families=[...groups.values()];
  const max=Math.max(1,Math.ceil(families.length/pageSize));
  page=Math.min(page,max);
  $('#count').textContent=chosen.length+' variantes observadas · '+families.length+' grupos por producto y plazo';
  const pair=(left,right,empty)=>{
    const vendors=el('div',null,'vendors');vendors.append(vendor('tecno',left,empty),vendor('sky',right,empty));return vendors;
  };
  const nodes=families.slice((page-1)*pageSize,page*pageSize).map(list=>{
    const [r]=list, card=el('article');
    card.append(el('h2',r.product+' · '+r.term),el('p',r.category,'note'));
    const confirmed=list.filter(x=>x.state==='both'), others=list.filter(x=>x.state!=='both');
    for(const row of confirmed){
      card.append(el('p','Coincidencia confirmada: '+row.variant,'tag'),pair(row.tecno,row.sky));
    }
    if(others.length){
      const left=others.flatMap(x=>x.tecno), right=others.flatMap(x=>x.sky);
      card.append(el('p',left.length&&right.length?'Alternativas · equivalencia no confirmada':'Variantes sin equivalente confirmado','note'));
      card.append(pair(left,right,confirmed.length?'Sin otra variante comparable registrada.':undefined));
    }
    return card;
  });
  $('#rows').replaceChildren(...(nodes.length?nodes:[el('p','No hay registros que coincidan con estos filtros.')]));
  $('#prev').disabled=page<=1;$('#next').disabled=page>=max;$('#page').textContent=page+' / '+max;
}
async function load(){
  const response=await fetch(endpoint);
  if(!response.ok)throw Error(response.status===401?'Inicia sesión primero en Jacare Store.':'No se pudo cargar la comparación.');
  data=await response.json();
  const select=$('#category'),saved=select.value;
  select.replaceChildren(new Option('Todas',''),...[...new Set(data.rows.map(r=>r.category))].sort((a,b)=>a.localeCompare(b,'es')).map(s=>new Option(s,s)));
  if([...select.options].some(o=>o.value===saved))select.value=saved;
  $('#coverage').textContent=Object.keys(names).map(k=>{const s=data.stats[k];return names[k]+': '+s.offers+' ofertas registradas, '+s.detail+' con descripción o nota'+(s.latest?' (última revisión: '+s.latest+')':'');}).join(' · ');
  $('#status').textContent=data.rows.length?'':'Todavía no hay ofertas importadas.';
  render();
}
for(const id of ['#query','#category','#match'])$(id).addEventListener('input',()=>{page=1;render();});
$('#prev').addEventListener('click',()=>{page--;render();$('#count').scrollIntoView();});
$('#next').addEventListener('click',()=>{page++;render();$('#count').scrollIntoView();});
$('#import').addEventListener('submit',async e=>{
  e.preventDefault();const form=e.target,b=form.querySelector('button');b.disabled=true;
  try{
    const file=$('#file').files[0];
    if(!file||file.size>4_700_000)throw Error('Selecciona un JSON de menos de 4,7 MB.');
    const payload=JSON.parse(await file.text());
    const result=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Jacare-Request':'1'},body:JSON.stringify(payload)});
    const info=await result.json();
    if(!result.ok)throw Error(info.error||'No se pudo importar el archivo.');
    $('#import-status').textContent=info.inserted+' nuevas · '+info.updated+' actualizadas · '+info.stale+' anteriores omitidas.';
    form.reset();page=1;await load();
  }catch(error){$('#import-status').textContent=error.message;}
  finally{b.disabled=false;}
});
load().catch(err=>{$('#status').textContent=err.message;});
