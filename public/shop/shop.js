const get = id => document.getElementById(id);
const [catalog, status, search, category, mode, cart, details, title, body] =
  ['catalog','status','search','category','mode','cart','details','details-title','detail-body'].map(get);
const picked = new Map();
let listings = [], loaded = false;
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
    item.append(make('span',p.name+' · '+price(p)),button('Quitar',()=>{picked.delete(p.id);renderCart();render();},'quiet'));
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
    const add=button(picked.has(p.id)?'En mi selección':'Añadir a selección',()=>{picked.set(p.id,p);renderCart();render();},'add');
    add.disabled=p.availability==='unavailable'||picked.has(p.id);
    if(p.availability!=='unavailable')actions.append(add);
    card.append(make('p',p.category,'sub'),make('h2',p.name),make('p',p.variant||'', 'sub'),make('p',price(p),'price'),
      make('p',availability[p.availability],'tag'),actions);
    return card;
  });
  catalog.replaceChildren(...articles);
}
search.addEventListener('input',render);category.addEventListener('change',render);mode.addEventListener('change',render);
renderCart();
try {
  const response=await fetch('/api/shop/catalog',{credentials:'omit'});
  if(!response.ok)throw Error('catálogo no disponible');
  ({listings}=await response.json());
  for(const value of [...new Set(listings.map(p=>p.category))].sort((a,b)=>a.localeCompare(b,'es'))){
    const option=make('option',value);option.value=value;category.append(option);
  }
  loaded=true;render();
} catch {
  status.textContent='No se pudo cargar el catálogo. Vuelve a intentar más tarde.';
}
