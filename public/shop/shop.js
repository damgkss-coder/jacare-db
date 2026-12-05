const get = id => document.getElementById(id);
const [catalog, status, search, category, mode, cart, details, title, body] =
  ['catalog','status','search','category','mode','cart','details','details-title','detail-body'].map(get);
const picked = new Map(), variants = new Map();
let listings = [], loaded = false, preview = false, order;
const previewDialog=get('preview-checkout'), checkoutOpen=get('preview-checkout-open');
const steps=['Pedido de prueba creado','Confirmación simulada','Entrega simulada'];
const availability = {
  available:'Stock propio',
  unavailable:'Sin stock propio',
  confirmation_required:'Bajo pedido · por confirmar'
};
const fold = v => String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const asText = value => typeof value==='string'?value.trim():'';
const service = p => asText(p.service) || p.name;
const group = p => fold(service(p));
const variant = p => asText(p.variant) || (p.name!==service(p)?p.name:'Plan');
const selectable = p => p.availability==='available'||p.availability==='confirmation_required';
const make = (tag,text,className) => {
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(className)el.className=className;
  return el;
};
const moneyFormat=new Intl.NumberFormat('es-BO',{minimumFractionDigits:2,maximumFractionDigits:6});
const price = p => {
  const amount=moneyFormat.format(Number(p.price));
  return p.currency==='BOB'?'Bs '+amount:amount+' '+p.currency;
};
const button = (label, run, className) => {
  const el=make('button',label,className);
  el.type='button';el.addEventListener('click',run);return el;
};
const tone = key => 'tone-'+(Array.from(key).reduce((sum,c)=>sum+c.codePointAt(0),0)%5);
const tag = p => make('p',availability[p.availability],'tag'+(p.availability==='confirmation_required'?' order':p.availability==='unavailable'?' empty':''));
function focusAction(key) {
  [...catalog.querySelectorAll('button')].find(el=>el.dataset.focus===key)?.focus();
}
function renderCart() {
  cart.replaceChildren();
  const chosen=[...picked.values()], n=chosen.length;
  checkoutOpen.disabled=!preview||!n;
  get('badge').textContent=String(n);
  get('mobile-order').hidden=!n;
  document.body.classList.toggle('with-mobile-order',Boolean(n));
  if(!n){cart.append(make('li','Aún no añadiste productos.','muted'));return;}
  get('mobile-plan').textContent=n===1?service(chosen[0])+' · '+variant(chosen[0]):'Mi selección';
  get('mobile-total').textContent=n===1?price(chosen[0]):n+' planes seleccionados';
  for(const p of chosen){
    const item=make('li',undefined,'selection-item'), info=make('div');
    info.append(make('strong',service(p)),make('span',variant(p)+' · '+price(p),'muted'));
    if(p.availability==='confirmation_required')info.append(make('span','Disponibilidad por confirmar','muted'));
    item.append(info,button('Quitar',()=>{
      picked.delete(p.id);renderCart();render();get('selection-feedback').textContent='Plan quitado: '+service(p);get('selection-title').focus();
    },'text'));
    cart.append(item);
  }
}
function showDetails(p) {
  title.textContent=p.name;
  const facts=make('dl',undefined,'detail-facts');
  for(const [label,value] of [['Plan',variant(p)],['Duración',p.durationText||'No indicada'],['Disponibilidad',availability[p.availability]],['Garantía',p.guarantee||'No indicada']]){
    const row=make('div',undefined,'detail-row');
    row.append(make('dt',label),make('dd',value));facts.append(row);
  }
  body.replaceChildren(make('p',p.description||'No se publicó una descripción.'),facts);
  const options=listings.filter(other=>group(other)===group(p));
  if(options.length>1){
    const compare=make('ul',undefined,'detail-compare-list');
    for(const other of options){
      const item=make('li',undefined,other.id===p.id?'current':'');
      item.append(make('strong',variant(other)),make('span',price(other)));
      compare.append(item);
    }
    body.append(make('h3','Compara los planes'),compare);
  }
  body.append(make('p',price(p),'price'));
  details.showModal();
}
function render() {
  if(!loaded)return;
  const q=fold(search.value);
  const matches=listings.filter(p=>(!category.value||p.category===category.value)&&(!mode.value||p.mode===mode.value)&&
    (!q||fold([service(p),p.name,p.category,p.variant,p.description,p.durationText,p.guarantee].join(' ')).includes(q)));
  const groups=new Map();
  for(const p of matches){const key=group(p);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
  status.textContent=matches.length?groups.size+' servicio'+(groups.size===1?'':'s')+' · '+matches.length+' plan'+(matches.length===1?'':'es'):
    listings.length?'No hay resultados para estos filtros.':'Todavía no hay productos publicados.';
  const articles=[...groups].map(([key,options])=>{
    const p=options.find(v=>v.id===variants.get(key))||options[0];
    const card=make('article',undefined,'card'),cover=make('div',undefined,'swatch '+tone(key));
    cover.append(make('span',p.category,'cover-label'),make('strong',service(p),'cover-name'));
    const content=make('div',undefined,'cardbody'),plans=make('div',undefined,'variants'+(options.length>1?' variants-multi':''));
    plans.setAttribute('role','group');plans.setAttribute('aria-label','Planes de '+service(p));
    for(const option of options){
      if(options.length===1){plans.append(make('p',variant(option),'muted'));break;}
      const choose=button(undefined,()=>{variants.set(key,option.id);render();focusAction('variant-'+option.id);},'variant');
      choose.append(make('strong',variant(option)),make('span',price(option),'variant-price'));
      choose.dataset.focus='variant-'+option.id;choose.setAttribute('aria-pressed',String(p.id===option.id));plans.append(choose);
    }
    const actions=make('div',undefined,'card-actions');
    const view=button('Ver detalle',()=>showDetails(p),'secondary');view.dataset.focus='detail-'+p.id;actions.append(view);
    if(selectable(p)){
      const add=button(picked.has(p.id)?'En mi selección':'Añadir a selección',()=>{
        picked.set(p.id,p);renderCart();render();get('selection-feedback').textContent='Plan añadido: '+service(p);
        if(globalThis.matchMedia?.('(max-width:760px)').matches)get('mobile-order-open').focus({preventScroll:true});
        else focusAction('detail-'+p.id);
      },'primary add');
      add.disabled=picked.has(p.id);actions.append(add);
    }
    const blurb=make('p',p.durationText||'','muted');
    content.append(make('h3',service(p)),plans,blurb,tag(p),make('p',price(p),'price'),actions);
    card.append(cover,content);return card;
  });
  catalog.replaceChildren(...articles);
}
function renderTracking(){
  get('preview-tracking').textContent=order?order.reference+' · '+steps[order.step]:'Sin pedido en esta visita.';
  get('preview-advance').hidden=!order||order.step>=steps.length-1;
}
checkoutOpen.addEventListener('click',()=>{
  if(!preview||!picked.size)return;
  const selected=[...picked.values()];
  get('preview-summary').replaceChildren(...selected.map(p=>make('li',service(p)+' · '+variant(p)+' · '+price(p))));
  const totals=new Map();
  for(const p of selected){
    const [whole,fraction='']=String(p.price).split('.');
    const micros=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));
    totals.set(p.currency,(totals.get(p.currency)||0n)+micros);
  }
  get('preview-total').textContent='Total de prueba: '+[...totals].map(([currency,total])=>{
    const whole=(total/1000000n).toLocaleString('es-BO');
    const fraction=String(total%1000000n).padStart(6,'0').replace(/0+$/,'').padEnd(2,'0');
    return (currency==='BOB'?'Bs ':'')+whole+','+fraction+(currency==='BOB'?'':' '+currency);
  }).join(' + ');
  previewDialog.showModal();
});
get('preview-create').addEventListener('click',()=>{
  if(!preview||!previewDialog.open||!picked.size)return;
  order={reference:'DEMO-'+globalThis.crypto.randomUUID().slice(0,8).toUpperCase(),step:0};
  previewDialog.close();picked.clear();renderCart();render();renderTracking();get('selection-title').focus();
});
get('preview-advance').addEventListener('click',()=>{
  if(preview&&order&&order.step<steps.length-1){order.step++;renderTracking();}
});
search.addEventListener('input',render);category.addEventListener('change',render);mode.addEventListener('change',render);
get('mobile-order-open').addEventListener('click',()=>get('selection-title').focus({preventScroll:true}));
renderCart();
try {
  const response=await fetch('/api/shop/catalog',{credentials:'omit'});
  if(!response.ok)throw Error('catálogo no disponible');
  const payload=await response.json();
  if(!Array.isArray(payload.listings))throw Error('catálogo no válido');
  listings=payload.listings.filter(p=>p&&asText(p.name)&&asText(p.id)&&Object.hasOwn(availability,p.availability)&&
    ['stock','on_request'].includes(p.mode)&&['BOB','USD','USDT'].includes(p.currency)&&/^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,6})?$/.test(String(p.price))&&Number(p.price)>0)
    .map(p=>({...p,category:asText(p.category)||'Otros',description:asText(p.description),durationText:asText(p.durationText),guarantee:asText(p.guarantee)}));
  for(const value of [...new Set(listings.map(p=>p.category))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'es'))){
    const option=make('option',value);option.value=value;category.append(option);
  }
  preview=payload.mode==='preview';
  if(preview){
    get('shop-notice').textContent='Vista de prueba pública. '+(payload.examples?'El catálogo muestra productos, stock y precios ficticios. ':'Los productos publicados son solo para consulta. ')+'No se cobran ni entregan productos.';
    get('preview-order').hidden=false;renderCart();renderTracking();
  }
  loaded=true;render();
} catch {
  status.textContent='No se pudo cargar el catálogo. Vuelve a intentar más tarde.';
}
