const get = id => document.getElementById(id);
const [catalog, status, search, category, mode, cart, details, title, body] =
  ['catalog','status','search','category','mode','cart','details','details-title','detail-body'].map(get);
const picked = new Map();
let listings = [], loaded = false, demoEnabled = false;
let demoOrder, demoRequest, demoBusy=false, demoError='';
const doneMessage={
  stock_unavailable:'Ya no queda stock. No se generó una venta ni se entregó un código.',
  cost_changed:'Cambió el costo del proveedor. El pedido se detuvo sin cargo ni entrega.',
  quote_expired:'Venció la cotización. Iniciá otra prueba para verificar de nuevo el stock.',
  supplier_review:'El proveedor no confirmó la entrega. El pedido quedó para revisión, sin cargo ni código.',
};
const terminal=p=>p?.status==='delivered'||Object.hasOwn(doneMessage,p?.status);
const availability = {available:'Stock propio',unavailable:'Sin stock propio',confirmation_required:'Bajo pedido · por confirmar'};
const fold = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const make = (tag,text,className) => {
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(className)el.className=className;
  return el;
};
const price = p => p.price+' '+p.currency;
const button = (label, run, className) => {
  const el=make('button',label,className);
  el.type='button';el.addEventListener('click',run);return el;
};
function renderCart() {
  cart.replaceChildren();
  if(!picked.size){cart.append(make('li','Aún no añadiste productos.'));return;}
  for(const p of picked.values()){
    const item=make('li');
    item.append(make('span',p.name+' · '+price(p)),button('Quitar',()=>{picked.delete(p.id);renderCart();render();renderDemo();},'quiet'));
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
    const add=button(picked.has(p.id)?'En mi selección':'Añadir a selección',()=>{picked.set(p.id,p);renderCart();render();renderDemo();},'add');
    add.disabled=p.availability==='unavailable'||picked.has(p.id);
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
  demoBusy=true;demoError='';renderDemo();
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
  finally{demoBusy=false;renderDemo();}
}
function renderDemo(){
  if(!demoEnabled)return;
  get('demo-checkout').hidden=false;
  const area=get('demo-checkout-actions'),message=get('demo-checkout-status');
  area.replaceChildren();
  const add=(label,action)=>{const el=button(label,action,'add');el.disabled=demoBusy;area.append(el);};
  const product=[...picked.values()].find(p=>p.availability!=='unavailable');
  if(terminal(demoOrder)){
    message.textContent=demoOrder.status==='delivered'
      ? 'Pago simulado confirmado. Entrega: '+demoOrder.delivery+'. Venta ficticia registrada y stock actualizado.'
      : doneMessage[demoOrder.status];
    add('Empezar otra prueba',()=>{demoOrder=null;demoRequest=null;demoError='';renderDemo();});
  }else if(demoOrder?.status==='pending_payment'){
    message.textContent='Pedido creado: '+demoOrder.name+' · '+price(demoOrder)+'. Pendiente de pago simulado.';
    add('Confirmar pago simulado',()=>demoAction('pay',{orderId:demoOrder.id}));
  }else if(product){
    message.textContent=product.name+' · '+price(product);
    add('Crear pedido de prueba',()=>{
      if(demoRequest?.productId!==product.id)demoRequest={productId:product.id,requestId:crypto.randomUUID()};
      return demoAction('order',demoRequest);
    });
  }else message.textContent='Añade un producto ficticio a tu selección.';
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
