const get=id=>document.getElementById(id);
const nodes=['search','zones','status','cards','detail','product-art','product-title','plan-filters','plan-status','plans'];
const [search,zones,status,cards,detail,productArt,productTitle,filters,planStatus,plans]=nodes.map(get);
const fold=s=>String(s).normalize('NFD').replace(/\p{M}+/gu,'').toLowerCase().trim();
const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==null)e.textContent=text;if(cls)e.className=cls;return e;};
let catalog, zone='', selected=null, opener=null, page=1;
const perPage=24, chosen=new Map();
const inStock=get('in-stock'), delivery=get('delivery'), pages=get('pages'), cartDialog=get('cart-dialog');
const canAdd=p=>hasPrice(p)&&p.availability==='available';
const stockText=p=>p.availability==='available'?'Disponible ahora':p.availability==='unavailable'?'Agotado temporalmente':'Consultar disponibilidad';
const deliveryText=p=>p.delivery==='instant'?'Entrega inmediata':p.delivery==='manual'?'Entrega manual':'Entrega por confirmar';
const planKey=(s,p)=>s.id+'::'+s.plans.indexOf(p);
const includesPlan=p=>(!inStock.checked||canAdd(p))&&(!delivery.value||p.delivery===delivery.value);
function button(label,run,cls='close'){
 const b=make('button',label,cls);b.type='button';b.addEventListener('click',run);return b;
}
function add(s,p,trigger){
 const key=planKey(s,p);
 if(!canAdd(p)||chosen.has(key))return;
 chosen.set(key,{s,p});renderCart();
 trigger.textContent='Agregado';trigger.disabled=true;
 get('cart-feedback').textContent=s.name+' añadido al carrito.';
}
function renderCart(){
 get('cart-count').textContent=String(chosen.size);
 const items=get('cart-items');
 items.replaceChildren(...[...chosen].map(([key,{s,p}])=>{
  const row=make('li',null);
  row.append(make('span',s.name+' · '+p.type+' · '+duration(p)+' · '+formatPrice(p.priceBob)),
   button('Quitar',()=>{
    chosen.delete(key);renderCart();render();
    get('cart-feedback').textContent=s.name+' quitado del carrito.';
    get('cart-title').focus();
   }));
  return row;
 }));
 const cents=[...chosen.values()].reduce((sum,{p})=>sum+Math.round(p.priceBob*100),0);
 if(!chosen.size)items.append(make('li','Tu carrito está vacío.','subtle'));
 get('cart-total').textContent='Total estimado: '+formatPrice(cents/100);
}
get('cart-open').addEventListener('click',()=>{renderCart();cartDialog.showModal();get('cart-title').focus();});
cartDialog.addEventListener('close',()=>get('cart-open').focus());
const stockChip=p=>make('small',stockText(p),'stock-chip '+(p.availability||'unknown'));
function addControl(s,p){
 const key=planKey(s,p);
 const b=button(chosen.has(key)?'Agregado':'Agregar',()=>add(s,p,b));
 b.disabled=!canAdd(p)||chosen.has(key);
 b.setAttribute('aria-label',(chosen.has(key)?'Agregado: ':'Agregar: ')+s.name+' · '+p.type+' · '+duration(p));
 return b;
}
const symbols={video:'▷',music:'≋',ai:'✧',gaming:'⌘',creative:'◈',software:'⊞',learn:'◇',security:'⬡',social:'◎',bundles:'⊕',sports:'◉',wellness:'♡'};
const allowedTones=new Set(['red','blue','green','purple','orange','silver']);
const condition={yes:'Con garantía',no:'Sin garantía',unknown:'Por confirmar'};
const renewal={yes:'Renovable',no:'No renovable',unknown:'Por confirmar'};
const duration=p=>p.unit==='once'?'Pago único':p.unit==='life'?'De por vida':p.value&&p.unit?(p.value+' '+(p.unit==='m'?(p.value===1?'mes':'meses'):(p.value===1?'día':'días'))):'Por confirmar';
const priceFmt=new Intl.NumberFormat('es-BO',{minimumFractionDigits:0,maximumFractionDigits:2});
const hasPrice=p=>typeof p.priceBob==='number'&&Number.isFinite(p.priceBob)&&p.priceBob>0;
const formatPrice=v=>'Bs '+priceFmt.format(v);
const zoneName=id=>catalog.zones.find(z=>z.id===id)?.name||'Catálogo';
function cover(service,large=false){
 const e=make('div',null,'cover '+(allowedTones.has(service.tone)?service.tone:'silver')+(large?' cover-large':''));
 const svgNS='http://www.w3.org/2000/svg', svg=document.createElementNS(svgNS,'svg');
 svg.setAttribute('viewBox','0 0 320 128');svg.setAttribute('aria-hidden','true');svg.classList.add('cover-lines');svg.setAttribute('preserveAspectRatio','xMidYMid slice');
 const n=[...service.id].reduce((a,c)=>a+c.charCodeAt(0),0);
 for(let i=0;i<5;i++){
   const path=document.createElementNS(svgNS,'path'), dx=(n%29)+i*13;
   path.setAttribute('d',`M ${-27+dx} 142 L ${66+dx} 37 H ${128+dx} L ${190+dx} -10 M ${185+dx} 141 L ${246+dx} 68 H ${350+dx}`);
   svg.append(path);
 }
 e.setAttribute('aria-hidden','true');e.append(svg,make('span',symbols[service.zone]||'⊞','cover-sector'),make('span',service.mark,'cover-mark'),make('span',service.name,'cover-label'));
 return e;
}
function render(){
 if(!catalog)return;
 const term=fold(search.value);
 const matched=catalog.services.filter(s=>(!zone||s.zone===zone)&&s.plans.some(includesPlan)&&(!term||term.split(/\s+/).every(word=>
  fold([s.name,zoneName(s.zone),...s.plans.filter(includesPlan).flatMap(p=>[p.type,p.tier||'',duration(p)])].join(' ')).includes(word))));
 const last=Math.max(1,Math.ceil(matched.length/perPage));
 page=Math.min(page,last);
 status.textContent=matched.length+' '+(matched.length===1?'servicio':'servicios')+(zone?' · '+zoneName(zone):'');
 cards.replaceChildren(...matched.slice((page-1)*perPage,page*perPage).map(s=>{
   const article=make('article',null,'unit');
   const b=make('button',null,'card');b.type='button';b.setAttribute('aria-label','Ver '+s.name);
   const caption=make('span',null,'card-caption'), text=make('span',null,'card-text');
   const options=s.plans.filter(includesPlan);
   const listed=options.filter(hasPrice);
   const amounts=[...new Set(listed.map(p=>p.priceBob))];
   const hint=amounts.length===1&&listed.length===options.length?formatPrice(amounts[0]):amounts.length?'Desde '+formatPrice(Math.min(...amounts)):'Consultar precio';
   text.append(make('small',zoneName(s.zone),'stock-chip'),make('strong',s.name),make('small',hint,amounts.length?'card-price':null));
   const sample=options.find(canAdd)||options.find(p=>p.availability!=='unavailable')||options[0];
   text.append(stockChip(sample));
   if(options.length===1)text.append(make('small',sample.type+' · '+duration(sample),'stock-chip'));
   if(sample.delivery)text.append(make('small',deliveryText(sample),'stock-chip'));
   const arrow=make('span','↗','arrow');arrow.setAttribute('aria-hidden','true');caption.append(text,arrow);
   b.append(cover(s),caption);b.addEventListener('click',()=>open(s,b));
   const actions=make('div',null,'card-actions');
   const view=button('Ver plan',()=>open(s,view));
   actions.append(view);
   const eligible=options.filter(canAdd);
   if(options.length===1)actions.append(addControl(s,options[0]));
   else{
    const choose=button('Agregar',()=>open(s,choose));choose.disabled=!eligible.length;actions.append(choose);
   }
   article.append(b,actions);return article;
 }));
 if(!matched.length)cards.append(make('p',!catalog.services.length?'Todavía no hay fichas para mostrar.':inStock.checked||delivery.value?'No hay planes confirmados para esos filtros. Probá quitarlos.':'No encontramos ese servicio. Probá otra búsqueda.','empty'));
 pages.replaceChildren();
 if(last>1)for(let number=1;number<=last;number++){
  const next=button(String(number),()=>{page=number;render();pages.children[number-1]?.focus();search.scrollIntoView?.({block:'start'});});
  next.setAttribute('aria-label','Página '+number);
  if(number===page)next.setAttribute('aria-current','page');
  pages.append(next);
 }
}
function renderZones(){
 const all={id:'',name:'Todo el catálogo',tag:'Ver todos los servicios',code:'00'};
 for(const item of [all,...catalog.zones]){
   const b=make('button',null,'zone');b.type='button';b.dataset.id=item.id;b.setAttribute('aria-pressed',String(item.id===zone));
   const icon=make('span',symbols[item.id]||'◫','zone-icon');icon.setAttribute('aria-hidden','true');
   const words=make('span',null,'zone-words');words.append(make('strong',item.name),make('small',item.tag));
   b.append(icon,words,make('span',item.code,'zone-code'));b.addEventListener('click',()=>{
     zone=item.id;page=1;
     for(const btn of zones.children)btn.setAttribute('aria-pressed',String(zone===btn.dataset.id));
     render();
   });zones.append(b);
 }
}
const filterFields=[
 ['Tipo de cuenta o acceso',p=>p.type],['Duración',duration],['Garantía',p=>condition[p.warranty]],['Renovación',p=>renewal[p.renewal]]
];
function open(service,button){
 selected=service;opener=button;productTitle.textContent=service.name;productArt.replaceChildren(cover(service,true));filters.replaceChildren();
 get('product-note').textContent=service.note||'Precios en bolivianos. Consultá disponibilidad antes de hacer un pedido.';
 for(const [label,read] of filterFields){
   const l=make('label',label), s=make('select',null);
   const opts=[...new Set(service.plans.filter(includesPlan).map(read))];
   s.append(new Option('Todas las opciones',''),...opts.map(v=>new Option(v,v)));
   s.addEventListener('change',renderPlans);l.append(s);filters.append(l);
 }
 renderPlans();if(!detail.open)detail.showModal();detail.scrollTop=0;productTitle.focus({preventScroll:true});
}
function renderPlans(){
 const values=[...filters.querySelectorAll('select')].map(x=>x.value);
 const matches=selected.plans.filter(p=>includesPlan(p)&&filterFields.every(([,read],i)=>!values[i]||read(p)===values[i]));
 planStatus.textContent=matches.length+' de '+selected.plans.length+' opciones';
 plans.replaceChildren(...matches.map(p=>{
   const item=make('article',null,'plan');item.append(make('h3',p.type==='Por especificar'?'Tipo por especificar':p.type));
   if(p.tier)item.append(make('p',p.tier,'edition'));
   item.append(make('p',hasPrice(p)?formatPrice(p.priceBob):'Consultar precio',hasPrice(p)?'plan-price':'plan-price unpriced'));
   const d=make('dl',null);
   for(const [key,value] of [['Duración',duration(p)],['Garantía',condition[p.warranty]],['Renovación',renewal[p.renewal]]]){
     const row=make('div',null);row.append(make('dt',key),make('dd',value||'Por confirmar'));d.append(row);
   }
   const devices=p.type==='Acceso para 3 dispositivos'?'3 dispositivos':'Por confirmar';
   for(const [key,value] of [['Dispositivos',devices],['Disponibilidad',stockText(p)],['Activación y entrega',deliveryText(p)],['Soporte','WhatsApp o Telegram']]){
    const row=make('div',null);row.append(make('dt',key),make('dd',value));d.append(row);
   }
   const actions=make('div',null,'plan-actions');actions.append(addControl(selected,p));
   const terms=make('details',null,'terms');
   terms.append(make('summary','Descripción y términos'),
    make('p',selected.note||selected.name+' · '+p.type+(p.tier?' · '+p.tier:'')+'. La ficha indica las condiciones publicadas; los datos por confirmar no están garantizados.'));
   item.append(d,terms,actions);return item;
 }));
 if(!matches.length){
   const b=make('button','Restablecer filtros','reset');b.type='button';b.addEventListener('click',()=>{
     const selectors=[...filters.querySelectorAll('select')];selectors.forEach(s=>{s.value='';});renderPlans();selectors[0]?.focus();
   });plans.append(make('p','No hay una combinación registrada con esos filtros.','empty'),b);
 }
}
detail.addEventListener('close',()=>opener?.focus());
const resetPage=()=>{page=1;render();};
search.addEventListener('input',resetPage);inStock.addEventListener('change',resetPage);delivery.addEventListener('change',resetPage);
renderCart();
try{
 const r=await fetch('/api/shop/catalog',{credentials:'omit'}), data=await r.json();
 if(!r.ok||data.mode!=='showcase'||!Array.isArray(data.zones)||!Array.isArray(data.services))throw Error('Catálogo no disponible');
 catalog=data;renderZones();render();
}catch{status.textContent='No se pudo cargar el catálogo. Volvé a intentar.';}
