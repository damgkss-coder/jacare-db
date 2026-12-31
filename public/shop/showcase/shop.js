// JACARE SHOP · vitrina pública. Solo lee /api/shop/catalog y consulta /api/shop/quote; nunca crea pedidos ni cobra.
const $=id=>document.getElementById(id);
const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}+/gu,'').toLowerCase().trim();
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const btn=(label,cls,run)=>{const b=el('button',label,cls);b.type='button';if(run)b.addEventListener('click',run);return b;};
const nf=new Intl.NumberFormat('es-BO',{minimumFractionDigits:0,maximumFractionDigits:2});
const bs=v=>'Bs '+nf.format(v);
const openDialog=d=>typeof d.showModal==='function'?d.showModal():d.setAttribute('open','');
const PAGE=24, TONES=new Set(['red','blue','green','purple','orange','silver']);
const GROUPS=['Perfil','Cuenta completa','Activación en tu correo','Invitación','Código','Acceso','Por confirmar'];
const GROUP_OF={Perfil:'Perfil','Cuenta completa':'Cuenta completa','Cuenta individual':'Cuenta completa','Plan familiar':'Cuenta completa','Activación en tu correo':'Activación en tu correo','Invitación':'Invitación',Licencia:'Código','Tarjeta digital':'Código',Recarga:'Código','Por especificar':'Por confirmar','Modalidad por confirmar':'Por confirmar'};
const REASONS={not_found:'Esta variante ya no existe.',no_price:'Sin precio publicado: consúltanos.',not_available:'Sin stock confirmado de Jacare.',bad_quantity:'Cantidad no válida.',quantity_exceeds_stock:'Pides más unidades de las que hay.'};
const access=p=>GROUP_OF[p.type]||'Acceso';
const planLabel=p=>[(p.type!==access(p)&&!['Acceso','Por especificar','Modalidad por confirmar'].includes(p.type))?p.type:'',p.tier||''].filter(Boolean).join(' · ')||'Plan único';
const duration=p=>p.unit==='once'?'Pago único':p.unit==='life'?'De por vida':p.value&&p.unit?p.value+' '+(p.unit==='m'?(p.value===1?'mes':'meses'):(p.value===1?'día':'días')):'Por confirmar';
const period=p=>(p.value??'')+(p.unit||'');
const hasPrice=p=>typeof p.priceBob==='number'&&Number.isFinite(p.priceBob)&&p.priceBob>0;
const canBuy=p=>hasPrice(p)&&p.availability==='available';
const maxQty=p=>canBuy(p)?Math.max(1,Math.min(20,p.units||1)):0;
const keyOf=(id,p)=>[id,p.type,p.tier||'',p.value??'',p.unit||''].join('|');
const stockText=p=>p.availability==='available'?'Disponible ahora':p.availability==='unavailable'?'Agotado temporalmente':'Por confirmar';
const deliveryText=p=>p.delivery==='instant'?'Inmediata':p.delivery==='manual'?'Manual (te la entregamos al confirmar)':'Por confirmar';
const warrantyText=p=>p.warranty==='no'?'Sin garantía':p.warranty!=='yes'?'Por confirmar':p.coverage==='full'?'Garantía durante todo el plazo':p.coverage==='activation'?'Garantía solo de activación; no cubre todo el plazo':'Con garantía; el alcance está por confirmar';
const renewalText=p=>p.renewal==='yes'?'Renovable':p.renewal==='no'?'No renovable':'Por confirmar';
const safeHref=h=>typeof h==='string'&&/^(?:#[a-z0-9-]{1,40}|https:\/\/(?:t\.me|wa\.me)\/[A-Za-z0-9_\/+?=&.-]{1,80})$/.test(h);
const live=t=>{$('live').textContent=t;};
const f={q:'',z:'',s:false,d:''};
let catalog=null,limit=PAGE,view=null,sel={},opener='';
const cart=new Map();
const memory=(()=>{try{return sessionStorage;}catch{return null;}})();
const saveCart=()=>{try{memory?.setItem('jacare-cart-v1',JSON.stringify([...cart.values()]));}catch{}};
const loadCart=()=>{try{for(const i of JSON.parse(memory?.getItem('jacare-cart-v1')||'[]').slice(0,20))if(i&&typeof i.id==='string'&&typeof i.type==='string'&&Number.isInteger(i.qty)&&i.qty>0)cart.set(keyOf(i.id,i),{id:i.id,type:i.type,tier:i.tier||null,value:i.value??null,unit:i.unit||null,qty:Math.min(i.qty,20)});}catch{}};
const found=i=>{const s=catalog?.services.find(x=>x.id===i.id),p=s?.plans.find(p=>keyOf(s.id,p)===keyOf(i.id,i));return s&&p?{s,p}:null;};
// ---- URL: los filtros viven en la dirección para sobrevivir a «volver» ----
const hashId=()=>location.hash.match(/^#\/s\/([a-z0-9-]{1,80})$/)?.[1]||null;
function readUrl(){const q=new URL(location.href).searchParams;f.q=q.get('q')||'';f.z=q.get('z')||'';f.s=q.get('s')==='1';f.d=['instant','manual'].includes(q.get('d'))?q.get('d'):'';}
function urlFor(hash){const u=new URL(location.href);for(const [k,v] of [['q',f.q],['z',f.z],['s',f.s?'1':''],['d',f.d]])v?u.searchParams.set(k,v):u.searchParams.delete(k);return u.pathname+u.search+(hash||'');}
const syncUrl=()=>history.replaceState(history.state,'',urlFor(hashId()?'#/s/'+hashId():''));
// ---- Catálogo ----
const includes=p=>(!f.s||canBuy(p))&&(!f.d||p.delivery===f.d);
const zoneName=id=>catalog.zones.find(z=>z.id===id)?.name||'Catálogo';
function cover(s,large){
 const e=el('div',null,'cover '+(TONES.has(s.tone)?s.tone:'silver'));e.setAttribute('aria-hidden','true');
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 320 128');svg.setAttribute('preserveAspectRatio','xMidYMid slice');
 const n=[...s.id].reduce((a,c)=>a+c.charCodeAt(0),0);
 for(let i=0;i<4;i++){const path=document.createElementNS(ns,'path'),dx=(n%29)+i*17;path.setAttribute('d',`M ${-20+dx} 140 L ${70+dx} 40 H ${130+dx} L ${190+dx} -8`);svg.append(path);}
 e.append(svg,el('b',s.mark));return e;
}
function matches(s){
 const plans=s.plans.filter(includes);if(!plans.length)return false;
 const hay=fold([s.name,zoneName(s.zone),s.mark,...plans.flatMap(p=>[p.type,p.tier||'',access(p),duration(p)])].join(' '));
 return fold(f.q).split(/\s+/).filter(Boolean).every(w=>hay.includes(w))&&(!f.z||s.zone===f.z);
}
function card(s){
 const plans=s.plans.filter(includes),priced=plans.filter(hasPrice),amounts=[...new Set(priced.map(p=>p.priceBob))];
 const groups=[...new Set(plans.map(access))].sort((a,b)=>GROUPS.indexOf(a)-GROUPS.indexOf(b));
 const shown=groups.length>1?groups.filter(g=>g!=='Por confirmar'):groups;
 const buyable=plans.some(canBuy),soldOut=plans.some(p=>p.availability==='unavailable')&&!plans.some(p=>p.availability!=='unavailable');
 const a=el('article',null,'card');
 const body=el('div',null,'body');
 body.append(el('h3',s.name),el('p',shown.slice(0,3).join(' · '),'meta'),
  el('p',buyable?'Disponible ahora':soldOut?'Agotado temporalmente':'Disponibilidad por confirmar','meta '+(buyable?'ok':soldOut?'no':'')));
 body.append(el('p',amounts.length?(amounts.length===1&&priced.length===plans.length?bs(amounts[0]):'Desde '+bs(Math.min(...amounts))):'Consultar','price'+(amounts.length?'':' ask')));
 const go=btn('Ver opciones','ghost go',()=>openProduct(s.id,go));go.dataset.service=s.id;go.setAttribute('aria-label','Ver opciones de '+s.name);
 body.append(go);a.append(cover(s),body);return a;
}
function renderChips(){
 const chips=$('chips');chips.replaceChildren();
 for(const [id,name] of [['','Todo'],...catalog.zones.map(z=>[z.id,z.name])]){
  const c=btn(name,'chip',()=>{f.z=id;limit=PAGE;syncUrl();renderCatalog();renderChips();});c.setAttribute('aria-pressed',String(f.z===id));chips.append(c);
 }
}
function renderCatalog(){
 $('search').value=f.q;$('in-stock').checked=f.s;for(const o of $('delivery').querySelectorAll('option'))o.selected=o.value===f.d;
 const list=catalog.services.filter(matches),active=!!(f.q||f.z||f.s||f.d);
 $('clear').hidden=!active;
 $('status').textContent=list.length+(list.length===1?' servicio':' servicios')+(f.z?' · '+zoneName(f.z):'');
 const cards=$('cards');cards.replaceChildren(...list.slice(0,limit).map(card));
 if(!list.length){
  const box=el('div',null,'empty');box.append(el('p',catalog.services.length?(f.s||f.d?'No hay opciones que cumplan esos filtros ahora mismo.':'No encontramos ese servicio. Prueba con otra palabra.'):'Todavía no hay servicios publicados.'));
  if(active)box.append(btn('Limpiar filtros','ghost',clearFilters));cards.append(box);
 }
 $('more').hidden=list.length<=limit;
}
function clearFilters(){f.q=f.z='';f.s=false;f.d='';limit=PAGE;syncUrl();renderChips();renderCatalog();}
// ---- Ficha de servicio ----
function showCatalogView(){$('product-view').hidden=true;$('catalog-view').hidden=false;document.title='JACARE SHOP · Catálogo digital';}
function openProduct(id,trigger){
 opener=id;history.replaceState({...(history.state||{}),scroll:globalThis.scrollY||0},'',urlFor(''));
 history.pushState({},'',urlFor('#/s/'+id));route();
}
function route(){
 if(!catalog)return;
 const id=hashId(),s=id&&catalog.services.find(x=>x.id===id);
 if(!s){showCatalogView();renderChips();renderCatalog();const y=history.state?.scroll||0;globalThis.scrollTo?.(0,y);
  const back=opener&&document.querySelector('[data-service="'+opener+'"]');if(back&&y)back.focus({preventScroll:true});return;}
 $('catalog-view').hidden=true;$('product-view').hidden=false;sel={};renderProduct(s);globalThis.scrollTo?.(0,0);
 $('product-title')?.focus({preventScroll:true});document.title=s.name+' · JACARE SHOP';
}
function options(s){
 const groups=[...new Set(s.plans.map(access))].sort((a,b)=>GROUPS.indexOf(a)-GROUPS.indexOf(b));
 const first=list=>list.find(canBuy)||list[0];
 if(!groups.includes(sel.access)){const buyable=s.plans.find(canBuy);sel.access=buyable?access(buyable):groups[0];}
 const inGroup=s.plans.filter(p=>access(p)===sel.access);
 const labels=[...new Set(inGroup.map(planLabel))];
 if(!labels.includes(sel.plan))sel.plan=planLabel(first(inGroup));
 const inPlan=inGroup.filter(p=>planLabel(p)===sel.plan);
 const periods=[...new Map(inPlan.map(p=>[period(p),p])).values()];
 if(!periods.some(p=>period(p)===sel.period))sel.period=period(first(inPlan));
 return {groups,labels,periods,inGroup,inPlan,plan:inPlan.find(p=>period(p)===sel.period)};
}
function stepButtons(title,items,current,pick,hint){
 const box=el('div',null,'step'),h=el('h3',title);box.append(h);
 const row=el('div',null,'opts');row.setAttribute('role','group');row.setAttribute('aria-label',title);
 for(const [value,label,sub] of items){const b=btn(label,'opt',()=>{pick(value);const g=$('product-view').querySelector('[role=group][aria-label="'+title+'"]')||$('product-view').querySelector('[role=group]');g?.querySelector('[aria-pressed="true"]')?.focus();});b.setAttribute('aria-pressed',String(value===current));if(sub)b.append(el('small',sub));row.append(b);}
 box.append(row);return box;
}
function renderProduct(s){
 const o=options(s),p=o.plan,root=$('product-view');root.replaceChildren();
 const wrap=el('div',null,'pv'),head=el('div',null,'head');
 const back=btn('← Volver al catálogo','back',()=>{if(history.length>1&&history.state!==null)history.back();else{history.replaceState({},'',urlFor(''));route();}});
 const title=el('h2',s.name);title.id='product-title';title.tabIndex=-1;root.setAttribute('aria-labelledby','product-title');
 head.append(back,cover(s),title,el('p',zoneName(s.zone),'sub'));wrap.append(head);
 if(s.note)wrap.append(el('p',s.note,'note'));
 const steps=el('div',null,'steps');steps.style.display='grid';steps.style.gap='16px';
 const rerender=()=>renderProduct(s);
 steps.append(stepButtons('1 · Tipo de acceso',o.groups.map(g=>[g,g]),sel.access,v=>{sel={access:v};rerender();}));
 if(o.labels.length>1)steps.append(stepButtons('2 · Plan',o.labels.map(l=>[l,l]),sel.plan,v=>{sel={access:sel.access,plan:v};rerender();}));
 if(o.periods.length>1)steps.append(stepButtons((o.labels.length>1?'3':'2')+' · Duración',o.periods.map(x=>[period(x),duration(x),hasPrice(x)?bs(x.priceBob):'Consultar']),sel.period,v=>{sel.period=v;rerender();}));
 wrap.append(steps);
 const sum=el('section',null,'summary');sum.setAttribute('aria-label','Resumen de la variante elegida');sum.setAttribute('aria-live','polite');
 sum.append(el('p',hasPrice(p)?bs(p.priceBob):'Consultar precio','big'+(hasPrice(p)?'':' ask')));
 const state=el('span',stockText(p),'chip-state '+(p.availability==='available'?'ok':p.availability==='unavailable'?'no':'unk'));sum.append(state);
 const d=el('dl');
 for(const [k,v] of [['Duración',duration(p)],['Disponibilidad',stockText(p)],['Entrega',deliveryText(p)],['Dispositivos',p.devices?p.devices+(p.devices===1?' dispositivo':' dispositivos'):'Por confirmar'],['Garantía',warrantyText(p)],['Renovación',renewalText(p)]]){
  const r=el('div');r.append(el('dt',k),el('dd',v));d.append(r);
 }
 sum.append(d);
 const buy=el('div',null,'buy'),max=maxQty(p);let qty=1;
 if(max){
  const out=el('output','1'),minus=btn('−',null),plus=btn('+',null);minus.setAttribute('aria-label','Menos unidades');plus.setAttribute('aria-label','Más unidades');
  const sync=()=>{out.textContent=String(qty);minus.disabled=qty<=1;plus.disabled=qty>=max;};
  minus.addEventListener('click',()=>{qty--;sync();});plus.addEventListener('click',()=>{qty++;sync();});sync();
  const q=el('div',null,'qty');q.append(minus,out,plus);
  const add=btn('Agregar al carrito','primary',()=>{addToCart(s,p,qty);add.textContent='Agregado';setTimeout(()=>{add.textContent='Agregar al carrito';},1600);});
  buy.append(q,add);if(max>1)buy.append(el('p','Máximo '+max+' por pedido.','reason'));
 }else{
  const add=btn('Agregar al carrito','primary');add.disabled=true;
  buy.append(add,el('p',!hasPrice(p)?'Esta variante no tiene precio publicado. Consúltanos por WhatsApp o Telegram.':p.availability==='unavailable'?'Agotado temporalmente.':'Sin stock confirmado de Jacare; la disponibilidad del proveedor no cuenta.','reason'));
 }
 sum.append(buy);wrap.append(sum);root.append(wrap);
}
// ---- Carrito ----
function addToCart(s,p,qty){
 const key=keyOf(s.id,p),prev=cart.get(key),total=Math.min(maxQty(p),(prev?.qty||0)+qty);
 if(!prev&&cart.size>=20){live('El carrito admite hasta 20 productos distintos.');return;}
 cart.set(key,{id:s.id,type:p.type,tier:p.tier||null,value:p.value??null,unit:p.unit||null,qty:total});
 saveCart();renderCart();live(s.name+' añadido al carrito.');
}
function renderCart(){
 $('cart-count').textContent=String([...cart.values()].reduce((n,i)=>n+i.qty,0));
 const lines=$('cart-lines');lines.replaceChildren();let cents=0;
 for(const [key,item] of cart){
  const hit=found(item),li=el('li',null,'line'),ok=hit&&canBuy(hit.p);
  if(!ok)li.classList.add('bad');
  li.append(el('span',hit?hit.s.name:'Servicio no disponible','name'),el('span',hit?[access(hit.p),planLabel(hit.p)==='Plan único'?'':planLabel(hit.p),duration(hit.p)].filter(Boolean).join(' · '):'Esta variante ya no está en el catálogo.','var'));
  if(hit&&!ok)li.append(el('span',hasPrice(hit.p)?'Sin stock confirmado de Jacare.':'Sin precio publicado.','why'));
  const row=el('div',null,'row');
  if(ok){
   item.qty=Math.min(item.qty,maxQty(hit.p));
   const out=el('output',String(item.qty)),minus=btn('−',null,()=>{if(item.qty>1){item.qty--;saveCart();renderCart();}}),plus=btn('+',null,()=>{if(item.qty<maxQty(hit.p)){item.qty++;saveCart();renderCart();}});
   minus.setAttribute('aria-label','Menos unidades de '+hit.s.name);plus.setAttribute('aria-label','Más unidades de '+hit.s.name);minus.disabled=item.qty<=1;plus.disabled=item.qty>=maxQty(hit.p);
   const q=el('div',null,'qty');q.append(minus,out,plus);row.append(q,el('b',bs(hit.p.priceBob*item.qty)));cents+=Math.round(hit.p.priceBob*100)*item.qty;
  }
  const rm=btn('Quitar','ghost',()=>{cart.delete(key);saveCart();renderCart();live('Producto quitado del carrito.');$('cart-title').focus();});rm.setAttribute('aria-label','Quitar '+(hit?hit.s.name:'producto')+' del carrito');row.append(rm);
  li.append(row);lines.append(li);
 }
 if(!cart.size)lines.append(el('li','Tu carrito está vacío.','fine'));
 $('cart-total').textContent=cart.size?'Total estimado: '+bs(cents/100):'';
 $('quote-btn').disabled=!cart.size;$('quote-result').replaceChildren();
}
async function quote(){
 const out=$('quote-result'),b=$('quote-btn');b.disabled=true;out.replaceChildren(el('p','Revisando precio y stock…'));
 try{
  const r=await fetch('/api/shop/quote',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({lines:[...cart.values()]})});
  if(!r.ok)throw Error();const q=await r.json();out.replaceChildren();
  q.lines.forEach((l,i)=>{const item=[...cart.values()][i],hit=item&&found(item);out.append(el('p',(hit?hit.s.name:'Variante')+': '+(l.ok?'confirmado '+l.qty+' × '+bs(l.priceBob):REASONS[l.reason]||'No se pudo confirmar.'),l.ok?'okay':'why'));});
  if(q.ok){
   out.append(el('p','Total confirmado: '+bs(q.totalBob),'total'));
   if(q.payments?.length)out.append(el('p','Métodos de pago verificados: '+q.payments.map(m=>m.label).join(', ')+'. El pedido se coordina con Jacare antes de pagar.'));
   else out.append(el('p','Los pagos en línea aún no están habilitados. Escríbenos con este resumen para coordinar la compra.'));
   const text='Hola Jacare, quiero comprar: '+q.lines.map((l,i)=>{const hit=found([...cart.values()][i]);return l.qty+'× '+(hit?hit.s.name+' ('+planLabel(hit.p)+', '+duration(hit.p)+')':'')+' = '+bs(l.priceBob*l.qty);}).join('; ')+'. Total '+bs(q.totalBob)+'.';
   const a=el('a','Enviar resumen por WhatsApp');a.href='https://wa.me/59178335782?text='+encodeURIComponent(text);a.target='_blank';a.rel='noopener noreferrer';out.append(a);
  }else out.append(el('p',q.reason==='too_many_lines'?'El carrito admite hasta 20 líneas. Reduce la selección y vuelve a confirmar.':'Quita o ajusta las líneas marcadas y vuelve a confirmar.'));
 }catch{out.replaceChildren(el('p','No se pudo confirmar ahora. Inténtalo de nuevo en un momento.','why'));}
 b.disabled=!cart.size;
}
// ---- Arranque ----
function wire(){
 let timer;
 $('search').addEventListener('input',e=>{f.q=e.target.value;limit=PAGE;clearTimeout(timer);timer=setTimeout(()=>{syncUrl();if(hashId()){history.replaceState({},'',urlFor(''));route();}else renderCatalog();},120);});
 $('search-form').addEventListener('submit',e=>{e.preventDefault();$('search').blur?.();});
 $('in-stock').addEventListener('change',e=>{f.s=e.target.checked;limit=PAGE;syncUrl();renderCatalog();});
 $('delivery').addEventListener('change',e=>{f.d=e.target.value;limit=PAGE;syncUrl();renderCatalog();});
 $('clear').addEventListener('click',clearFilters);$('more').addEventListener('click',()=>{limit+=PAGE;renderCatalog();});
 $('cart-open').addEventListener('click',()=>{renderCart();openDialog($('cart-dialog'));$('cart-title').focus();});
 $('cart-dialog').addEventListener('close',()=>$('cart-open').focus());
 $('quote-btn').addEventListener('click',quote);
 $('home-link').addEventListener('click',e=>{if(hashId()){e.preventDefault();history.replaceState({},'',urlFor(''));route();}});
 addEventListener('popstate',()=>{readUrl();route();});
}
function renderPromo(){
 const box=$('promo');if(!catalog.promo?.text){box.hidden=true;return;}
 box.replaceChildren(el('span',catalog.promo.text));
 if(catalog.promo.label&&safeHref(catalog.promo.href)){const a=el('a',catalog.promo.label);a.href=catalog.promo.href;if(catalog.promo.href.startsWith('https:')){a.target='_blank';a.rel='noopener noreferrer';}box.append(a);}
 box.hidden=false;
}
wire();loadCart();readUrl();renderCart();
try{
 const r=await fetch('/api/shop/catalog',{credentials:'omit'}),data=await r.json();
 if(!r.ok||data.mode!=='showcase'||!Array.isArray(data.zones)||!Array.isArray(data.services))throw Error();
 catalog=data;renderPromo();renderCart();route();
}catch{
 $('status').textContent='No se pudo cargar el catálogo.';
 $('cards').replaceChildren(btn('Reintentar','ghost',()=>location.reload()));
}
