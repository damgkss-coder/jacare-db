const get = id => document.getElementById(id);
const [catalog, status, search, category, mode, cart, details, title, body] =
  ['catalog','status','search','category','mode','cart','details','details-title','detail-body'].map(get);
const picked = new Map();
let listings = [], loaded = false, demoEnabled = false;
let demoOrder, demoRequest, demoBusy=false, demoError='';
const doneMessage={
  stock_unavailable:'El plan se agotó antes de confirmar el pedido. No se registró ningún cobro.',
  cost_changed:'Cambió la oferta y no pudimos confirmar tu pedido. No se registró ningún cobro.',
  quote_expired:'Venció el plazo para confirmar el pedido. Podés empezar de nuevo y revisar el precio.',
  supplier_review:'No pudimos confirmar tu pedido. Quedó para revisión, sin cobro ni entrega.',
};
const terminal=p=>p?.status==='delivered'||Object.hasOwn(doneMessage,p?.status);
const availability = {available:'Disponible',unavailable:'Agotado',confirmation_required:'Confirmaremos disponibilidad al crear el pedido'};
const fold = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const make = (tag,text,className) => {
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(className)el.className=className;
  return el;
};
const bolivianos=new Intl.NumberFormat('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2});
const price = p => p.currency==='BOB'?'Bs '+bolivianos.format(Number(p.price)):p.price+' '+p.currency;
const locked=()=>demoBusy||demoOrder?.status==='pending_payment';
const button = (label, run, className) => {
  const el=make('button',label,className);
  el.type='button';el.addEventListener('click',run);return el;
};
function renderCart() {
  cart.replaceChildren();
  if(!picked.size){cart.append(make('li','Aún no añadiste productos.'));return;}
  for(const p of picked.values()){
    const item=make('li');
    const remove=button('Quitar',()=>{picked.delete(p.id);renderCart();render();renderDemo();},'quiet');
    remove.disabled=locked();
    item.append(make('span',p.name+' · '+p.variant+' · '+price(p)),remove);
    cart.append(item);
  }
}
function showDetails(p) {
  title.textContent=p.name;
  body.replaceChildren(make('p',p.variant||p.category),make('p',p.description||'Consulta las condiciones antes de solicitarlo.'),
    make('p',availability[p.availability],'tag'),make('p',price(p),'price'));
  details.showModal();
}
function render() {
  if(!loaded)return;
  const q=fold(search.value.trim());
  const matches=listings.filter(p=>(!category.value||p.category===category.value)&&(!mode.value||p.mode===mode.value)&&
    (!q||fold([p.name,p.category,p.variant,p.description].join(' ')).includes(q)));
  status.textContent=matches.length ? matches.length+' producto'+(matches.length===1?'':'s') :
    listings.length?'No hay resultados para estos filtros.':'Todavía no hay productos publicados.';
  const articles=matches.map(p=>{
    const card=make('article',undefined,'card'),actions=make('div',undefined,'actions');
    actions.append(button('Ver detalles',()=>showDetails(p),'quiet'));
    const add=button(picked.has(p.id)?'Plan elegido':'Elegir este plan',()=>{
      if(demoEnabled){picked.clear();if(terminal(demoOrder)){demoOrder=null;demoRequest=null;}}
      picked.set(p.id,p);renderCart();render();renderDemo();
      if(demoEnabled)get('demo-checkout-title').focus();
    },'add');
    add.disabled=locked()||p.availability==='unavailable'||picked.has(p.id);
    if(p.availability!=='unavailable')actions.append(add);
    card.append(make('p',p.category,'sub'),make('h2',p.name),make('p',p.variant||'', 'sub'),make('p',price(p),'price'),
      make('p',availability[p.availability],'tag'),actions);
    return card;
  });
  catalog.replaceChildren(...articles);
}
async function readCatalog() {
  const response=await fetch('/api/shop/catalog',{credentials:'omit'});
  if(!response.ok)throw Error('Catálogo no disponible.');
  const data=await response.json();
  listings=data.listings;demoEnabled=data.demoCheckout===true;
}
async function demoAction(path, data){
  if(demoBusy)return;
  demoBusy=true;demoError='';renderCart();render();renderDemo();
  try{
    const response=await fetch('/api/shop/demo/'+path,{method:'POST',credentials:'omit',
      headers:{'Content-Type':'application/json','X-Jacare-Request':'1'},body:JSON.stringify(data)});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'No se pudo completar la prueba.');
    demoOrder=result;
    if(terminal(result)){
      picked.delete(demoRequest.productId);
      renderCart();await readCatalog();render();
    }
  }catch(error){demoError=error.message||'No se pudo completar la prueba.';}
  finally{demoBusy=false;renderCart();render();renderDemo();}
}
function renderDemo(){
  if(!demoEnabled)return;
  get('demo-checkout').hidden=false;
  const area=get('demo-checkout-actions'),message=get('demo-checkout-status');
  const step=demoOrder?.status==='delivered'?2:demoOrder?.status==='pending_payment'||terminal(demoOrder)?1:0;
  [...get('order-progress').children].forEach((item,index)=>{
    item.removeAttribute('aria-current');
    if(index===step)item.setAttribute('aria-current','step');
    item.classList.toggle('done',index<step);
  });
  area.replaceChildren();
  const add=(label,action)=>{const el=button(label,action,'add');el.disabled=demoBusy;area.append(el);};
  const product=[...picked.values()].find(p=>p.availability!=='unavailable');
  if(terminal(demoOrder)){
    message.textContent=demoOrder.status==='delivered'
      ? 'Pedido de prueba entregado. Tu código de demostración: '+demoOrder.delivery+'.'
      : doneMessage[demoOrder.status];
    add('Empezar otra prueba',()=>{demoOrder=null;demoRequest=null;demoError='';renderDemo();});
  }else if(demoOrder?.status==='pending_payment'){
    message.textContent=demoOrder.name+' · Total '+price(demoOrder)+'. Esperando el pago simulado.';
    add('Confirmar pago simulado',()=>demoAction('pay',{orderId:demoOrder.id}));
  }else if(product){
    message.textContent=product.name+' · '+product.variant+' · Total '+price(product)+'.';
    add('Continuar al pago de prueba',()=>{
      if(demoRequest?.productId!==product.id)demoRequest={productId:product.id,requestId:crypto.randomUUID()};
      return demoAction('order',demoRequest);
    });
  }else message.textContent='Elegí un plan para ver el resumen.';
  if(demoError)message.textContent+=' '+demoError;
}
search.addEventListener('input',render);category.addEventListener('change',render);mode.addEventListener('change',render);
renderCart();
try {
  await readCatalog();
  for(const value of [...new Set(listings.map(p=>p.category))].sort((a,b)=>a.localeCompare(b,'es'))){
    const option=make('option',value);option.value=value;category.append(option);
  }
  loaded=true;render();renderDemo();
} catch {
  status.textContent='No se pudo cargar el catálogo. Vuelve a intentar más tarde.';
}
