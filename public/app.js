import {accountMessage,whatsappLink} from './account-messages.js';
import {comboCents,comboTotals} from './combo-plan.js';
// JACARE CENTRAL: vistas, formularios y llamadas autenticadas al backend.
const $=s=>document.querySelector(s),app=$('#app'),modal=$('#modal');
let binanceQuote=null;
let state=null,summary=null,usersData=null,page=/(?:^|[?&])soporte=1(?:&|$)/.test(window.location?.search||'')?'support':'overview',search='',providerFilter='',providerConnectionFilter='',offerAvailabilityFilter='',linkReviewOnly=false,saleSearch='',saleUser='',reportMonth='';
const names={overview:'Resumen',sales:'Ventas',accounts:'Cuentas',capital:'Capital',comboGenerator:'Generador de combos',finance:'Control financiero',providers:'Distribuidores',prices:'Catálogo de precios',users:'Usuarios',support:'Soporte de revendedores',settings:'Ajustes'};
// Los vendedores solo ven sus ventas, cuentas y el catálogo; el usuario madre ve todo.
const isSeller=()=>state?.me?.role==='seller';
const navNames=()=>isSeller()?{overview:'Mi resumen',sales:'Mis ventas',accounts:'Mis cuentas',finance:'Control financiero',portal:'Portal de servicios',support:'Mis solicitudes de soporte'}:names;
const userName=id=>id==='admin'||!id?'Administrador':(state.users||[]).find(u=>u.id===id)?.name||'Usuario eliminado';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));
const date=s=>s?new Date(s.length===10?s+'T12:00:00Z':s).toLocaleDateString('es-BO',{timeZone:'America/La_Paz'}):'Sin verificar';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const days=s=>Math.round((Date.parse(s+'T12:00:00Z')-Date.parse(today()+'T12:00:00Z'))/86400000);
const currency=c=>({BOB:'Bs',USDT:'USDT',CREDIT:'créditos',USD:'USD',PEN:'S/'}[c]||c);
const opt=(v,label,selected)=>`<option value="${esc(v)}" ${String(v)===String(selected)?'selected':''}>${esc(label)}</option>`;
const button=(action,label,id='',extra='')=>`<button type="button" data-action="${action}" data-id="${esc(id)}" ${extra}>${label}</button>`;
const isReversed=id=>state.operations.some(o=>o.reverses===id);
const openOfferGroups=new Set();
const offerSearchKey=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').trim().replace(/\s+/g,' ').toLowerCase();
const provider=id=>state.providers.find(p=>p.id===id),wallet=id=>state.wallets.find(w=>w.id===id);
const activeWallets=()=>state.wallets.filter(w=>!w.archived),activeProviders=()=>state.providers.filter(p=>!p.archived);
const walletOptions=(selected,filter=()=>true)=>activeWallets().filter(filter).map(w=>opt(w.id,`${w.name} · ${currency(w.currency)}`,selected)).join('');
const providerDisplayName=p=>p?.chargePolicy?.key==='luffy'?'Luffy Store':p?.name||'';
const providerOptions=selected=>activeProviders().map(p=>opt(p.id,providerDisplayName(p),selected)).join('');
// Cantidades enteras: el mínimo también debe ser entero para evitar stepMismatch.
const integer=(name,label,value,min,max)=>`<label>${label}<input name="${name}" type="number" min="${min}" max="${max}" step="1" value="${esc(value)}" required></label>`;
const amount=(name,label,value='',required=true)=>`<label>${label}<input name="${name}" type="number" min="${required?'0.000001':'0'}" step="0.000001" value="${esc(value)}" ${required?'required':''}></label>`;
const field=(name,label,value='',type='text',required=false)=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="${type==='url'?2048:150}" ${required?'required':''}></label>`;
const textfield=(name,label,value='')=>`<label class="full">${label}<textarea name="${name}" maxlength="2000">${esc(value)}</textarea></label>`;
const select=(name,label,options)=>`<label>${label}<select name="${name}">${options}</select></label>`;
const submit=label=>`<p class="error full" id="form-error" role="alert"></p><div class="actions full"><button class="primary">${label}</button>${button('close','Cancelar')}</div>`;
const mobileEntry=()=>window.location?.pathname==='/mobile';
const appearanceControl=()=>mobileEntry()?`<label class="appearance-control"><span>Tema</span><select data-appearance aria-label="Apariencia"><option value="system">Automático</option><option value="light">Claro</option><option value="dark">Oscuro</option></select></label>`: '';
const centralMark=()=>`<span class="central-mark" aria-hidden="true"><img src="/jacare-central.svg" alt="" width="44" height="44"></span>`;
const head=(title,sub,action='')=>`<div class="page-head"><div><div class="eyebrow">JACARE CENTRAL / ${navNames()[page]||''}</div><h1>${title}</h1><p class="muted">${sub}</p></div>${action}</div>`;
const empty=text=>`<div class="empty">${text}</div>`;
function toast(message){$('#toast').textContent=message;$('#toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').hidden=true,6500);}
const accountSessionKey='jacare.account-session.v1';
const otherAccountPage=()=>/(?:^|[?&])otra-cuenta(?:=[^&]*)?(?:&|$)/.test(window.location?.search||'');
const validAccountScope=id=>typeof id==='string'&&/^(?:admin|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(id);
let accountScope='';
try{const id=sessionStorage.getItem(accountSessionKey);if(validAccountScope(id))accountScope=id;}catch{}
function keepAccountScope(id=''){
  accountScope=validAccountScope(id)?id:'';
  try{if(accountScope)sessionStorage.setItem(accountSessionKey,accountScope);else sessionStorage.removeItem(accountSessionKey);}catch{}
}
function accountHeaders(path,data){
  const headers=data===undefined?{}:{'Content-Type':'application/json','X-Jacare-Request':'1'};
  if(path==='login')headers['X-Jacare-Session']='login';
  else{
    if(accountScope)headers['X-Jacare-Session']=accountScope;
    if(validAccountScope(state?.me?.id))headers['X-Jacare-Actor']=state.me.id;
  }
  return headers;
}
async function api(path,data,method=data===undefined?'GET':'POST'){
  let response;try{response=await fetch('/api/'+path,{method,headers:accountHeaders(path,data),body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(45000)});}catch{throw Error('No se pudo conectar. Si estabas guardando una venta, reintenta el mismo formulario para evitar duplicados.');}
  const result=await response.json();
  if(!response.ok){
    if(path!=='login'&&(response.status===401||result.code==='session_changed')){
      const changed=result.code==='session_changed';
      if(!changed)keepAccountScope();
      state=null;login();
      if(changed){const message='La sesión cambió. Volvé a iniciar sesión con la cuenta correcta en esta pestaña.';$('#login-error').textContent=message;throw Error(message);}
    }
    throw Error(result.error||'No se pudo completar la solicitud.');
  }
  if(path==='login')keepAccountScope(result.user?.id);
  return result;
}
function login(){resetSupport();userSalesScope=null;resetComboPlans();resetFinanceBudget();openBudgetHistory.clear();resellerEpoch++;resellerData=null;resellerBusy=false;resellerError='';salesView='standard';resetAccountViews();sellerFinanceMonth='';clearResellerSecret();portalVisibleRows=[];portalData=null;portalEpoch++;portalBusy=false;portalError='';portalQuery='';portalType='';portalStock='';portalPage=0;priceReview=null;priceRunId=null;priceReviewEpoch++;hideAccountSecrets();if(modal.open)modal.close();app.innerHTML=`<section class="panel login">${centralMark()}<h1>Jacaré Central</h1><p class="help">Panel privado de cuentas, ventas y distribuidores.</p><form id="login-form"><label>Usuario<input name="username" autocomplete="username" required maxlength="60"></label><label>Contraseña<input name="password" type="password" autocomplete="current-password" required maxlength="256"></label><label>Código de autenticación o recuperación (si activaste 2FA)<input name="secondFactor" type="password" autocomplete="one-time-code" maxlength="32" placeholder="Opcional"></label><button class="primary">Entrar al panel</button><p id="login-error" class="error login-status" role="alert"></p></form>${appearanceControl()}</section>`;$('#ai-toggle').hidden=true;$('#ai-panel').hidden=true;window.jacareChat?.setSession(null);}
async function loadUsers(){usersData=await api('users'+(reportMonth?'?month='+reportMonth:''));}
async function reload(){[state,summary]=await Promise.all([api('state'),api('report'+(reportMonth?'?month='+reportMonth:''))]);if(!Object.keys(navNames()).includes(page))page='overview';if(page==='users'&&!isSeller())await loadUsers();if(!isSeller())resetFinanceBudget();if(onResellerAccounts()){resellerEpoch++;resellerData=null;resellerBusy=false;resellerError='';}render();if(!binanceQuote)refreshBinance();}
function render(){
  hideAccountSecrets();
  if(!state)return login();
  app.innerHTML=`<header><div class="topbar"><div class="brand">${centralMark()}<div>${isSeller()?'JACARE «'+esc(state.me.name)+'»<small>PANEL DE VENTAS</small>':'JACARÉ CENTRAL<small>PANEL ADMINISTRATIVO</small>'}</div></div><div class="top-actions">${appearanceControl()}${state.me?`<span class="pill">${esc(state.me.name)}${isSeller()?'':' · administrador'}</span>`:''}<span class="pill${isSeller()?'':' commercial-rate'}">Tasa comercial: 1 USDT = ${money(state.settings.rate)} Bs</span><div class="refresh-group">${isSeller()?'':`<span class="market-rate-badge" data-market-rate="compact">${esc(marketRateText(binanceQuote,true))}</span>`}${button(page==='support'?'support-refresh':page==='portal'?'portal-refresh':resellerViewActive()?'reseller-refresh':'refresh','↻ Actualizar')}</div>${isSeller()?button('my-password','Mi contraseña'):''}${button('logout','Salir')}</div></div><nav id="central-navigation" aria-label="Navegación principal">${Object.entries(navNames()).map(([id,name])=>button('nav',name,id,`class="${page===id?'active':''}" ${page===id?'aria-current="page"':''}`)).join('')}</nav>${mobileEntry()?'<button type="button" class="mobile-menu-toggle" data-mobile-menu aria-controls="central-navigation" aria-expanded="false"><span aria-hidden="true">•••</span>Más</button>':''}</header><main>${state.demo?'<div class="notice warning">DEMO TEMPORAL · Los datos se borran al reiniciar. No registres información real. Jack está desactivado.</div>':''}${({overview,sales,accountsView,capitalView,comboGenerator:comboGeneratorView,finance,providersView,prices:priceCatalogView,portal:sellerPortalView,usersView,support:supportView,settings})[({accounts:'accountsView',capital:'capitalView',providers:'providersView',users:'usersView'}[page]||page)]()}</main>`;
  if(page==='support'){renderSupportRows();if(!supportData&&!supportBusy&&!supportError)loadSupport();}
  if(page==='comboGenerator'&&!isSeller()){renderComboPlanTotals();renderComboPlanList();if(!comboPlans&&!comboLoading&&!comboError)loadComboPlans();}
  if(page==='prices'&&!isSeller()){syncReviewClock();renderPriceRows();if(!priceReview&&!priceReviewBusy)refreshPriceCatalog();}
  if(page==='portal'&&isSeller()){renderPortalRows();if(!portalData&&!portalBusy)loadSellerPortal();}
  if(resellerViewActive()){renderResellerRows();renderSellerFinance();renderResellerAccounts();if(!resellerData&&!resellerBusy&&!resellerError)loadResellerSales();}
  if(['overview','finance'].includes(page)&&!isSeller()){renderFinanceBudget();if(!financeBudget&&!financeBudgetBusy&&!financeBudgetError)loadFinanceBudget();}
  $('#ai-toggle').hidden=isSeller();
  window.jacareChat?.setSession(isSeller()?null:state.me?.id, payload=>api('chat',payload));
}
const comboBlankItem=()=>({name:'',providerId:'',duration:'',accountType:'',cost:'',standalone:''});
const comboProviderOptions=id=>opt('','Por confirmar',id)+(id&&!activeProviders().some(p=>p.id===id)?opt(id,'Proveedor no disponible',id):'')+providerOptions(id);
const comboNew=()=>({id:crypto.randomUUID(),version:0,name:'',duration:'1 mes',items:[comboBlankItem(),comboBlankItem()],finalPrice:'',targetProfit:'20'});
let comboDraft=null,comboPlans=null,comboError='',comboLoading=false,comboSaving=false,comboEpoch=0,comboSearch='';
function resetComboPlans(){comboEpoch++;comboDraft=null;comboPlans=null;comboError='';comboLoading=false;comboSaving=false;comboSearch='';}
const comboBs=cents=>cents==null?'—':'Bs '+money(cents/100);
const comboAmountField=(name,label,value,required=true)=>'<label>'+label+'<input name="'+name+'" type="text" inputmode="decimal" maxlength="9" value="'+esc(value)+'" '+(required?'required':'')+'></label>';
function comboGeneratorView(){
  if(!comboDraft)comboDraft=comboNew();
  const d=comboDraft;
  return head('Generador de combos','Arma una plantilla sin registrar una venta ni mover saldos.')+
    '<section class="panel"><h2>Combos guardados</h2>'+
    '<label>Buscar combo<input type="search" id="combo-plan-search" maxlength="100" value="'+esc(comboSearch)+'" placeholder="Nombre o servicio"></label>'+
    '<div id="combo-plan-list" class="gap"></div></section>'+
    '<section class="panel gap"><h2>'+(d.version?'Editar combo':'Nuevo combo')+'</h2><form id="combo-plan-form" class="form">'+
    field('name','Nombre del combo',d.name,'text',true)+field('duration','Duración',d.duration,'text',true)+
    '<div class="full combo-plan-rows">'+d.items.map((row,i)=>
      '<fieldset class="combo-plan-row"><legend>Servicio '+(i+1)+'</legend>'+
      '<div class="form full">'+field('item-name-'+i,'Servicio o variante',row.name,'text',true)+
      select('item-provider-'+i,'Proveedor',comboProviderOptions(row.providerId||''))+
      field('item-duration-'+i,'Duración del servicio (si difiere)',row.duration||'')+
      field('item-type-'+i,'Tipo de cuenta (perfil, completa…)',row.accountType||'')+'</div>'+
      comboAmountField('item-cost-'+i,'Costo (Bs)',row.cost)+comboAmountField('item-sale-'+i,'Venta por separado (Bs)',row.standalone)+
      (d.items.length>2?button('combo-plan-remove','Quitar',String(i),'aria-label="Quitar servicio '+(i+1)+'"'):'')+
      '</fieldset>').join('')+'</div>'+
    '<div class="actions full">'+(d.items.length<10?button('combo-plan-add','＋ Añadir servicio'):'')+'</div>'+
    comboAmountField('targetProfit','Ganancia objetivo (Bs)',d.targetProfit,false)+
    comboAmountField('finalPrice','Precio final del combo (Bs)',d.finalPrice)+
    '<div class="actions full">'+button('combo-plan-round','Usar sugerencia redondeada')+'</div>'+
    '<div class="notice full" id="combo-plan-totals" aria-live="polite"></div>'+
    '<p class="help full">La sugerencia suma costo y objetivo y baja al múltiplo de Bs 5. La ganancia real puede quedar por debajo del objetivo; el precio es editable. No incluye comisiones.</p>'+
    '<p class="error full" role="alert" id="combo-plan-error"></p><div class="actions full">'+
    '<button type="submit" class="primary" '+(comboSaving?'disabled':'')+'>Guardar combo</button>'+button('combo-plan-new','Nuevo combo')+
    '</div></form></section>';
}
function collectComboPlan(form){
  const value=name=>form.elements[name]?.value??'';
  const d=comboDraft;
  return {id:d.id,version:d.version,name:value('name'),duration:value('duration'),
    items:d.items.map((_,i)=>({name:value('item-name-'+i),providerId:value('item-provider-'+i),duration:value('item-duration-'+i),
      accountType:value('item-type-'+i),cost:value('item-cost-'+i),standalone:value('item-sale-'+i)})),
    finalPrice:value('finalPrice'),targetProfit:value('targetProfit')};
}
function renderComboPlanTotals(){
  const target=$('#combo-plan-totals');if(!target||!comboDraft)return;
  const {cost,standalone,standaloneMargin,discount,margin,suggested}=comboTotals(comboDraft.items,comboDraft.finalPrice,comboDraft.targetProfit);
  const stats=[['Costo total',cost],['Venta por separado',standalone],['Ganancia sin descuento',standaloneMargin],
    ['Precio sugerido',suggested],[discount!==null&&discount<0?'Sobreprecio frente al precio por separado':'Ahorro del cliente',discount!==null?Math.abs(discount):null],
    ['Ganancia con el combo',margin]];
  target.innerHTML='<dl class="combo-plan-summary">'+stats.map(([term,value])=>'<div><dt>'+term+'</dt><dd>'+comboBs(value)+'</dd></div>').join('')+'</dl>'+
    (margin!==null&&margin<0?'<strong>Este precio queda por debajo del costo.</strong>':'');
}
function renderComboPlanList(){
  const target=$('#combo-plan-list');if(!target)return;
  if(comboLoading&&!comboPlans){target.textContent='Cargando combos…';return;}
  if(comboError){target.innerHTML='<p class="error">'+esc(comboError)+'</p>'+button('combo-plan-list-refresh','Reintentar');return;}
  const query=offerSearchKey(comboSearch);
  const plans=(comboPlans||[]).filter(x=>offerSearchKey(x.name+' '+x.items.map(i=>i.name).join(' ')).includes(query));
  if(!plans.length){target.textContent=query?'No se encontraron combos.':'Todavía no guardaste combos.';return;}
  target.innerHTML='<ul class="combo-plan-list">'+plans.map(p=>'<li>'+button('combo-plan-open',esc(p.name),p.id)+' <small>'+esc(p.duration)+' · '+comboBs(comboCents(p.finalPrice))+'</small></li>').join('')+'</ul>';
}
async function loadComboPlans(){
  if(comboLoading||page!=='comboGenerator'||isSeller())return;
  const epoch=comboEpoch;comboLoading=true;comboError='';renderComboPlanList();
  try{const result=await api('combo-plans');if(epoch===comboEpoch)comboPlans=Array.isArray(result.plans)?result.plans:[];}
  catch(err){if(epoch===comboEpoch)comboError=err.message;}
  finally{if(epoch===comboEpoch){comboLoading=false;renderComboPlanList();}}
}
async function saveComboDraft(form){
  if(page!=='comboGenerator'||isSeller()||comboSaving)return;
  const epoch=comboEpoch;
  comboDraft=collectComboPlan(form);comboSaving=true;
  try{
    const result=await api('combo-plans',comboDraft);
    if(epoch!==comboEpoch)return;
    comboDraft=result.plan;
    comboPlans=null;comboError='';comboSaving=false;
    await reload();toast('Combo guardado. No se registró una venta.');
  }finally{if(epoch===comboEpoch)comboSaving=false;}
}
function comboPlanAction(action,id){
  if(page!=='comboGenerator'||isSeller()||comboSaving)return;
  if(action==='combo-plan-list-refresh')return loadComboPlans();
  const form=$('#combo-plan-form');
  if(!form)return;
  comboDraft=collectComboPlan(form);
  if(action==='combo-plan-open'){
    const selected=(comboPlans||[]).find(p=>p.id===id);
    if(!selected)return;
    comboDraft={...selected,items:selected.items.map(row=>({...row}))};
  }else if(action==='combo-plan-new')comboDraft=comboNew();
  else if(action==='combo-plan-add'&&comboDraft.items.length<10)comboDraft.items.push(comboBlankItem());
  else if(action==='combo-plan-remove'&&comboDraft.items.length>2&&/^\d+$/.test(id)&&Number(id)<comboDraft.items.length)comboDraft.items.splice(Number(id),1);
  else if(action==='combo-plan-round'){
    const {suggested}=comboTotals(comboDraft.items,comboDraft.finalPrice,comboDraft.targetProfit);
    if(suggested===null||suggested<=0){$('#combo-plan-error').textContent='Completa los costos y la ganancia objetivo para calcular un precio mayor a cero.';return;}
    if(suggested>=100000000){$('#combo-plan-error').textContent='La sugerencia supera el máximo admitido.';return;}
    comboDraft.finalPrice=(suggested/100).toFixed(2);
    form.elements.finalPrice.value=comboDraft.finalPrice;
    $('#combo-plan-error').textContent='';
    renderComboPlanTotals();return;
  }else return;
  render();
  $('#combo-plan-form input[name="name"]')?.focus();
}

let resellerData=null,resellerBusy=false,resellerEpoch=0,resellerError='',salesView='standard',userSalesScope=null;
const onAssignedSales=()=>page==='sales'&&(isSeller()||salesView==='assigned');
const salesSwitcher=()=>`<div class="actions gap" aria-label="Vistas de ventas">${button('sales-view','Registro habitual','standard',`aria-pressed="${!onAssignedSales()}" class="${onAssignedSales()?"":"primary"}"`)}${button('sales-view','Revendedores','assigned',`aria-pressed="${onAssignedSales()}" class="${onAssignedSales()?"primary":""}"`)}</div>`;
const resellerBs=value=>value==null?'—':money(value)+' Bs';
function userSalesFilterBanner(){
  return !userSalesScope||isSeller()?'':`<div class="notice"><b>${esc(userSalesScope.name)}</b> · ${userSalesScope.month?esc(userSalesScope.month):'Todo el historial'} ${button('user-sales-clear','Quitar filtro')}${button('nav','Volver a Usuarios','users')}</div>`;
}
const inUserSalesMonth=date=>!userSalesScope?.month||String(date||'').slice(0,7)===userSalesScope.month;
function resellerSalesView(){
  return head(isSeller()?'Mis ventas':'Ventas de revendedores',isSeller()?'Registra la venta después de cobrar al cliente.':'Consulta las ventas registradas y anota el origen y tu costo interno.',
    isSeller()?button('seller-manual','＋ Registrar venta','','class="primary"'):'')+(isSeller()?'':salesSwitcher()+userSalesFilterBanner())
    +`<section class="panel"><p id="reseller-status" class="help" role="status"></p><div id="reseller-rows"></div></section>`;
}
const sellerFinanceActive=()=>page==='finance'&&isSeller();
const resellerViewActive=()=>onAssignedSales()||sellerFinanceActive()||onResellerAccounts();
const resellerPhoneCountries=[['591','Bolivia +591'],['51','Perú +51'],['54','Argentina +54'],['55','Brasil +55'],['56','Chile +56'],['57','Colombia +57'],['52','México +52'],['34','España +34'],['1','EE. UU. / Canadá +1'],['other','Otro / número completo']];
const resellerTypes=['Individual','Perfil','Cuenta completa','Activación en tu cuenta','Otro'];
const sellLink=phone=>/^\+[1-9]\d{6,14}$/.test(phone||'')?`<a href="https://wa.me/${phone.slice(1)}" target="${mobileEntry()?'_self':'_blank'}" rel="noopener noreferrer">Abrir WhatsApp</a>`:'';
function resellerLegacyRows(){
  const byOperation=new Map();
  for(const a of state.accounts||[]){
    if(a.saleId&&!a.cancelled&&!a.archived&&!byOperation.has(a.saleId))byOperation.set(a.saleId,a);
  }
  return (state.operations||[]).filter(o=>o.type==='sale'&&!isReversed(o.id)).map(o=>{
    const a=byOperation.get(o.id);
    return {id:o.id,legacy:true,product:o.product,clientName:o.client?.name,clientPhone:o.client?.phone,date:o.saleDate||o.date,
      expiresAt:o.expiresAt,serviceType:o.serviceType,retailBs:o.pricePending?null:(o.incomeBOB??((o.receivedCurrency||'BOB')==='BOB'?o.received:null)),
      wholesaleBs:o.costBOB??(o.costCurrency==='BOB'?o.cost:null),resellerMarginBs:o.pricePending?null:o.profitBOB,
      accountEmail:a?.username,hasPassword:!!a?.hasPassword&&a.ownerId===state.me?.id,legacyAccountId:a?.id};
  });
}
function finishedResellerRows(){
  return (resellerData?.sales||[]).filter(s=>s.retailBs!=null);
}
function resellerSharedRows(){
  const target=$('#reseller-rows'),status=$('#reseller-status');if(!target||!status)return;
  status.textContent=resellerError||(resellerBusy?'Consultando Central…':'');
  const seller=isSeller();
  const rows=[...finishedResellerRows(),...(seller?resellerLegacyRows():[])].filter(s=>seller||!userSalesScope||(s.resellerId===userSalesScope.id&&inUserSalesMonth(s.date))).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  if(!rows.length){target.innerHTML=(!resellerData&&resellerBusy)?'':empty('Todavía no hay ventas registradas.');return;}
  target.innerHTML=`<div class="table-wrap"><table><thead><tr><th>Producto / cliente</th>${seller?'':'<th>Revendedor</th><th>Distribuidor</th>'}
    <th>Fecha / vencimiento</th><th>${seller?'Cobro':'Él cobró al cliente'}</th><th>${seller?'Mi costo':'Costo que él registró'}</th><th>Ganancia del vendedor</th>
    ${seller?'':'<th>Mi costo / mi venta al revendedor</th><th>Mi ganancia bruta</th>'}<th>Contacto</th><th>Correo / contraseña del servicio</th><th>Detalle</th></tr></thead><tbody>${rows.map(s=>`
    <tr><td class="wide"><b>${esc(s.product)}</b><small>${esc(s.clientName||'Sin cliente')}</small>
    ${!seller&&s.accountLabel?`<small>${esc(s.accountLabel)}</small>`:''}</td>
    ${seller?'':`<td>${esc(s.resellerName)}</td><td>${esc(s.providerName||'Sin registrar')}</td>`}
    <td>${s.date?date(s.date):'—'}<small>${s.expiresAt?'Vence: '+date(s.expiresAt):'Sin vencimiento'}</small></td>
    <td>${resellerBs(s.retailBs)}</td><td>${resellerBs(s.wholesaleBs)}</td><td>${resellerBs(s.resellerMarginBs)}</td>
    ${seller?'':`<td><small>Mi costo: ${resellerBs(s.supplierCostBs)}</small><small>Mi precio: ${resellerBs(s.centralSaleBs)}</small></td>
    <td>${resellerBs(s.adminMarginBs)}${s.centralSaleBs==null&&s.adminMarginBs!=null?'<small>Según el costo declarado</small>':''}</td>`}
    <td>${s.clientPhone?`<small>${esc(s.clientPhone)}</small>${sellLink(s.clientPhone)}`:'—'}</td>
    <td class="wide"><small>${esc(s.accountEmail||'Sin correo guardado')}</small>
    ${s.hasPassword?button('reseller-detail','Ver contraseña',s.id,`data-reveal="1" ${s.legacy?'data-legacy="1"':''}`):'Sin contraseña guardada'}</td>
    <td><div class="actions">${button('reseller-detail','Ver detalle',s.id,s.legacy?'data-legacy="1"':'')}
    ${seller&&!s.legacy?button('support-send','Enviar soporte',s.id):''}
    ${seller?(canEditResellerSale(s)?button('seller-edit','Editar',s.id):''):button('reseller-cost','Origen y precios',s.id)+button('reseller-reconcile','Contabilizar en Jacaré',s.id)}</div>${!seller&&s.sellerReviewRequired?'<small class="warning">Corrección del revendedor · revisar precios y origen</small>':''}</td></tr>`).join('')}</tbody></table></div>`;
}
// Soporte: se carga únicamente al abrir la pestaña o actualizar manualmente.
let supportData=null,supportBusy=false,supportError='',supportEpoch=0;
function resetSupport(){supportEpoch++;supportData=null;supportBusy=false;supportError='';}
function supportView(){
  return head(isSeller()?'Mis solicitudes de soporte':'Soporte de revendedores',
    isSeller()?'Consulta tus solicitudes enviadas. Para crear una nueva, usa Enviar soporte en Mis ventas.':'Solicitudes vinculadas a las ventas del revendedor. Los mensajes y cuentas permanecen en Central.')+
    '<section class="panel"><div class="panel-top"><h2>Solicitudes de soporte</h2>'+button('support-refresh','Actualizar')+'</div><p id="support-status" class="help" role="status"></p><div id="support-rows"></div></section>';
}
const supportNotice=t=>({sent:'Aviso a Telegram enviado',pending:'Solicitud guardada · aviso no confirmado',unconfirmed:'Solicitud guardada · no se confirmó el aviso a Telegram',not_configured:'Solicitud guardada · Telegram no configurado'})[t.notice]||'Solicitud guardada';
function renderSupportRows(){
  const el=$('#support-rows'),status=$('#support-status');if(!el||!status)return;
  status.textContent=supportError||(supportBusy?'Consultando solicitudes…':'');
  const admin=!isSeller(),tickets=supportData?.tickets||[];
  el.innerHTML=tickets.map(t=>{
    const a=t.context||{};
    return `<article class="panel gap"><div class="panel-top"><h3>${esc(a.product||'Venta')}${a.serviceType?' · '+esc(a.serviceType):''}</h3><small>${esc(date(t.createdAt))}</small></div>
      ${admin?'<p><b>Revendedor:</b> '+esc(t.resellerName)+'</p>':''}
      <p><b>Mensaje:</b><br>${esc(t.message).replace(/\n/g,'<br>')}</p>
      <div class="form"><p><b>Cliente</b><br>${esc(a.clientName||'No registrado')}</p>
      <p><b>Contacto</b><br>${esc(a.clientPhone||'No registrado')}</p>
      <p><b>Correo del servicio</b><br>${esc(a.accountEmail||'No registrado')}</p>
      <p><b>Vencimiento</b><br>${a.expiresAt?date(a.expiresAt):'No registrado'}</p>
      ${admin?`<p><b>Distribuidor al solicitar</b><br>${esc(a.providerName||'No registrado')}</p><p><b>Cuenta asignada</b><br>${esc(a.accountLabel||a.accountId||'Venta manual')}</p>`:''}</div>
      <small>Referencia: ${esc(t.id)} · Venta: ${esc(t.saleId)}</small><small>${esc(supportNotice(t))}</small>
      ${admin?button('support-sale','Ver venta actual',t.saleId):''}</article>`;
  }).join('')||(!supportBusy&&!supportError?empty('No hay solicitudes de soporte.'):'');
}
async function loadSupport(){
  if(!state||page!=='support'||supportBusy)return;
  const epoch=++supportEpoch;supportBusy=true;supportError='';renderSupportRows();
  try{const data=await api('reseller-support');if(epoch===supportEpoch)supportData=data;}
  catch(err){if(epoch===supportEpoch)supportError=err.message;}
  finally{if(epoch===supportEpoch){supportBusy=false;renderSupportRows();}}
}
function supportForm(id){
  if(!isSeller())return;
  const sale=finishedResellerRows().find(s=>s.id===id&&s.resellerId===state.me.id);if(!sale)return;
  openModal('Enviar soporte',`<form id="reseller-support-form" class="form" data-id="${esc(crypto.randomUUID())}" data-sale-id="${esc(id)}">
    <p class="full"><b>${esc(sale.product)}</b><br>${esc(sale.accountEmail||sale.clientName||'Venta registrada')}</p>
    <label class="full">Describe el problema<textarea name="message" rows="5" maxlength="2000" required placeholder="¿Qué pasó con esta cuenta?"></textarea></label>
    <p class="help full">La solicitud llegará a Central vinculada a esta venta. No incluyas contraseñas ni códigos en el mensaje.</p>${submit('Enviar soporte')}</form>`);
}
let sellerFinanceMonth='',sellerFormClients=[];
function sellerFinanceView(){
  return head('Mi control financiero','Tus ventas registradas en bolivianos. Este resumen no muestra saldos ni aplica repartos.')
    +`<section class="panel"><div class="filters"><label>Período<input id="seller-finance-month" type="month" value="${esc(sellerFinanceMonth)}"></label></div><p id="reseller-finance-status" class="help" role="status"></p><div id="reseller-finance-totals" class="stats"></div><p class="help">El margen bruto es lo cobrado al cliente menos lo que te costó la venta. No incluye gastos adicionales ni el historial del formulario anterior.</p></section>`;
}
function renderSellerFinance(){
  const target=$('#reseller-finance-totals'),status=$('#reseller-finance-status');if(!target||!status)return;
  status.textContent=resellerError||(resellerBusy?'Cargando tus ventas…':'');
  if(!resellerData){target.innerHTML='';return;}
  const sales=resellerData.sales.filter(s=>s.retailBs!=null&&(!sellerFinanceMonth||s.date.startsWith(sellerFinanceMonth)));
  const total=key=>sales.reduce((sum,s)=>sum+Math.round(Number(s[key]||0)*100),0)/100;
  target.innerHTML=[['Ventas',sales.length],['Cobrado a clientes',resellerBs(total('retailBs'))],['Costo de las ventas',resellerBs(total('wholesaleBs'))],['Ganancia bruta',resellerBs(total('retailBs')-total('wholesaleBs'))]].map(([k,v])=>`<div class="card"><div class="card-label">${k}</div><div class="value">${v}</div></div>`).join('');
}
function savedSellerClients(){
  const seen=new Set();
  return [...(state.clients||[]),...(resellerData?.sales||[]).filter(s=>s.clientName).map(s=>({name:s.clientName,phone:s.clientPhone||''}))].filter(c=>{
    const key=(c.name||'').toLowerCase()+'|'+(c.phone||'');if(!c.name||seen.has(key))return false;seen.add(key);return true;
  });
}
const canEditResellerSale=s=>isSeller()&&s?.manual===true&&!s.legacy&&s.resellerId===state.me.id&&s.retailBs!=null;
function sellerManualForm(id=''){
  if(!isSeller())return;
  const sale=id?finishedResellerRows().find(s=>s.id===id):null;
  if(id&&!canEditResellerSale(sale))return toast('Esta venta histórica requiere revisión de administración.');
  const clients=sellerFormClients=savedSellerClients(),types=[...new Set([...resellerTypes,...(sale?.serviceType?[sale.serviceType]:[])])];
  const phone=sale?.clientPhone||'',country=phone?'other':'591';
  openModal(sale?'Editar venta':'Registrar venta',`<form id="seller-manual-form" class="form" data-id="${esc(sale?.id||crypto.randomUUID())}" ${sale?'data-edit="1" data-version="'+esc(sale.editVersion??0)+'"':''}>
    ${field('date','Fecha de la venta',sale?.date||today(),'date',true)}
    ${select('savedClient','Cliente guardado',opt('','Nuevo cliente','')+clients.map((c,i)=>opt(i,c.name,'')).join(''))}
    ${field('clientName','Nombre del cliente',sale?.clientName||'','text',true)}
    ${select('country','País',resellerPhoneCountries.map(([v,l])=>opt(v,l,country)).join(''))}${field('phone','Número de WhatsApp',phone,'tel')}
    ${field('product','Producto o servicio (escribilo manualmente)',sale?.product||'','text',true)}
    ${select('serviceType','Tipo de servicio',types.map(x=>opt(x,x,sale?.serviceType||'Individual')).join(''))}
    ${renewableField(sale?.renewability)}
    <label>Moneda del costo<input value="Bolivianos (Bs)" readonly></label>
    ${resellerAmount('wholesaleBs','Costo de la venta (Bs)',true,true,sale?.wholesaleBs??'')}
    ${resellerAmount('retailBs','Precio cobrado (Bs)',true,false,sale?.retailBs??'')}
    <label>Duración del servicio (días)<input name="durationDays" type="number" min="1" max="3650" step="1" value="${esc(sale?.durationDays??'')}" placeholder="Ej. 7, 15 o 30"></label>
    ${field('expiresAt','Fecha de vencimiento (manual)',sale?.expiresAt||'','date')}
    <div class="full actions"><p id="seller-expiry-hint" class="help" role="status">Indica la duración para ver una fecha de referencia.</p>${button('seller-expiry-use','Usar sugerencia','','hidden')}</div>
    <details class="full" ${sale?'open':''}><summary>Datos de acceso del servicio (opcional)</summary><div class="form">
      <label>Correo de la cuenta del servicio<input name="accountEmail" type="email" maxlength="254" autocomplete="off" value="${esc(sale?.accountEmail||'')}"></label>
      <label>Contraseña de la cuenta del servicio ${sale?.hasPassword?'(vacío = conservar)':''}<input name="accountPassword" type="password" maxlength="500" autocomplete="new-password"></label>
      ${sale?.hasPassword?'<label><input type="checkbox" name="clearPassword"> Eliminar contraseña guardada</label>':''}
      <p class="help full">Solo el revendedor que registra esta venta y administración pueden ver la contraseña. No ingreses la clave personal del cliente.</p></div>
    </details>
    ${sale?'<p class="help full">La corrección conserva el mismo registro y no vuelve a mover saldos. Administración revisará los cambios de precios si ya registró el origen de la venta.</p>':''}
    ${submit(sale?'Guardar cambios':'Guardar venta')}</form>`);
  if(sale)updateExpiryHint();
}
function expirySuggestion(day,duration){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day||'')||!/^\d{1,4}$/.test(duration||'')||Number(duration)<1||Number(duration)>3650)return '';
  const time=Date.parse(day+'T12:00:00Z');return Number.isFinite(time)?new Date(time+Number(duration)*86400000).toISOString().slice(0,10):'';
}
function updateExpiryHint(){
  const f=$('#seller-manual-form');if(!f)return;
  const due=expirySuggestion(f.querySelector('[name="date"]').value,f.querySelector('[name="durationDays"]').value);
  const b=f.querySelector('[data-action="seller-expiry-use"]');b.hidden=!due;b.dataset.due=due;
  $('#seller-expiry-hint').textContent=due?'Referencia: '+date(due)+'. Podés ingresar otra fecha.':'Indica la duración para ver una fecha de referencia.';
}
function resellerDetail(id,legacy=false){
  const s=legacy?(isSeller()?resellerLegacyRows().find(x=>x.id===id):null):finishedResellerRows().find(x=>x.id===id);if(!s)return;
  const linked=account(s.accountId||s.legacyAccountId),expiry=s.expiresAt||linked?.expiresAt||'';
  openModal('Detalle de la venta',`<div class="form"><p><b>Producto</b><br>${esc(s.product)}${s.serviceType?' · '+esc(s.serviceType):''}</p>
    ${isSeller()?'':`<p><b>Revendedor</b><br>${esc(s.resellerName)}</p><p><b>Distribuidor</b><br>${esc(s.providerName||'Sin registrar')}</p>`}
    <p><b>Cliente</b><br>${esc(s.clientName||'No registrado')}</p>
    <p><b>WhatsApp</b><br>${esc(s.clientPhone||'No registrado')}${s.clientPhone?' · '+sellLink(s.clientPhone):''}</p>
    <p><b>Fecha de venta</b><br>${date(s.date)}</p><div><b>Vencimiento</b><div class="expiry-date-badge">${dayBadge({expiresAt:expiry,cancelled:!!linked?.cancelled})}<span>${expiry?date(expiry):'No registrado'}${s.durationDays?' · '+esc(s.durationDays)+' días':''}</span></div></div>
    <p><b>Costo para el revendedor</b><br>${resellerBs(s.wholesaleBs)}</p><p><b>Precio cobrado</b><br>${resellerBs(s.retailBs)}</p>
    ${isSeller()?'':`<p><b>Mi costo privado</b><br>${resellerBs(s.supplierCostBs)}</p><p><b>Lo que le cobré al revendedor</b><br>${resellerBs(s.centralSaleBs)}</p><p><b>Mi ganancia bruta</b><br>${resellerBs(s.adminMarginBs)}${s.centralSaleBs==null&&s.adminMarginBs!=null?'<small>Según el costo declarado</small>':''}</p>`}
    <p><b>Correo del servicio</b><br>${esc(s.accountEmail||'No registrado')}</p>
    ${s.hasPassword?`<label>Contraseña del servicio<input id="reseller-secret-value" type="password" value="" placeholder="Oculta" readonly autocomplete="off">${button('reseller-secret','Mostrar contraseña',s.legacy?s.legacyAccountId:s.id,s.legacy?'data-legacy="1"':'')}</label>`:''}
    ${canEditResellerSale(s)?'<div class="full actions">'+button('seller-edit','Editar venta',s.id)+'</div>':''}
    ${!isSeller()&&s.sellerReviewRequired?`<div class="notice warning full">El revendedor corrigió este registro. Los importes de Central y las liquidaciones existentes no se cambiaron. Revisa origen y precios antes de marcar la revisión.</div><div class="actions full">${button('reseller-cost','Revisar origen y precios',s.id)}${button('reseller-edit-reviewed','Marcar revisión realizada',s.id,'data-version="'+esc(s.editVersion??0)+'"')}</div>`:''}
  </div>`);
}
function clearResellerSecret(){
  clearTimeout(clearResellerSecret.timer);
  const el=$('#reseller-secret-value'),b=modal.querySelector('[data-action="reseller-secret"]');
  if(el){el.type='password';el.value='';}
  if(b)b.textContent='Mostrar contraseña';
}
async function revealResellerSecret(id,legacy=false){
  const input=$('#reseller-secret-value');if(!input)return;
  if(input.value){clearResellerSecret();return;}
  const epoch=messageEpoch;
  const data=legacy?await api('accounts/secret',{id}):await api('reseller-sales/'+encodeURIComponent(id)+'/secret',{});
  if(epoch!==messageEpoch||!modal.open||document.hidden||$('#reseller-secret-value')!==input)return;
  input.value=data.password;input.type='text';modal.querySelector('[data-action="reseller-secret"]').textContent='Ocultar contraseña';
  clearResellerSecret.timer=setTimeout(clearResellerSecret,30000);
}
const supplierCostCurrencies=['BOB','USD','USDT'];
const costMicro=value=>{
  const m=/^(\d{1,12})(?:[.,](\d{1,6}))?$/.exec(String(value??'').trim());
  return m?BigInt(m[1])*1000000n+BigInt((m[2]||'').padEnd(6,'0')):null;
};
function supplierCostEquivalent(amount,currency,rate){
  const a=costMicro(amount);if(a===null)return null;
  if(currency==='BOB')return Number((a+5000n)/10000n)/100;
  const r=costMicro(rate);if(!r||!supplierCostCurrencies.includes(currency))return null;
  return Number((a*r+5000000000n)/10000000000n)/100;
}
function updateSupplierCostPreview(){
  const form=$('#reseller-cost-form'),preview=$('#supplier-cost-preview');if(!form||!preview)return;
  const code=form.querySelector('[name="supplierCurrency"]').value,foreign=code!=='BOB';
  const fx=form.querySelector('[name="supplierRate"]'),amount=form.querySelector('[name="supplierAmount"]').value;
  fx.parentElement.hidden=!foreign;fx.disabled=!foreign;fx.required=foreign&&!!amount;
  const value=supplierCostEquivalent(amount,code,fx.value);
  preview.textContent=value===null?'Equivalente en bolivianos: —':'Equivalente en bolivianos: '+resellerBs(value);
}
const nativeAmount=n=>new Intl.NumberFormat('es-BO',{maximumFractionDigits:6}).format(Number(String(n).replace(',','.')));
function supplierSettlementParts(form){
  const select=form.querySelector('[name="providerId"]'),id=select?.value??form.dataset.provider;
  const provider=(resellerData?.providers||[]).find(p=>p.id===id);
  const walletCurrency=provider?.walletCurrency;
  const code=form.querySelector('[name="supplierCurrency"]')?.value??form.dataset.supplierCurrency;
  const amount=form.querySelector('[name="supplierAmount"]')?.value??form.dataset.supplierAmount;
  const settle=form.querySelector('[name="settlementChoice"]')?.value||'';
  return {id,walletCurrency,code,amount,settle,cost:costMicro(amount),same:walletCurrency===code};
}
function updateSupplierSettlement(){
  const f=$('#reseller-cost-form'),notice=$('#supplier-settlement-preview');if(!f||!notice)return;
  const p=supplierSettlementParts(f),input=f.querySelector('[name="walletAmount"]');
  const debit=p.settle==='debit'&&!!p.id&&p.cost>0n;
  const needsNative=debit&&!!p.walletCurrency&&!p.same;
  input.disabled=!needsNative;input.required=needsNative;input.parentElement.hidden=!needsNative;
  f.querySelector('#supplier-wallet-currency').textContent=p.walletCurrency||'';
  if(p.settle==='already_reflected'){notice.textContent='La compra ya está reflejada en Capital. No se descontará otra vez.';return;}
  if(p.settle!=='debit'){notice.textContent='No se modificará el saldo de esta venta.';return;}
  if(!p.id||!(p.cost>0n)){notice.textContent='Al guardar el distribuidor y un costo mayor que cero, se puede descontar la compra del saldo.';return;}
  if(!p.walletCurrency){notice.textContent='Este proveedor no tiene una billetera propia compatible en Capital. Para guardar solo los datos, elige «No descontar por ahora».';return;}
  if(needsNative&&!(costMicro(input.value)>0n)){notice.textContent='Indica el importe real en '+p.walletCurrency+'; no se supone que una unidad de '+p.code+' valga lo mismo en la billetera.';return;}
  notice.textContent='Al guardar se descontarán '+nativeAmount(p.same?p.amount:input.value)+' '+p.walletCurrency+' del saldo de este distribuidor en Capital, una sola vez.';
}
function resellerCostForm(id){
  if(isSeller())return;
  const s=finishedResellerRows().find(x=>x.id===id);if(!s)return;
  const providers=resellerData?.providers||[];
  const known=providers.some(p=>p.id===s.providerId);
  const options=opt('','Sin registrar',s.providerId||'')+
    (s.providerId&&!known?opt(s.providerId,s.providerName||'Distribuidor archivado',s.providerId):'')+
    providers.map(p=>opt(p.id,p.name,s.providerId||'')).join('');
  const amount=s.supplierAmount??s.supplierCostBs??'',code=s.supplierCurrency||'BOB';
  const rate=s.supplierRate??(Number(state.settings?.rate)>0?Number(state.settings.rate):'');
  const posted=s.supplierSettlement,editable=!posted&&(!s.accountId||s.supplierCostBs==null);
  const recordedDay=s.createdAt?new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s.createdAt)):null;
  const startChoice=s.supplierSettlementSuggested&&(!recordedDay||s.date>=recordedDay)?'debit':'';
  const settlement=posted?`<p class="notice full">${posted.mode==='debit'?'Descuento registrado en Capital: '+nativeAmount(posted.amount)+' '+esc(posted.currency)+'.':'La compra ya estaba reflejada en Capital.'} No se volverá a descontar.</p>`:
    `${select('settlementChoice','Saldo del distribuidor',opt('debit','Descontar al guardar',startChoice)+
      opt('already_reflected','Ya está descontado en Capital',startChoice)+opt('','No descontar por ahora',startChoice))}
    <label hidden>Importe real que salió de la billetera (<span id="supplier-wallet-currency"></span>)<input name="walletAmount" inputmode="decimal" maxlength="20" disabled></label>
    <p class="help full" id="supplier-settlement-preview" role="status"></p>`;
  const cost=editable?`<label>Mi costo en moneda original<input name="supplierAmount" inputmode="decimal" maxlength="20" value="${esc(amount)}"></label>
    ${select('supplierCurrency','Moneda del costo',supplierCostCurrencies.map(c=>opt(c,c==='BOB'?'Bolivianos (Bs)':c,code)).join(''))}
    <label ${code==='BOB'?'hidden':''}>Tasa aplicada (Bs por unidad)<input name="supplierRate" inputmode="decimal" maxlength="20" value="${esc(rate)}" ${code==='BOB'?'disabled':''}></label>
    <p class="help full" id="supplier-cost-preview" role="status">Equivalente en bolivianos: ${resellerBs(s.supplierCostBs)}</p>`:
    `<p><b>Mi costo de la cuenta:</b> ${resellerBs(s.supplierCostBs)}${s.supplierAmount!=null&&code!=='BOB'?`<small>${esc(s.supplierAmount)} ${esc(code)} a Bs ${esc(s.supplierRate)}</small>`:''}</p>`;
  openModal('Origen y precios privados',`<form id="reseller-cost-form" class="form" data-id="${esc(id)}" data-provider="${esc(s.providerId||'')}" data-supplier-amount="${esc(amount)}" data-supplier-currency="${esc(code)}" data-supplier-rate="${esc(rate)}" data-central-sale="${esc(s.centralSaleBs??'')}">
    <p class="full">${esc(s.product)}. Estos datos son solo de administración.</p>
    ${posted?`<p><b>Distribuidor:</b> ${esc(s.providerName||'Sin registrar')}</p>`:select('providerId','Distribuidor',options)}
    ${cost}${resellerAmount('centralSaleBs','Lo que le cobré al revendedor (Bs)',false,true,s.centralSaleBs??'')}${settlement}
    <label class="full"><input type="checkbox" name="recognizeReceived"> Ya recibí el cobro de Jacaré y no está registrado en otra venta de Central. Contabilizar automáticamente mi ganancia al guardar.</label>
    <p class="help full">Solo se añade tu margen al reparto, sin mover de nuevo la Banca Móvil ni descontar otra vez al distribuidor. Si existe una posible venta duplicada, Central pedirá revisar el vínculo.</p>
    <p class="help full">${providers.length?'':'No hay distribuidores activos en Central. Podés guardar los precios por separado. '}El vendedor reportó un costo de ${resellerBs(s.wholesaleBs)} y cobró al cliente ${resellerBs(s.retailBs)}. El descuento se registra en Capital; no hace un pago externo al distribuidor.</p>
    ${submit('Guardar origen y precios')}</form>`);
  updateSupplierCostPreview();updateSupplierSettlement();
}

// Called after the administrator confirms actual payment while saving the costs.
async function recognizeResellerAfterReceipt(id){
  const r=await api('resellers/reconcile?id='+encodeURIComponent(id));
  if(r.status==='recognized'||r.status==='linked')return {status:'already'};
  if(r.status!=='unreconciled'||r.canRecognize!==true||(r.candidates||[]).length||
     !Number.isSafeInteger(r.expectedCentralSaleCents)||!Number.isSafeInteger(r.expectedSupplierCostCents))
    return {status:'review',reason:r.blockedReason||'Revisa la venta relacionada antes de contabilizar.'};
  const saved=await api('resellers/reconcile',{id,mode:'recognize',expectedCentralSaleCents:r.expectedCentralSaleCents,
    expectedSupplierCostCents:r.expectedSupplierCostCents,confirmReceived:true,confirmNotPreviouslyRecorded:true});
  return saved.status==='recognized'?{status:'recognized'}:{status:'review',reason:'No se confirmó la contabilización. Revisa la venta.'};
}
async function resellerReconcileForm(id){
  if(isSeller())return;
  const sale=page==='finance'?financeBudget?.resellerReferences?.find(row=>row.id===id):
    onAssignedSales()?finishedResellerRows().find(row=>row.id===id):null;
  if(!sale)return;
  const epoch=messageEpoch,currentPage=page;
  const r=await api('resellers/reconcile?id='+encodeURIComponent(id));
  if(epoch!==messageEpoch||currentPage!==page||isSeller())return;
  if(r.status==='linked'||r.status==='recognized'){
    openModal('Venta ya contabilizada',`<p>${esc(sale.product)} · ${r.status==='linked'?'Vinculada a una venta de Central.':'Registrada en el plan de Jacaré.'} No se vuelve a sumar.</p>`);
    return;
  }
  const hasAmounts=Number.isSafeInteger(r.expectedCentralSaleCents)&&Number.isSafeInteger(r.expectedSupplierCostCents);
  const candidates=r.candidates||[];
  const canLink=hasAmounts&&candidates.length>0;
  const canRecognize=hasAmounts&&r.canRecognize===true&&!canLink;
  const priceBs=hasAmounts?r.expectedCentralSaleCents/100:null,costBs=hasAmounts?r.expectedSupplierCostCents/100:null;
  const info=`<p class="full"><b>${esc(sale.product)}</b> · ${esc(sale.resellerName||sale.reseller||'Revendedor')}<br>
      Ingreso de Jacaré: ${resellerBs(priceBs)} · Costo: ${resellerBs(costBs)} · Margen: ${hasAmounts?budgetSigned(priceBs-costBs):'Pendiente'}.</p>`;
  if(!canLink&&!canRecognize){
    openModal('Contabilizar venta de revendedor',info+`<p class="notice">${esc(r.blockedReason||'Registra el costo y el precio de Central en Origen y precios antes de contabilizar.')}</p>`);
    return;
  }
  openModal('Contabilizar venta de revendedor',`<form id="reseller-reconcile-form" class="form" data-id="${esc(id)}" data-mode="${canLink?'link':'recognize'}" data-central-cents="${r.expectedCentralSaleCents}" data-cost-cents="${r.expectedSupplierCostCents}">
      ${info}
      ${canLink?select('centralOperationId','Vincula la venta que ya registraste',opt('','Selecciona la venta','')+candidates.map(o=>opt(o.id,[o.date?date(o.date):'',o.product||'Venta',resellerBs(o.centralSaleCents/100)].filter(Boolean).join(' · '),'')).join(''),true):''}
      <label class="full"><input type="checkbox" name="confirmReceived" required> Confirmo que Jacaré ya recibió este importe.</label>
      ${canLink?'':'<label class="full"><input type="checkbox" name="confirmNotPreviouslyRecorded" required> Verifiqué que este cobro no está registrado en otra venta de Central.</label>'}
      <p class="help full">${canLink?'Solo se vincula: no se suma otra vez.':'Tu margen entra al reparto y queda en el historial. No se mueve dinero ni se vuelve a descontar el costo.'}</p>
      ${submit(canLink?'Vincular venta':'Contabilizar margen')}</form>`);
}
const renderResellerRows=()=>resellerSharedRows();
async function loadResellerSales(){
  if(!state||!resellerViewActive())return;
  const epoch=++resellerEpoch;resellerBusy=true;resellerError='';renderResellerRows();renderSellerFinance();renderResellerAccounts();
  try{
    const data=await api('reseller-sales');if(epoch===resellerEpoch)resellerData=data;
  }catch(err){if(epoch===resellerEpoch)resellerError=err.message;}
  finally{if(epoch===resellerEpoch){resellerBusy=false;renderResellerRows();renderSellerFinance();renderResellerAccounts();}}
}
const resellerAmount=(name,label,required,allowZero=false,value='')=>`<label>${label}<input type="number" name="${name}" min="${allowZero||name==='supplierCostBs'?'0':'0.01'}" step="0.01" max="9999999.99" inputmode="decimal" value="${esc(value)}" ${required?'required':''}></label>`;
let portalVisibleRows=[],portalData=null,portalBusy=false,portalError='',portalEpoch=0,portalQuery='',portalType='',portalStock='',portalPage=0;
const PORTAL_PAGE_SIZE=36;
const portalTypes=['Cuenta completa','Perfil','Activación en tu cuenta','Correo asignado','Sin especificar'];
const portalAvail={available:'Disponible',out_of_stock:'Agotado',unknown:'Sin confirmar'};
function sellerPortalView(){
  return head('Portal de servicios','Consulta el catálogo compartido. El stock es del proveedor; no reserva unidades.')
    + `<div class="filters"><label>Buscar producto<input id="portal-query" type="search" maxlength="150" value="${esc(portalQuery)}" placeholder="Ej. Netflix"></label>
      <label>Tipo de cuenta<select id="portal-type">${opt('','Todos',portalType)}${portalTypes.map(x=>opt(x,x,portalType)).join('')}</select></label>
      <label>Disponibilidad<select id="portal-stock">${opt('','Todas',portalStock)}${Object.entries(portalAvail).map(([key,label])=>opt(key,label,portalStock)).join('')}</select></label></div>
      <p id="portal-meta" class="help" role="status"></p><section class="panel" id="portal-results"></section>`;
}
function renderPortalRows(){
  const results=$('#portal-results'),meta=$('#portal-meta');if(!results||!meta)return;
  if(!portalData){portalVisibleRows=[];meta.textContent=portalError||'Consultando Jacare Central…';results.innerHTML='';return;}
  const key=offerSearchKey(portalQuery);
  const rows=portalData.rows.filter(r=>(!key||offerSearchKey(r.product).includes(key))&&(!portalType||portalType===r.type)&&(!portalStock||portalStock===r.status));
  portalVisibleRows=rows;
  const pages=Math.max(1,Math.ceil(rows.length/PORTAL_PAGE_SIZE));portalPage=Math.min(Math.max(0,portalPage),pages-1);
  const observed=portalData.updatedAt?'Última lectura de fuentes: '+connectionTime(portalData.updatedAt):'Todavía no hay lecturas.';
  meta.textContent=(portalError?portalError+' ':'')+observed+' · '+rows.length+' opciones';
  if(!rows.length){results.innerHTML=empty('No hay servicios con esos filtros.');return;}
  const batch=rows.slice(portalPage*PORTAL_PAGE_SIZE,(portalPage+1)*PORTAL_PAGE_SIZE);
  results.innerHTML=`<div class="table-wrap"><table><thead><tr><th scope="col">Producto</th><th scope="col">Precio</th><th scope="col">Stock</th></tr></thead><tbody>${batch.map((r,i)=>`<tr><td><b>${esc(r.product)}</b>${r.type!=='Sin especificar'?'<br><small>'+esc(r.type)+'</small>':''}</td><td>Por definir</td><td>${esc(portalAvail[r.status]||portalAvail.unknown)}${r.status==='available'&&Number.isSafeInteger(r.quantity)&&r.quantity>0?' · '+r.quantity+' uds.':''} ${button('portal-buy-preview','Ver compra',String(portalPage*PORTAL_PAGE_SIZE+i),'aria-label="Ver compra en modo prueba"')}</td></tr>`).join('')}</tbody></table></div>
    ${pages>1?`<div class="actions gap">${button('portal-page','Anterior','-1',portalPage===0?'disabled':'')}<span>Página ${portalPage+1} de ${pages}</span>${button('portal-page','Siguiente','1',portalPage+1===pages?'disabled':'')}</div>`:''}`;
}
async function loadSellerPortal(manual=false){
  if(!isSeller()||page!=='portal'||portalBusy)return;
  const epoch=portalEpoch;portalBusy=true;
  try{const data=await api('service-portal');if(epoch!==portalEpoch)return;portalData=data;portalError='';if(manual)toast('Catálogo consultado en Central.');}
  catch{if(epoch===portalEpoch)portalError='No se pudo sincronizar. Volvé a intentar.';}
  finally{if(epoch===portalEpoch){portalBusy=false;if(page==='portal')renderPortalRows();}}
}
document.addEventListener('input',e=>{if(e.target.closest('#money-form'))moneyHelp();if(e.target.closest('#reseller-cost-form')&&['supplierAmount','supplierRate','walletAmount'].includes(e.target.name)){updateSupplierCostPreview();updateSupplierSettlement();}if(e.target.name==='durationDays'&&e.target.closest('#seller-manual-form'))updateExpiryHint();if(e.target.id==='portal-query'){portalQuery=e.target.value;portalPage=0;renderPortalRows();}});
document.addEventListener('change',e=>{if(e.target.id==='portal-type'||e.target.id==='portal-stock'){if(e.target.id==='portal-type')portalType=e.target.value;else portalStock=e.target.value;portalPage=0;renderPortalRows();}});
setInterval(()=>{if(state&&page==='portal'&&!document.hidden)loadSellerPortal();},30000);

function chart(rows,line=false){
  if(!rows.length)return empty('Los gráficos aparecerán con tus primeros movimientos.');
  rows=rows.slice(-12);const W=600,H=190,pad=26;let cumulative=0;
  const vals=rows.map(r=>{cumulative+=Number(r.profit);return cumulative;});
  const max=Math.max(1,...rows.flatMap(r=>[Number(r.income),Number(r.cost)]),...vals),min=line?Math.min(0,...vals):Math.min(0,...rows.flatMap(r=>[Number(r.income),Number(r.cost)])),span=max-min;
  const y=v=>H-pad-(v-min)/span*(H-pad*2),step=(W-pad*2)/rows.length;
  let shape=`<line class="gridline" x1="${pad}" x2="${W-pad}" y1="${y(0)}" y2="${y(0)}"/>`;
  if(line)shape+=`<polyline class="profit" points="${vals.map((v,i)=>`${pad+step*(i+.5)},${y(v)}`).join(' ')}"/>`;
  rows.forEach((r,i)=>{const x=pad+step*i;if(!line)shape+=`<rect class="income" x="${x+step*.18}" y="${Math.min(y(0),y(Number(r.income)))}" width="${step*.25}" height="${Math.abs(y(0)-y(Number(r.income)))}" rx="3"/><rect class="cost" x="${x+step*.49}" y="${Math.min(y(0),y(Number(r.cost)))}" width="${step*.25}" height="${Math.abs(y(0)-y(Number(r.cost)))}" rx="3"/>`;shape+=`<text x="${x+step*.5}" y="${H-4}" text-anchor="middle">${esc(r.month.slice(2))}</text>`;});
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${line?'Ganancia acumulada':'Ingresos y egresos por mes'} en USDT">${shape}<text x="5" y="14">${money(max)} USDT</text></svg>`;
}
function sellerOverview(){
  const m=summary.mine,mine=state.operations.filter(o=>o.type==='sale'&&!isReversed(o.id)),renewals=upcomingAccountRenewals();
  return head('Tus ventas, en números.','Historial anterior. Las ventas nuevas aparecen en tu control financiero.',button('nav','Ver mi control financiero','finance'))+`<div class="filters"><label>Período<input id="report-month" type="month" value="${esc(reportMonth)}"></label>${button('all-months','Ver todo')}${button('csv','Exportar CSV')}</div><div class="three gap"><section class="card"><div class="card-label">Ventas</div><div class="value">${m.sales}</div></section><section class="card"><div class="card-label">Ingresos</div><div class="value">${money(m.incomeUSDT)}</div><small>USDT</small></section><section class="card"><div class="card-label">Ganancia</div><div class="value">${money(m.profitUSDT)}</div><small>USDT · ${money(m.profitBOB)} Bs</small></section></div><section class="panel gap"><h2>Renovaciones próximas</h2>${renewals.length?renewals.slice(0,10).map(o=>`<div class="row"><div><b>${esc(o.product)}</b><small>${esc(o.client.name)} · ${date(o.expiresAt)}</small></div><b>${days(o.expiresAt)} días</b></div>`).join(''):empty('No hay vencimientos en los próximos 5 días.')}</section>`;
}
function overview(){
  if(isSeller())return sellerOverview();
  const r=summary,profit=Number(r.profitUSDT),renewals=upcomingAccountRenewals();
  const filters=`<div class="filters"><label>Período de resultados<input id="report-month" type="month" value="${esc(reportMonth)}"></label>${button('all-months','Ver todo')}${button('csv','Exportar CSV')}${button('print','Imprimir')}</div>`;
  return head('Tu negocio, en números.','Capital actual y resultados del período seleccionado.')+(mobileEntry()?`<details class="mobile-overview-filters"><summary>Filtrar período y exportar</summary>${filters}</details>`:filters)+`${capitalSummaryHTML()}${financialSummary()}<div class="grid"><section class="panel"><div class="panel-top"><h2>Ingresos y egresos</h2><span class="legend"><b>● Ingreso</b> · <i>● Costo + comisión</i></span></div>${chart(r.months)}</section><section class="panel"><h2>Ganancia acumulada del período</h2>${chart(r.months,true)}</section></div><div class="grid"><section class="panel"><h2>Balance del período</h2>${[['Ingresos',r.incomeUSDT],['Costo de productos',r.costUSDT],['Comisiones separadas',r.feesUSDT]].map(([l,v])=>`<div class="row"><span>${l}</span><b>${money(v)} USDT</b></div>`).join('')}<div class="row"><span>Ventas nuevas</span><b>${r.saleCount-(r.renewalCount||0)}</b></div><div class="row"><span>Renovaciones</span><b>${r.renewalCount||0}</b></div><div class="row"><span>Margen sobre ingreso</span><b>${Number(r.incomeUSDT)>0?money(profit/Number(r.incomeUSDT)*100)+' %':'—'}</b></div><p class="help gap">Las ventas conservan su tasa histórica. El capital líquido se valora a la tasa actual. Aportes y recargas no cuentan como ventas.</p></section><section class="panel"><h2>Renovaciones próximas</h2>${renewals.length?renewals.slice(0,8).map(o=>`<div class="row"><div><b>${esc(o.product)}</b><small>${esc(o.client.name)} · ${date(o.expiresAt)}</small></div><span class="tag">${days(o.expiresAt)} días</span></div>`).join(''):empty('Sin vencimientos en los próximos cinco días.')}<p class="help">Avisos de las fichas activas según su vencimiento vigente. Consulta el histórico exportado para registros anteriores.</p></section></div><div class="grid"><section class="panel"><h2>Rentabilidad por distribuidor</h2>${rank(r.providers,x=>provider(x.name)?.name||(x.name==='combo'?'Combos de varios proveedores':x.name))}</section><section class="panel"><h2>Top 5 clientes por rentabilidad</h2>${rank(r.clients.slice(0,5),x=>x.name)}</section></div>`;
}
function rank(rows,name){return rows.length?rows.map(x=>`<div class="row"><span>${esc(name(x))}<small>${x.sales} ventas</small></span><b>${money(x.profitUSDT)} USDT</b></div>`).join(''):empty('Todavía no hay ventas.');}
function sales(){
  if(onAssignedSales())return resellerSalesView();
  const rows=state.operations.filter(o=>o.type==='sale'&&(!userSalesScope||(!o.pricePending&&!isReversed(o.id)&&inUserSalesMonth(o.saleDate||o.date)))&&(!saleUser||(o.userId||'admin')===saleUser)&&(`${o.client.name} ${o.product} ${o.client.phone} ${o.comboItems?.map(x=>x.product).join(' ')||''}`).toLowerCase().includes(saleSearch.toLowerCase()));
  return head('Una venta. Todo actualizado.','Cliente, costo y cobro en un solo formulario.',button('new-client','＋ Cliente')+button('new-sale','＋ Registrar venta','','class="primary"'))+salesSwitcher()+userSalesFilterBanner()+`<section class="panel"><div class="filters"><div class="full"><b>${(state.clients||[]).length} clientes guardados</b> ${button('clients','Ver / editar clientes')}</div><label>Buscar cliente o producto<input id="sale-search" value="${esc(saleSearch)}" placeholder="Nombre, teléfono o servicio"></label>${isSeller()?'':`<label>Vendedor<select id="sale-user">${opt('','Todos',saleUser)}${opt('admin','Administrador',saleUser)}${(state.users||[]).map(u=>opt(u.id,u.name,saleUser)).join('')}</select></label>`}</div><p class="help">Últimas ${Math.min(state.operationCount,1000)} operaciones. El reporte CSV incluye todo el período seleccionado.</p><div class="table-wrap"><table><thead><tr><th>Cliente / producto</th><th>Distribuidor</th><th>Fecha / vencimiento</th><th class="money">Cobro / costo</th><th class="money">Ganancia</th><th>Contacto</th></tr></thead><tbody>${rows.map(o=>`<tr><td class="wide"><b>${esc(o.client.name)}</b><small>${esc(o.product)}${o.renewalAccountId?' · Renovación':o.comboItems?' · Combo':''}</small></td><td>${o.comboItems?esc([...new Set(o.comboItems.map(i=>provider(i.providerId)?.name||i.providerId))].join(' / ')):esc(provider(o.providerId)?.name||o.providerId)}${isSeller()?'':`<small>Vendedor: ${esc(o.userName||userName(o.userId))}</small>`}</td><td>${date(o.date)}<small>${o.expiresAt?date(o.expiresAt)+' · '+days(o.expiresAt)+' días':'Pago único / sin renovación'}</small></td><td class="money">${o.pricePending?'Precio pendiente':money(o.received)+' '+currency(o.receivedCurrency||'BOB')} / ${money(o.cost)} ${currency(o.costCurrency||'USDT')}<small>${o.quantity??1} unidades · ${money(o.costBOB??Number(o.costUSDT)*Number(o.rate))} Bs</small></td><td class="money ${Number(o.profitUSDT)<0?'negative':'positive'}">${o.pricePending?'Por calcular':money(o.profitBOB??Number(o.profitUSDT)*Number(o.rate))+' Bs'}<small>${esc(({confirmed:'Costo confirmado',approximate:'Equivalente aproximado',commercial:'Tasa comercial'})[o.costEvidence]||'Tasa comercial anterior')}${o.loanId?' · resultado inicial; ver cierre en Control financiero':''}</small>${o.historical?'<small>Venta anterior · sin movimiento de saldo</small>':''}</td><td>${isReversed(o.id)?'<span class="tag">Anulada</span>':(o.client.phone?button('whatsapp','WhatsApp',o.id):'Sin teléfono')+(isSeller()?'':' '+(o.pricePending?button('complete-sale-price','Completar precio',o.id):'')+' '+button('reverse','Anular',o.id))}</td></tr>`).join('')}</tbody></table></div>${!rows.length?empty('Registra tu primera venta después de cargar tu capital inicial.'):''}</section>`;
}
function inboxPanel(){
  const items=(state.inbox||[]).filter(i=>i.status!=='aplicado');if(isSeller()||!items.length)return '';
  return `<section class="panel gap"><h2>Bandeja de importación</h2><p class="help">Mensajes reenviados a tu bot de Telegram y páginas enviadas desde la extensión. Extrae los precios con Gemini, elige el distribuidor y confirma cada oferta antes de guardarla.</p>${items.map(i=>`<div class="row"><div><b>${esc(i.title||(i.source==='telegram'?'Mensaje de Telegram':'Página de la extensión'))}</b><small>${i.source==='telegram'?'Telegram':'Extensión'} · ${date(i.receivedAt)} · ${esc(i.status)}${i.candidates?.length?' · '+i.candidates.length+' ofertas':''}</small><small>${esc(i.text.slice(0,140))}${i.text.length>140?'…':''}</small>${i.source==='telegram'?telegramOriginAnchor(i.url):''}</div><div class="actions">${i.candidates?.length?button('inbox-apply','Asignar a distribuidor',i.id):button('inbox-extract','Extraer precios',i.id)}${button('inbox-discard','Descartar',i.id)}</div></div>`).join('')}</section>`;
}
function importForm(){
  openModal('Importar lista de precios',`<form id="import-form" class="form">${select('providerId','Distribuidor',providerOptions(activeProviders()[0]?.id))}<label class="full">Pega aquí la lista, el mensaje o el texto de la página<textarea name="text" maxlength="20000" rows="10" required placeholder="Netflix perfil 1 mes — Bs 35&#10;ChatGPT Plus cuenta completa — 4 USDT…"></textarea></label><label class="full">…o sube un archivo de texto o CSV<input id="import-file" type="file" accept=".txt,.csv,.tsv,.md,text/plain,text/csv"></label><div class="notice full">Gemini lee el texto y propone ofertas «por confirmar». No se guarda nada hasta que revises cada precio. No pegues contraseñas ni datos de clientes.</div>${submit('Extraer precios')}</form>`);
}
function usersView(){
  const d=usersData;if(!d)return head('Tu equipo.','Cargando…');
  const row=(u,self)=>{const s=u.stats;return `<tr><td class="wide"><b>${esc(u.name)}</b><small>${self?'Usuario madre · '+esc(u.username):'@'+esc(u.username)}</small></td><td>${self?'<span class="tag">Activo</span>':u.active===false?'<span class="tag">Desactivado</span>':'<span class="tag">Activo</span>'}</td><td class="money">${s.sales}</td><td class="money">${money(s.incomeBOB)} Bs</td><td class="money">${money(s.profitBOB)} Bs</td><td>${s.lastSaleAt?date(s.lastSaleAt):'—'}<small>${u.lastLoginAt?'Acceso: '+date(u.lastLoginAt):''}</small></td><td>${button('user-sales','Ver ventas',u.id)}${self?'':' '+button('user-edit','Editar',u.id)+' '+button('user-toggle',u.active===false?'Activar':'Desactivar',u.id)}</td></tr>`;};
  return head('Tu equipo, a la vista.','Cada vendedor entra con su usuario y contraseña. Aquí ves cómo se mueve cada uno.',button('user-new','＋ Usuario','','class="primary"'))+`<section class="panel"><div class="filters"><label>Período<input id="report-month" type="month" value="${esc(reportMonth)}"></label>${button('all-months','Ver todo')}</div><div class="table-wrap"><table><thead><tr><th>Usuario</th><th>Estado</th><th class="money">Ventas</th><th class="money">Ingreso cobrado</th><th class="money">Ganancia del vendedor</th><th>Última venta</th><th></th></tr></thead><tbody>${row(d.admin,true)}${d.users.map(u=>row(u,false)).join('')}</tbody></table></div>${d.users.length?'':empty('Todavía no hay vendedores. Crea uno con «＋ Usuario».')}<p class="help">Los vendedores solo ven y registran sus propias ventas, clientes y cuentas. No ven capital, deudas ni respaldos. Las ventas registradas por cada vendedor se suman a su historial anterior. La ganancia es lo que cobró menos su costo, no la ganancia de Central. No se cuentan cuentas asignadas aún sin venta.</p></section>`;
}
function userForm(id=''){
  const u=id?usersData.users.find(x=>x.id===id):null;
  openModal(u?'Editar usuario':'Nuevo usuario',`<form id="user-form" data-id="${esc(id)}" class="form">${field('name','Nombre',u?.name||'','text',true)}${u?`<label>Usuario<input value="${esc(u.username)}" disabled></label>`:field('username','Usuario (letras, números, punto o guion)','','text',true)}<label>${u?'Nueva contraseña (déjala vacía para no cambiarla)':'Contraseña (mínimo 10 caracteres)'}<input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="256" ${u?'':'required'}></label>${submit('Guardar usuario')}</form>`);
}
function supplierRechargeHistory(){
  const reversed=new Set(state.operations.filter(o=>o.reverses).map(o=>o.reverses));
  const rows=state.operations.flatMap(o=>{
    if(o.type!=='transfer'||reversed.has(o.id))return [];
    const dest=o.entries?.find(e=>Number(e.delta)>0),src=o.entries?.find(e=>Number(e.delta)<0);
    const w=dest?wallet(dest.walletId):null;
    if(!w?.providerId||!src)return [];
    const rate=src.currency==='BOB'&&dest.currency==='USDT'&&Number(dest.delta)>0?-Number(src.delta)/Number(dest.delta):src.currency==='USDT'&&dest.currency==='PEN'?Number(dest.delta)/-Number(src.delta):null;
    return [{o,w,dest,src,rate}];
  }).slice(0,50);
  if(!rows.length)return '';
  return `<details class="panel gap"><summary>Recargas recientes a distribuidores</summary>
    <p class="help">La tasa real usa los importes pagados y recibidos. Las recargas a Cygnus muestran soles por USDT; no registran una compra de USDT en Bs.</p>
    <div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Distribuidor</th><th>Recibido neto</th><th>Pagado con comisión</th><th>Tasa real de recarga</th></tr></thead>
    <tbody>${rows.map(({o,w,dest,src,rate})=>`<tr><td>${date(o.date)}</td><td>${esc(w.name)}</td><td>${money(dest.delta)} ${currency(dest.currency)}</td><td>${money(-Number(src.delta))} ${currency(src.currency)}</td><td>${rate==null?'—':money(rate)+(dest.currency==='PEN'?' PEN/USDT':' Bs/USDT')}</td></tr>`).join('')}</tbody></table></div></details>`;
}
function capitalView(){return head('Tu dinero, en un solo lugar.','Escribe el saldo actual de cada cuenta. Los cambios no cuentan como ganancias.',button('loan_receive','＋ Registrar préstamo')+button('new-wallet','＋ Añadir método'))+`<div class="actions gap">${button('buy-usdt','Comprar USDT')}${button('transfer','Transferir entre cuentas')}${button('deposit','Añadir capital')}${button('withdrawal','Retirar capital')}${button('loan_draw','Prestar capital')}${button('loan_repay','Devolver capital')}</div><div class="three gap">${activeWallets().filter(w=>!isDirectProviderWallet(w)||Number(w.balance)>0).map(w=>`<section class="card"><div class="card-label">${esc(w.name)}</div><div class="value">${money(w.balance)}</div><small>${w.currency==='CREDIT'?'Saldo antiguo · pendiente de actualizar':currency(w.currency)+(w.currency==='PEN'?' · '+money(w.basisUSDT)+' USDT (costo)':'')}</small><p class="help">${w.currency==='CREDIT'?'Introduce el dinero que tienes ahora para actualizar esta cuenta.':(w.providerId?(isDirectProviderWallet(w)?'Saldo anterior · pago directo, sin nuevas recargas':'Dinero en distribuidor'):'Banco / billetera')}</p><div class="actions">${w.id==='loan-petty'?button('loan_receive','Cargar préstamo')+button('loan_draw','Prestar capital'):(canRechargeWallet(w)?button('recharge-provider','Recargar',w.id,'class="primary"'):'')+button('set-balance','Establecer saldo',w.id)+button('archive-wallet','Archivar',w.id)}</div></section>`).join('')}</div> ${supplierRechargeHistory()}${capitalLoans()}<section class="panel gap"><h2>Historial de capital</h2><p class="help">Establecer saldo reemplaza el importe actual. Para mover dinero entre tus cuentas usa Transferir: así no lo cuentas dos veces.</p><div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Movimiento</th><th>Detalle</th><th></th></tr></thead><tbody>${state.operations.filter(o=>o.type!=='sale').slice(0,150).map(o=>`<tr><td>${date(o.date)}</td><td>${esc({set_balance:'Saldo establecido',deposit:'Aporte',withdrawal:'Retiro',transfer:'Transferencia',reversal:'Anulación',loan_receive:'Préstamo recibido',loan_repay:'Devolución de préstamo',loan_draw:'Préstamo al negocio',loan_refill:'Reposición a caja chica',inventory_purchase:'Compra de cuenta completa',supplier_payment:'Pago a distribuidor · venta de revendedor',salary:'Retiro personal',budget_expense:o.budgetAlreadyIncluded===true?'Gasto de presupuesto · sin mover Capital':'Gasto de presupuesto'}[o.type])}</td><td>${o.budgetAlreadyIncluded===true?'Solo presupuesto: '+money(o.budgetAmountBOB)+' Bs'+(o.budgetPaymentSource?' · '+esc(o.budgetPaymentSource):''):o.entries.map(e=>esc(wallet(e.walletId)?.name)+': '+esc(e.delta)+' '+currency(e.currency)).join('<br>')}<small>${esc(o.note||o.commissionNote||'')}</small></td><td>${!['reversal','set_balance','loan_receive','loan_repay','loan_draw','loan_refill','salary','supplier_payment'].includes(o.type)&&!isReversed(o.id)?button('reverse','Anular',o.id):''}</td></tr>`).join('')}</tbody></table></div></section>`;}
function observationsHTML(){
 const rows=activeProviders().filter(p=>!providerFilter||p.id===providerFilter).flatMap(p=>(p.scan?.candidates||[]).map((c,index)=>({...c,provider:p,index}))).filter(c=>(c.product+' '+c.variant+' '+c.provider.name).toLowerCase().includes(search.toLowerCase()));
 if(!rows.length)return '';
 return '<details class="offer-group observations-group"><summary><span>Observaciones públicas · por confirmar</span><small>'+rows.length+' observaciones</small></summary><div class="table-wrap"><table><thead><tr><th>Servicio / distribuidor</th><th>Modalidad / plazo</th><th>Garantía / vendedor</th><th>Precio observado</th><th></th></tr></thead><tbody>'+rows.map(c=>'<tr><td class="wide"><b>'+esc(c.product)+'</b><small>'+esc(c.provider.name)+' · '+date(c.provider.scan.checkedAt)+'</small></td><td class="wide">'+esc(c.variant)+'<small>'+esc(c.duration??'—')+' '+esc(c.unit||'pendiente')+'</small></td><td class="wide">'+esc(c.guarantee)+'<small>'+esc(c.seller||'Sin vendedor especificado')+'</small></td><td>'+(c.price==null?esc(c.priceLabel||'Precio pendiente'):money(c.price)+' '+currency(c.currency))+'</td><td>'+button('candidate','Revisar / guardar',c.provider.id,'data-index="'+c.index+'"')+'</td></tr>').join('')+'</tbody></table></div><p class="help">Solo las páginas revisadas. Precios «desde» pueden requerir varias unidades; no se copian como costo unitario.</p>';
}

const connectionFilters={api:'API establecida',bot:'Revisión con bot',pending:'Pendientes'};
const browserPilotNames=new Set(['aflixamarketplace','premiumlatam','cuentasbo','kousstore','liontechstore','1bolivias']);
const providerPendingReasons=new Map([
  ['skystreaming','Falta acceso autorizado al catálogo.'],
  ['tecnostreaming','Falta validar una sesión para el bot.'],
  ['tiendastream','Falta una sesión autorizada para el bot.'],
  ['tiostreaming','Falta verificar el acceso al catálogo mayorista.'],
  ['provstreaming','Falta verificar el acceso al catálogo mayorista.'],
  ['boliviastreams','Falta conectar su catálogo web al bot.'],
  ['seguidorlatino','Falta una fuente que indique disponibilidad.'],
  ['discountzar','Falta conectar su catálogo a Central.'],
  ['gudfy','Solo se usa como referencia de precios.'],
  ['todogifs','Falta verificar si es distinto de TOD GIFTS.'],
  ['megastream','Falta verificar si es distinto de Mega Stream RD.'],
  ['loffystore','Falta verificar si es distinto de Luffy Store.']
]);
const connectionStatus=(p,now=Date.now())=>{
  const a=p.apiConnection,s=p.browserCatalog;
  const key=String(p.name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const apiOK=a&&['connected','partial'].includes(a.status);
  const scheduledOK=a?.scheduler?.status==='success'&&Number.isFinite(Date.parse(a.scheduler.lastSyncedAt))&&
    (!Number.isFinite(Date.parse(a.checkedAt))||Date.parse(a.scheduler.lastSyncedAt)>=Date.parse(a.checkedAt));
  if(apiOK||scheduledOK)return {kind:'api',label:'Conexión con API establecida',
    reason:a.status==='partial'?'La API entregó datos parciales.':null};
  const age=now-Date.parse(s?.checkedAt);
  if(['success','partial'].includes(s?.status)&&(s.rows||[]).some(r=>!r.stale)&&age>=-60000&&age<=2*60*60*1000)
    return {kind:'bot',label:'Revisión automatizada con bot',reason:s.status==='partial'?'El bot leyó parte del catálogo.':null};
  const pending=reason=>({kind:'pending',label:'Pendiente',reason});
  if(a){
    const reason=a.status==='missing'?'Falta configurar la clave API.':
      a.status==='authentication'||a.authStatus==='rejected'||a.lastError==='authentication'?'Revisá la clave API.':
      ({network:'El proveedor no respondió.',invalid_response:'El catálogo recibido no se pudo leer.',rate_limited:'El proveedor limitó las consultas por ahora.'})[a.lastError]||
      'Falta comprobar la conexión API.';
    return pending(reason);
  }
  if(s?.status==='needs_access')return pending('Falta acceso al catálogo para el bot.');
  if(s?.status==='read_error')return pending('El bot no pudo leer el catálogo.');
  if(s)return pending('El bot no registró una lectura reciente.');
  if(browserPilotNames.has(key))return pending('Falta confirmar la primera lectura del bot.');
  return pending(providerPendingReasons.get(key)||'Falta una conexión de catálogo comprobada.');
};
function providerStatusHTML(p,status=connectionStatus(p)){
  return `<div class="provider-status"><span class="pill provider-state provider-state--${status.kind}">${esc(status.label)}</span>${status.reason?`<details class="provider-info"><summary aria-label="Información de conexión de ${esc(p.name)}"><span aria-hidden="true">ⓘ</span></summary><p>${esc(status.reason)}</p></details>`:''}</div>`;
}
const connectionTime=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('es-BO',{timeZone:'America/La_Paz',dateStyle:'short',timeStyle:'short'}):'Sin verificar';
function connectionMeta(p){
  const a=p.apiConnection;if(!a)return '';
  const auth={verified:'Autenticación comprobada',rejected:'Credenciales rechazadas',missing:'Sin credenciales',pending:'Autenticación sin comprobar'}[a.authStatus]||'Autenticación sin comprobar';
  const balance=a.balance?money(a.balance.amount)+' '+(a.balance.currency||'moneda no informada')+' · '+connectionTime(a.balanceCheckedAt):'No disponible';
  const syn=a.scheduler;
  const syncLabel=({success:'Consulta completada',running:'En curso',authentication:'Autenticación pendiente',
    rate_limited:'Límite temporal',network:'Error de conexión',invalid_response:'Sin datos utilizables'})[syn?.status]||'Pendiente de revisar';
  const scheduled=syn?'<br>Stock automático: '+esc(syncLabel)+' · último intento '+esc(connectionTime(syn.lastAttemptAt))+
    '<br>Último dato automático conservado: '+esc(connectionTime(syn.lastSyncedAt))+(syn.productCount===null?'':' · '+esc(syn.productCount)+' productos · '+esc(syn.withQuantity)+' con cantidad'):'';
  return `<p class="help provider-health">API: ${esc(a.name)} · ${esc(auth)}<br>Última comprobación: ${esc(connectionTime(a.checkedAt))}<br>Última sincronización correcta: ${esc(connectionTime(a.lastSyncedAt))}<br>${esc(String(a.productCount??'—'))} productos detectados · ${esc(String(a.availableProductCount??'—'))} con disponibilidad explícita<br>Saldo consultado: ${esc(balance)}. El stock externo no es inventario propio.${scheduled}</p>`;
}
const availabilityLabels={available:'Disponible y verificado',stale:'Dato antiguo',out_of_stock:'Sin stock',unavailable:'No disponible',disconnected:'Sin conexión',pending:'Pendiente de verificar'};
const offerLinkLabels={reachable:'Enlace accesible',unavailable:'Enlace no encontrado',access:'Acceso restringido',review:'Enlace requiere revisión',missing:'Sin enlace identificable',unverified:'Enlace aún no comprobado'};
function offerMeta(o){
  const a=o.availability||{},status=availabilityLabels[a.status]?a.status:'pending';
  const context=a.lastObservedAt&&a.lastObservedAt!==a.checkedAt?' · Último dato: '+connectionTime(a.lastObservedAt):'';
  return '<span class="availability-badge availability-'+status.replaceAll('_','-')+'">'+esc(availabilityLabels[status])+'</span><small>Comprobación: '+esc(connectionTime(a.checkedAt))+esc(context)+'</small>'+(a.stock!=null?'<small>Cantidad observada: '+esc(String(a.stock))+'</small>':'<small>Cantidad no informada</small>');
}
const telegramAnchor=(url,label)=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+label+' ↗</a>';
function telegramOriginAnchor(value){
  // Candidates can come from text or legacy backups; allow only a canonical t.me post/profile.
  if(typeof value!=='string'||!/^https:\/\/t\.me\/[A-Za-z][A-Za-z0-9_]{4,31}(?:\/[1-9][0-9]{0,15})?$/.test(value))return '';
  return telegramAnchor(value,value.split('/').length===5?'Abrir publicación en Telegram':'Abrir perfil en Telegram');
}
function offerOpening(o){
  const link=o.links||{},tg=link.telegram;
  const tgLabel=tg?.kind==='product'?'Abrir producto en Telegram':tg?.kind==='post'?'Abrir publicación en Telegram':'Abrir perfil en Telegram';
  const main=link.effectiveUrl&&link.effectiveUrl!==tg?.url?telegramAnchor(link.effectiveUrl,link.productUrl?'Abrir producto':'Abrir origen'):'';
  const origin=link.sourceUrl&&link.sourceUrl!==link.effectiveUrl&&link.sourceUrl!==tg?.url
    ?(telegramOriginAnchor(link.sourceUrl)||telegramAnchor(link.sourceUrl,'Abrir origen')):'';
  return '<div class="offer-links">'+main+(tg?telegramAnchor(tg.url,tgLabel):'')+origin+
    (tg?.kind==='profile'?'<small>No hay un enlace directo al producto.</small>':'')+
    '<small>'+esc(offerLinkLabels[link.status]||offerLinkLabels.missing)+(link.checkedAt?' · '+esc(connectionTime(link.checkedAt)):'')+'</small>'+
    (link.canCheck&&!isSeller()?button('check-offer-link','Comprobar enlace',o.id):'')+'</div>';
}
function offerGroupsHTML(rows){
  const groups=new Map();
  for(const o of rows){
    const name=String(o.product||'Servicio sin nombre').trim()||'Servicio sin nombre',key=offerSearchKey(name);
    if(!groups.has(key))groups.set(key,{name,rows:[]});
    groups.get(key).rows.push(o);
  }
  if(!groups.size)return empty('No hay opciones guardadas que coincidan con los filtros.');
  const compare=(a,b)=>a.localeCompare(b,'es',{sensitivity:'base',numeric:true});
  return '<div class="offer-groups">'+[...groups.entries()].sort(([,a],[,b])=>compare(a.name,b.name)).map(([key,group])=>{
    group.rows.sort((a,b)=>compare(provider(a.providerId)?.name||'',provider(b.providerId)?.name||'')||compare(a.variant||'',b.variant||''));
    const n=new Set(group.rows.map(o=>o.providerId)).size;
    return `<details class="offer-group" data-offer-group="${esc(key)}"${openOfferGroups.has(key)?' open':''}><summary><span>${esc(group.name)}</span><small>${n} ${n===1?'proveedor':'proveedores'} · ${group.rows.length} ${group.rows.length===1?'opción':'opciones'}</small></summary><div class="table-wrap"><table><thead><tr><th>Proveedor</th><th>Modalidad / garantía</th><th>Plazo / capacidad</th><th class="money">Precio</th><th>Disponibilidad externa</th><th>Enlaces y acciones</th></tr></thead><tbody>${group.rows.map(o=>`<tr><td class="wide"><b>${esc(provider(o.providerId)?.name||"Sin distribuidor")}</b><small>Sincronización API: ${esc(connectionTime(provider(o.providerId)?.apiConnection?.lastSyncedAt))}</small></td><td class="wide">${esc(o.variant)}<small>Garantía: ${esc(o.guarantee)}</small></td><td>${o.duration??'—'} ${esc(o.unit)}<small>${o.profiles??'?'} perfiles · ${o.devices??'?'} dispositivos</small></td><td class="money">${o.price==null?'Precio pendiente':money(o.price)+' '+currency(o.currency)}<small>Registro: ${esc(connectionTime(o.checkedAt))}</small>${o.availability?.price!=null?`<small>Última observación: ${money(o.availability.price)} ${esc(currency(o.availability.currency))}</small>`:''}</td><td>${offerMeta(o)}</td><td>${offerOpening(o)} ${button('edit-offer','Editar',o.id)} ${button('archive-offer','Archivar',o.id)}</td></tr>`).join('')}</tbody></table></div></details>`;
  }).join('')+'</div>';
}
document.addEventListener('toggle',e=>{
  const key=e.target.dataset?.offerGroup;
  if(key&&e.target.isConnected){
    if(e.target.hasAttribute('open'))openOfferGroups.add(key);
    else openOfferGroups.delete(key);
  }
},true);
function providersView(){
  const cards=activeProviders().map(p=>({p,status:connectionStatus(p)}));
  const counts=Object.fromEntries(Object.keys(connectionFilters).map(k=>[k,cards.filter(x=>x.status.kind===k).length]));
  const statusControls=`<div class="provider-controls"><label>Estado de conexión<select id="provider-connection-filter">${opt('',`Todos (${cards.length})`,providerConnectionFilter)}${Object.entries(connectionFilters).map(([k,v])=>opt(k,`${v} (${counts[k]})`,providerConnectionFilter)).join('')}</select></label><p class="help">El verde indica que la conexión respondió. No confirma el horario ni las unidades en stock.</p></div>`;
  const visibleCards=cards.filter(x=>isSeller()||!providerConnectionFilter||x.status.kind===providerConnectionFilter);
  const rows=state.offers.filter(o=>!o.archived&&!provider(o.providerId)?.archived&&(!providerFilter||o.providerId===providerFilter)&&(!offerAvailabilityFilter||(o.availability?.status||'pending')===offerAvailabilityFilter)&&(!linkReviewOnly||o.links?.status!=='reachable')&&offerSearchKey(`${o.product} ${o.variant} ${o.category} ${provider(o.providerId)?.name||''}`).includes(offerSearchKey(search)));
  return head('Compara antes de comprar.','Catálogo consolidado con duración, modalidad, garantía y fecha.',`<div class="actions">${isSeller()?'':button('import-open','Importar lista')+button('shop-admin','Catálogo de JACARE SHOP')+button('restore-providers','Recuperar distribuidores iniciales')}${isSeller()?'':button('new-provider','＋ Distribuidor')}${isSeller()?'':button('new-offer','＋ Opción','','class="primary"')}</div>`)+`<div class="notice">Guarda y edita los precios que encuentres. Confirma la moneda y el importe real antes de registrar una venta.</div>${inboxPanel()}<section class="panel"><div class="filters"><label>Buscador centralizado<input id="offer-search" value="${esc(search)}" placeholder="Netflix, Canva, educación…"></label><label>Distribuidor<select id="provider-filter">${opt('','Todos',providerFilter)}${providerOptions(providerFilter)}</select></label><label>Disponibilidad externa<select id="offer-availability-filter">${opt('','Todos los estados',offerAvailabilityFilter)}${Object.entries(availabilityLabels).map(([k,v])=>opt(k,v,offerAvailabilityFilter)).join('')}</select></label><label><input id="link-review-filter" type="checkbox" ${linkReviewOnly?'checked':''}> Solo enlaces por revisar</label>${button('scan-all','Revisar páginas públicas')}</div>${observationsHTML()}<p class="help">${rows.length} opciones · La búsqueda consulta el catálogo guardado. «Revisar» solicita nuevas observaciones públicas bajo demanda; el estado de cada conexión se muestra abajo.</p>${offerGroupsHTML(rows)}</section><h2 class="gap">Conexiones, moneda y forma de pago</h2>${isSeller()?'':statusControls}<div class="three">${visibleCards.map(({p,status})=>`<section class="panel provider-card"><h2>${esc(providerDisplayName(p))}</h2>${isSeller()?'':providerStatusHTML(p,status)}${connectionMeta(p)}${p.url?button('review','Abrir proveedor',p.id):''}${p.apiConnection&&!isSeller()?button('sync-provider-api','Actualizar catálogo API',p.id):''}<p class="help">${esc(providerPaymentText(p))}<br>${p.commissionKnown?'Comisión orientativa: '+money(p.commissionPct)+' %':'Comisión sin confirmar'}</p><div class="actions">${button('connection','Abrir / anotar productos',p.id)}${button('edit-provider','Configurar',p.id)}${button('archive-provider','Archivar',p.id)}</div></section>`).join('')||empty('No hay distribuidores en este estado.')}</div>`;
}
function settings(){return '<section class="panel"><h2>Seguridad de acceso</h2><p class="help">Protege el acceso de administrador con tu aplicación autenticadora y códigos de recuperación.</p><div class="actions">'+button('admin-mfa','Verificación en dos pasos')+'</div></section>'+ '<section class="panel"><h2>Vincular VaultFlow</h2><p class="help">Solo totales financieros. No da acceso a clientes, contraseñas, compras ni cambios.</p><div class="actions">'+button('vaultflow-link','Generar código privado')+button('vaultflow-revoke','Desvincular')+'</div></section>'+head('Ajustes de tu tienda.','Tasa, respaldos y configuración privada.')+`<div class="grid"><section class="panel"><h2>Tasa BOB ↔ USDT</h2><form id="rate-form" class="form">${amount('rate','Bolivianos por 1 USDT',state.settings.rate)}<div class="actions"><button class="primary">Guardar tasa</button></div><p class="error full" id="rate-error"></p></form><p class="help">Es tu tasa comercial. Las ventas conservan su costo.</p><p class="help" role="status" data-market-rate="detail">${esc(marketRateText(binanceQuote))}</p><p class="help">Referencia indicativa para comprar USDT con BOB; no es una oferta ni cambia tu tasa comercial.</p><details><summary>Histórico de tasas</summary>${state.settings.rateHistory.slice(-20).reverse().map(x=>`<div class="row">${date(x.date)}<b>${money(x.rate)} Bs</b></div>`).join('')}</details></section><section class="panel"><h2>Respaldo completo</h2><p class="help">Neon conserva los registros fuera de Render. Descarga copias periódicas para protegerte de errores y cambios de servicio. El archivo incluye datos de clientes.</p><div class="actions">${button('backup','Descargar JSON','','class="primary"')}${button('restore','Restaurar v4')}${button('legacy-import','Archivar backup v3')}</div><input id="import-file" type="file" accept="application/json,.json" hidden><p class="help gap">Restaurar v4 requiere una base vacía. Un backup v3 se conserva como histórico de consulta, sin volver a cobrar ni alterar saldos. Registra tu capital inicial actual para comenzar la nueva etapa.</p>${state.legacy?button('legacy-view','Ver histórico v3'):''}</section></div><div class="grid"><section class="panel"><h2>Bot de Telegram y extensión</h2><p class="help">Bot de Telegram: <b>${state.integrations?.telegramBot?'configurado':'sin configurar'}</b>. Reenvía al bot los mensajes de tus proveedores y llegan a la bandeja de Distribuidores. Extensión del navegador: <b>${state.integrations?.extension?'token configurado':'sin token'}</b>; instálala desde la carpeta <code>extension</code> del proyecto. Las variables van en Render (consulta el LEEME).</p><div class="actions">${state.integrations?.telegramBot?button('tg-setup','Conectar el bot (webhook)'):''}</div></section><section class="panel"><h2>Centro de integraciones</h2><details><summary>StreamZone · Catálogo y webhook</summary><form id="streamzone-integration-form" class="form"><label class="full">Clave API de StreamZone<input name="apiKey" type="password" autocomplete="new-password" placeholder="Pega la clave completa" required></label><p class="help full">La conexión solo consulta el catálogo. Guarda la clave cifrada tras verificar la primera consulta; no consulta saldo ni realiza compras.</p><div class="actions full"><button class="primary">Conectar StreamZone</button></div><p class="error full" role="alert"></p></form><div class="actions">${button("streamzone-copy","Copiar URL privada del webhook")}</div><p class="help">Después de conectar, copia la URL y pégala en StreamZone → API &amp; Bots. No compartas la URL: funciona como clave de acceso.</p></details><p class="help">Registra proveedores API desde este formulario. No tienes que editar el código por cada proveedor: completa autenticación, endpoints y rutas de campos que aparecen en su documentación. Las claves se cifran en el servidor.</p><div class="row"><div><b>APIs configuradas</b><small> ${(state.integrations?.genericProviders||[]).length} conexiones guardadas</small></div></div>${(state.integrations?.genericProviders||[]).map(x=>`<div class="row"><div><b>${esc(x.name)}</b><small>${esc(x.baseUrl)} · ${esc(x.authMode)} · guardada ${date(x.updatedAt)}</small></div>${button('generic-test','Probar',x.id)}</div>`).join('')||'<p class="help">Todavía no hay integraciones genéricas.</p>'}<details open><summary>＋ Agregar proveedor API</summary><form id="generic-integration-form" class="form"><label>Nombre del proveedor<input name="name" value="Canboso" maxlength="80" required></label><label>URL base HTTPS<input name="baseUrl" value="https://canboso.com" type="url" maxlength="500" required></label><label>Método de autenticación<select name="authMode">${opt('query','Clave como parámetro de URL','query')}${opt('bearer','Authorization: Bearer','query')}${opt('header','Encabezado personalizado','query')}</select></label><label>Nombre del parámetro/encabezado<input name="authName" value="key" maxlength="80" required></label><label>Endpoint GET de productos<input name="productPath" value="/api/v2/telegram-buyer/products" maxlength="240" required></label><label>Endpoint GET de saldo (opcional)<input name="balancePath" value="/api/v2/telegram-buyer/balance" maxlength="240"></label><label>Ruta JSON de la lista de productos<input name="productsPath" value="products" maxlength="200" required></label><label>ID del producto<input name="mapId" value="_id" maxlength="120"></label><label>Nombre del producto<input name="mapName" value="product_name" maxlength="120" required></label><label>Descripción<input name="mapDescription" value="description" maxlength="120"></label><label>Precio<input name="mapPrice" value="usdPricing" maxlength="120"></label><label>Stock (puede usar puntos)<input name="mapStock" value="stats.available" maxlength="120"></label><label>Disponibilidad explícita (campo booleano opcional)<input name="mapAvailable" maxlength="120"></label><label>Campo URL del producto (opcional)<input name="mapSourceUrl" maxlength="120"></label><label>Campo URL de compra (opcional)<input name="mapPurchaseUrl" maxlength="120"></label><label>Moneda del precio<select name="currencyMode">${['USD','USDT','BOB','CREDIT','field'].map(x=>opt(x,x,'USD')).join('')}</select></label><label>Campo JSON de moneda (si seleccionas «field»)<input name="mapCurrency" value="walletCurrency" maxlength="120"></label><label class="full">Clave API<input name="apiKey" type="password" autocomplete="new-password" minlength="8" maxlength="1000" placeholder="Pega la clave API del proveedor" required></label><p class="help full">Ejemplo precargado: Canboso. Para otro proveedor, sustituye estos datos por los de su documentación Swagger. Los endpoints deben ser GET y pertenecer al mismo dominio HTTPS. El campo precio debe devolver un importe numérico. Los campos que no existan se dejarán pendientes.</p><div class="actions full"><button class="primary">Guardar conexión cifrada</button></div><p class="error full" role="alert"></p></form></details><details><summary>Sincronizar una integración guardada</summary><form id="generic-sync-form" class="form"><label>Integración<select name="integrationId">${(state.integrations?.genericProviders||[]).map(x=>opt(x.id,x.name,'')).join('')}</select></label><label>Distribuidor JACARE<select name="providerId">${providerOptions(activeProviders()[0]?.id||'')}</select></label><div class="actions full"><button class="primary" ${(state.integrations?.genericProviders||[]).length?'':'disabled'}>Consultar catálogo y enviar a observaciones</button></div><p class="error full" role="alert"></p></form></details><p class="help">Canboso puede configurarse con los valores de ejemplo. Las respuestas se guardan como observaciones por confirmar. No se ejecutan compras ni se convierte stock externo en inventario propio.</p></section></section></div><div class="grid"><section class="panel"><h2>Restablecer saldos</h2><p class="help">Deja todos los saldos en cero y borra el historial de capital y de ventas de los reportes. <b>Se conservan</b> tu cartera de clientes, las fichas de cuentas, el catálogo, los distribuidores y los usuarios. Las operaciones se guardan aparte en la base y antes se descarga un respaldo.</p><div class="actions">${button('reset-capital','Restablecer saldos','','class="danger"')}</div></section></div><div class="grid"><section class="panel"><h2>Asistente y conexiones</h2><p id="ai-status" role="status">Gemini: <b>${state.aiEnabled?'Configurado · conexión sin comprobar':'Falta activar o configurar la clave'}</b></p><form id="ai-model-form" class="form">${select('model','Modelo de texto',['gemini-3.1-flash-lite','gemini-2.5-flash-lite','gemini-2.5-flash'].map(m=>opt(m,m,state.settings.aiModel||'gemini-3.1-flash-lite')).join(''))}<button class="primary">Guardar modelo</button><p class="error full"></p></form>${button('ai-check','Comprobar conexión real')}<p class="help">La prueba realiza una consulta breve y cuenta en el límite diario. Si el modelo ya no existe, verás nombres disponibles. Selecciona uno, guarda el modelo y vuelve a probar. La selección guardada tiene prioridad sobre Render.</p><p class="help">La clave permanece en Render. El chat consulta tus datos guardados y no mueve dinero. La disponibilidad y cuota dependen de tu proyecto de Google.</p><p class="help">En Distribuidores puedes abrir la revisión manual y anotar productos. El inicio de sesión dentro de la ventana depende de que el proveedor y tu navegador permitan mostrarla.</p></section><section class="panel"><h2>Fórmulas y alcance</h2><p class="help">USDT = Bs ÷ tasa. Ganancia de venta = cobro convertido − costo del producto convertido − comisión. Capital total monetario = dinero en bancos, billeteras y distribuidores. Los perfiles pendientes se muestran aparte y no se suman. Capital propio = capital total menos deuda. Establecer un saldo es un ajuste de capital, no una ganancia.</p><p class="help">Los aportes y retiros no son ganancias. Las nuevas conversiones BOB/USDT usan la tasa implícita de los importes reales, sin generar una ganancia ficticia por comparar con 13. Los registros se guardan con seis decimales y se muestran con dos. El resumen financiero incluye todas las operaciones v4; el histórico v3 se conserva separado.</p></section></div><section class="panel"><h2>Archivados</h2><div class="actions">${['wallets','providers','offers'].flatMap(collection=>state[collection].filter(x=>x.archived&&!x.migratedTo).map(x=>button('unarchive','Restaurar '+esc(x.name||x.product),x.id,`data-collection="${collection}"`))).join('')||'<p class="help">No hay registros archivados.</p>'}</div></section>`;}
async function adminMfaModal(){
 const status=await api('security/admin-mfa');
 const password='<label class="full">Contraseña actual del administrador<input name="password" type="password" autocomplete="current-password" maxlength="256" required></label>';
 if(status.enabled){
  openModal('Verificación en dos pasos',`<p class="notice">Activa · ${esc(status.recoveryRemaining)} códigos de recuperación disponibles.</p><p>Si vas a cambiar de teléfono, conserva el autenticador anterior hasta terminar. Desactivar exige tu contraseña y un código válido; cerrará las sesiones anteriores.</p><form id="mfa-disable-form" class="form">${password}<label class="full">Código actual o de recuperación<input name="code" type="password" autocomplete="one-time-code" maxlength="32" required></label>${submit('Desactivar verificación')}</form>`);
 }else{
  openModal('Verificación en dos pasos',`<p>Desactivada. Tu acceso aún funciona como antes.</p><p>Para configurarla necesitarás una app autenticadora en tu teléfono, como Google Authenticator, y un lugar privado para guardar los códigos de recuperación. No se activará sin que compruebes un código válido.</p><form id="mfa-begin-form" class="form">${password}${submit('Preparar activación')}</form>`);
 }
}
function showMfaEnrollment(result){
 openModal('Configura tu autenticador',`<div class="notice">Escoge Añadir cuenta → Introducir clave de configuración en tu app autenticadora. Nombre: Jacaré Central; clave de tipo basada en tiempo (TOTP, 6 dígitos, 30 segundos).</div><label>Clave privada de configuración<input readonly value="${esc(result.setupKey)}" autocomplete="off"></label><label>Códigos de recuperación (cada uno sirve una vez)<textarea readonly rows="8">${esc(result.recoveryCodes.join('\n'))}</textarea></label><p class="help">Guárdalos en un lugar seguro. No envíes estas claves por chat ni a terceros. La configuración vence en 10 minutos.</p><form id="mfa-enable-form" data-id="${esc(result.id)}" class="form"><label class="full">Contraseña actual del administrador<input name="password" type="password" autocomplete="current-password" maxlength="256" required></label><label class="full">Código de 6 dígitos que muestra el autenticador<input name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required></label><label class="full"><input name="saved" type="checkbox" required> Guardé los códigos de recuperación en un lugar privado.</label>${submit('Activar y cerrar sesiones anteriores')}</form>`);
}
function mfaChanged(enabled){
 if(modal.open)modal.close();state=null;keepAccountScope();login();
 toast(enabled?'Verificación activada. Ingresa con el siguiente código de tu autenticador.':'Verificación desactivada. Ingresa nuevamente.');
}
function openModal(title,html){messageEpoch++;modal.classList.remove('review-dialog');$('#modal-title').textContent=title;$('#modal-body').innerHTML=html;if(!modal.open)modal.showModal();}
function registrationTypePicker(kind){
 return `<div class="full">${select('registrationKind','¿Qué vendiste?',opt('product','Producto / servicio',kind)+opt('combo','Combo (guardado o manual)',kind)+opt('complete','Cuenta completa para un cliente',kind))}</div>`;
}
function registrationDraft(f){
 const get=name=>f.elements[name]?.value??'';
 return {historyMode:get('historyMode'),saleDate:get('saleDate'),clientId:get('savedClient')||get('accountClient'),clientName:get('clientName'),phone:get('phone'),country:get('country')||'591',destinationId:get('destinationId'),received:get('received')};
}
function restoreRegistrationDraft(f,draft){
 if(!draft)return;
 const history=draft.historyMode==='history'||draft.historyMode==='history-total';
 f.elements.historyMode.value=history?'history':f.id==='combo-form'?'current':'new';
 const client=f.elements.savedClient||f.elements.accountClient;
 if(client)client.value=draft.clientId;
 for(const key of ['saleDate','clientName','phone','country','destinationId','received']){
  if(!f.elements[key]||draft[key]==null)continue;
  if(f.elements[key].tagName==='SELECT'&&![...f.elements[key].options].some(o=>o.value===draft[key]))continue;
  f.elements[key].value=draft[key];
 }
}
function changeRegistrationType(f){
 if(isSeller()||!f)return;
 const kind=f.elements.registrationKind.value,draft=registrationDraft(f);
 if(kind==='combo')return comboForm(draft);
 return saleForm('','',kind==='complete'?'complete':'product',draft);
}
function saleForm(inventoryId='',slotNumber='',registrationKind='product',draft=null){
 // Todos los accesos, incluidos los botones antiguos, comparten esta decisión por rol.
 if(isSeller()){
   if(page!=='sales'){page='sales';render();}
   return sellerManualForm();
 }
 const complete=registrationKind==='complete'&&!inventoryId;
 const ps=activeProviders();if(!ps.length)return toast('Solo el registro administrativo necesita un distribuidor. Para una venta de vendedor, entra en Mis ventas con su usuario.');
 openModal('Registrar venta',`<form id="sale-form" class="form">
 ${select('historyMode','¿El cobro ya está incluido en tus saldos?',opt('new','No · cobrar y mover saldos ahora','new')+opt('history','Sí · venta anterior, no mover saldos','new'))}
 ${field('saleDate','Fecha de la venta',today(),'date',true)}
 ${select('savedClient','Cliente guardado',opt('','Nuevo cliente','')+(state.clients||[]).map(c=>opt(c.id,c.name,'')).join(''))}${field('clientName','Nombre del cliente','','text',true)}
 <div class="form">${select('country','País',[['591','Bolivia +591'],['51','Perú +51'],['54','Argentina +54'],['55','Brasil +55'],['56','Chile +56'],['57','Colombia +57'],['52','México +52'],['34','España +34'],['1','EE. UU. / Canadá +1'],['other','Otro / número completo']].map(([v,l])=>opt(v,l,'591')).join(''))}${field('phone','WhatsApp (opcional)','','tel')}</div>
 <div class="full">${button('save-client-only','Guardar cliente sin venta')}</div>
 ${registrationTypePicker(complete?'complete':'product')}
  ${complete?'<input type="hidden" name="saleKind" value="standalone">':select('saleKind','Origen del producto',opt('standalone','Servicio comprado para este cliente','standalone')+opt('profile','Perfil de una cuenta completa registrada','standalone'))}
 ${select('providerId','Distribuidor',providerOptions(ps[0].id))}
 <div class="full form" id="sale-inventory" hidden>${select('inventoryId','Cuenta completa','')}${select('slotNumber','Espacio que vas a asignar','')}</div>
 <div class="full form" id="sale-direct"><div class="full"><details><summary>Elegir del catálogo (opcional)</summary>${select('offerId','Opción del catálogo','')}</details></div>
 ${field('product',complete?'Cuenta completa que vendiste':'Producto (puedes escribirlo directamente)','','text',true)}${complete?'<input type="hidden" name="serviceType" value="Cuenta completa"><p class="help full">Venta de la cuenta completa a un cliente. Si compras una cuenta para vender sus perfiles después, regístrala en Cuentas → Cuentas completas.</p>':select('serviceType','Tipo',opt('Individual','Individual','Individual')+opt('Perfil','Perfil','Individual')+opt('Cuenta completa','Cuenta completa','Individual'))}
 ${select('costCurrency','Moneda del costo',opt('','Sin configurar','BOB')+opt('BOB','Bolivianos','BOB')+opt('USDT','USDT','BOB')+opt('PEN','Soles (PEN)','BOB'))}${amount('cost','Costo de esta venta')}
 <label class="full">Cuenta de salida<input id="sale-source" readonly></label>
 <details class="full"><summary>Conversión y comprobante del costo</summary><div class="form">${amount('rate','Tasa comercial / cobros USDT',state.settings.rate)}${select('costEvidence','Origen del costo en Bs',opt('commercial','Convertir con la tasa comercial','commercial')+opt('confirmed','Costo confirmado','commercial')+opt('approximate','Equivalente aproximado','commercial'))}${amount('costBOB','Costo total en Bs','',false)}${field('paymentAt','Hora del comprobante (Bolivia)','','datetime-local')}</div></details></div>
 ${select('destinationId','Dónde recibiste el pago',walletOptions('bank',w=>!w.providerId&&w.id!=='loan-petty'&&w.currency!=='CREDIT'))}${amount('received','Precio cobrado al cliente')}
 ${field('expiresAt','Vencimiento del servicio','','date')}${renewableField()}
 <input name="quantity" type="hidden" value="1"><div class="full balance-preview" id="sale-preview" aria-live="polite"></div>${submit('Guardar venta')}</form>`);
 restoreRegistrationDraft($('#sale-form'),draft);saleProviderChanged();
 if(inventoryId){const b=(state.inventory||[]).find(b=>b.id===inventoryId);if(b){const f=$('#sale-form');f.elements.saleKind.value='profile';if(days(b.expiresAt)<0)f.elements.historyMode.value='history';populateInventory(inventoryId);inventorySelected();f.elements.slotNumber.value=String(slotNumber||b.slots.find(s=>!s.saleId)?.number||'');salePreview();}}
}
function populateInventory(selected=''){
 const f=$('#sale-form'),history=f.elements.historyMode.value==='history';
 const rows=(state.inventory||[]).filter(b=>!b.cancelled&&b.slots.some(s=>!s.saleId)&&(history||days(b.expiresAt)>=0));
 f.elements.inventoryId.innerHTML=opt('','Seleccionar cuenta completa',selected)+rows.map(b=>opt(b.id,b.product+' · '+b.slots.filter(s=>!s.saleId).length+' espacios libres · '+date(b.expiresAt),selected)).join('');
}
function inventorySelected(){const f=$('#sale-form'),b=(state.inventory||[]).find(b=>b.id===f.elements.inventoryId.value),selected=f.elements.slotNumber.value;
 f.elements.slotNumber.innerHTML=b?b.slots.filter(s=>!s.saleId).map(s=>opt(s.number,'Perfil '+s.number+' · costo '+money(s.costBOB)+' Bs',selected)).join(''):'';
 if(b){f.elements.providerId.value=b.providerId;f.elements.product.value=b.product;f.elements.expiresAt.value=b.expiresAt;}
 salePreview();
}
function saleProviderChanged(){const f=$('#sale-form'),p=provider(f.elements.providerId.value);
 f.elements.offerId.innerHTML=opt('','Escribir producto manualmente','')+state.offers.filter(o=>!o.archived&&o.providerId===p?.id).map(o=>opt(o.id,`${o.product} · ${o.variant} · ${o.duration??''} ${o.unit}`,'')).join('');
 f.elements.cost.value='';salePreview();
}
function salePreview(){
 const f=$('#sale-form');if(!f)return;
 const old=f.elements.historyMode.value==='history',profile=f.elements.saleKind.value==='profile',p=provider(f.elements.providerId.value),w=providerCostWallet(p),dest=wallet(f.elements.destinationId.value);
 const batch=(state.inventory||[]).find(b=>b.id===f.elements.inventoryId.value),slot=batch?.slots.find(s=>s.number===Number(f.elements.slotNumber.value)&&!s.saleId);
 $('#sale-inventory').hidden=!profile;$('#sale-direct').hidden=profile;
 f.elements.saleDate.disabled=!old;f.elements.providerId.disabled=profile;
 f.elements.received.required=!old||isSeller();
 const pending=old&&!isSeller()&&f.elements.received.value==='';
 f.elements.destinationId.disabled=pending;
 for(const key of ['offerId','product','serviceType','cost','paymentAt'])f.elements[key].disabled=profile;
 const penOption=[...f.elements.costCurrency.options].find(o=>o.value==='PEN');if(penOption){penOption.hidden=old;penOption.disabled=old;}
 f.elements.costCurrency.disabled=profile||!old;f.elements.inventoryId.disabled=!profile;f.elements.slotNumber.disabled=!profile;
 f.elements.product.required=!profile;f.elements.cost.required=!profile;f.elements.inventoryId.required=profile;
 const paymentBlock=!old&&!profile?salePaymentBlock(p,w):'';
 // The displayed currency must match the actual debit wallet. Never guess USDT
 // when a provider has no configured payment source.
 if(!old&&!profile){
   if(!f.dataset.liveCostCurrency)f.dataset.historyCostCurrency=f.elements.costCurrency.value||'BOB';
   f.dataset.liveCostCurrency='1';
   f.elements.costCurrency.value=!paymentBlock?w.currency:'';
 }else if(old&&!profile){
   if(f.dataset.liveCostCurrency){f.elements.costCurrency.value=f.dataset.historyCostCurrency||'BOB';delete f.dataset.liveCostCurrency;}
   if(!['BOB','USDT'].includes(f.elements.costCurrency.value))f.elements.costCurrency.value='BOB';
 }
 const cc=profile?batch?.currency:old?f.elements.costCurrency.value:paymentBlock?null:w.currency;
 f.elements.costBOB.disabled=profile||!cc||cc==='BOB'||f.elements.costEvidence.value==='commercial';f.elements.costBOB.required=!f.elements.costBOB.disabled;f.elements.costEvidence.disabled=profile||!cc||cc==='BOB';
 $('#sale-source').value=old?'Venta anterior: no se consulta ni se descuenta el saldo':paymentBlock?'Configura la salida del distribuidor':w?`${isDirectPayment(p)?'Pago por compra · ':''}${w.name} · ${currency(w.currency)} · ${money(w.balance)}`:'Configura la salida del distribuidor';
 const cost=profile?Number(slot?.cost):Number(f.elements.cost.value),rate=Number(f.elements.rate.value||state.settings.rate),received=Number(f.elements.received.value);
 const costBOB=profile?Number(slot?.costBOB):cc==='BOB'?cost:cc==='USDT'||cc==='PEN'?(f.elements.costEvidence.value==='commercial'?cost*rate*(cc==='PEN'?Number(w.basisUSDT)/Number(w.balance):1):Number(f.elements.costBOB.value)):NaN,income=dest?.currency==='BOB'?received:received*rate;
 const valid=!paymentBlock&&cost>0&&received>0&&rate>0&&costBOB>0;
 f.querySelector('button.primary').disabled=!!paymentBlock;
 $('#sale-preview').innerHTML='<b>'+(profile?(batch?esc(batch.product)+' · Perfil '+esc(f.elements.slotNumber.value):'Selecciona una cuenta completa'):'Venta de servicio')+'</b>'+(cc==='PEN'&&Number(w.balance)>0?'<small>Costo al cambio de recarga: '+money(cost*Number(w.basisUSDT)/Number(w.balance))+' USDT</small>':'')+'<p>'+(paymentBlock?esc(paymentBlock):valid?money(income)+' Bs − '+money(costBOB)+' Bs = <strong>'+money(income-costBOB)+' Bs de ganancia</strong>':pending?'Podés guardar el costo y completar el precio después.':'Completa los datos para calcular la ganancia.')+'</p><small>'+(paymentBlock?'No se moverán saldos hasta que configures la moneda y la cuenta de salida.':pending?'Sin movimiento de saldo. No entra en los resultados hasta que completes el precio.':old?'Saldos actuales intactos. Esta venta sí contará en resultados y vencimientos.':profile?'La cuenta ya está comprada. Solo se suma el cobro; el costo del perfil se reconoce en la ganancia.':'Se descuenta el costo y se suma el cobro.')+'</small>';
}
function inventoryForm(){
 openModal('Registrar compra de cuenta completa',`<form id="inventory-form" class="form">
 ${select('alreadyIncluded','¿La compra ya está descontada de tus saldos?',opt('true','Sí · compra anterior, saldos ya actualizados','true')+opt('false','No · descontar la compra ahora','true'))}${select('providerId','Distribuidor',providerOptions('gudfy'))}
 ${field('product','Nombre para identificar la cuenta (ej. Gemini Pro octubre)','','text',true)}${field('purchasedAt','Fecha de compra',today(),'date',true)}
 ${integer('months','Duración orientativa en meses','18',1,120)}${field('expiresAt','Vencimiento de la cuenta completa','','date',true)}
 ${integer('totalSlots','Espacios totales','6',1,100)}${integer('reservedSlots','Espacios para uso personal (no se venden)','1',0,99)}
 ${select('walletId','De dónde pagaste',walletOptions('bank',w=>w.id!=='loan-petty'&&!['CREDIT','PEN'].includes(w.currency)))}${select('currency','Moneda de la compra anterior',opt('BOB','Bolivianos','BOB')+opt('USDT','USDT','BOB'))}
 ${amount('cost','Precio TOTAL de la cuenta completa')}${amount('rate','Tasa comercial (si conviertes USDT)',state.settings.rate)}
 ${select('costEvidence','Costo en Bs',opt('confirmed','Tengo el costo confirmado','confirmed')+opt('commercial','Estimar con la tasa comercial','confirmed')+opt('approximate','Equivalente aproximado','confirmed'))}${amount('costBOB','Costo TOTAL confirmado / aproximado en Bs','',false)}
 <div class="notice full" id="inventory-preview" aria-live="polite"></div>${submit('Guardar compra y crear espacios')}</form>`);
 updateInventoryExpiry();inventoryPreview();
}
function updateInventoryExpiry(){const f=$('#inventory-form'),m=Number(f.elements.months.value),d=new Date(f.elements.purchasedAt.value+'T12:00:00Z');if(!Number.isFinite(d.getTime())||!Number.isInteger(m)||m<1||m>120)return;const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+m);d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));f.elements.expiresAt.value=d.toISOString().slice(0,10);}
function inventoryPreview(){const f=$('#inventory-form');if(!f)return;const old=f.elements.alreadyIncluded.value==='true',direct=!old&&isDirectPayment(provider(f.elements.providerId.value));if(direct)f.elements.walletId.value='bank';const c=old?f.elements.currency.value:wallet(f.elements.walletId.value)?.currency,n=Number(f.elements.totalSlots.value)-Number(f.elements.reservedSlots.value),cost=Number(f.elements.cost.value),bob=c==='BOB'?cost:f.elements.costEvidence.value==='commercial'?cost*Number(f.elements.rate.value):Number(f.elements.costBOB.value);
 f.elements.walletId.disabled=old||direct;f.elements.currency.disabled=!old;f.elements.costBOB.disabled=c==='BOB'||f.elements.costEvidence.value==='commercial';f.elements.costBOB.required=!f.elements.costBOB.disabled;
 $('#inventory-preview').textContent=n>0&&bob>0?`${n} espacios para vender. Costo total ${money(bob)} Bs ÷ ${n} = ${money(bob/n)} Bs por perfil. ${old?'No se moverán saldos.':'La compra se descuenta una sola vez.'} La ganancia se reconoce cuando vendas cada perfil.`:'Indica el precio total y cuántos espacios reservarás para ti.';
}
function inventoryPanel(){const batches=(state.inventory||[]).filter(b=>!b.cancelled);return '<section class="panel gap inventory-panel"><div class="panel-top"><h2>Cuentas completas para redistribuir</h2>'+button('inventory-new','＋ Registrar compra completa')+'</div><p class="help">El costo total se divide entre los espacios vendibles. Los espacios personales se excluyen del divisor. Cada perfil tiene su cliente y vencimiento.</p>'+batches.map(b=>{
 const free=b.slots.filter(s=>!s.saleId),sold=b.slots.length-free.length;
 return '<details><summary>'+esc(b.product)+' · '+sold+' vendidos / '+b.slots.length+' vendibles · '+free.length+' libres '+groupExpiryBadge([{expiresAt:b.expiresAt}])+'</summary><p>Compra: <b>'+money(b.cost)+' '+currency(b.currency)+'</b> ('+money(b.costBOB)+' Bs) · Proveedor: '+esc(accountProviderName(b)||'Sin registrar')+' · Uso personal: '+b.reservedSlots+' · Vence '+date(b.expiresAt)+'</p><div class="table-wrap"><table><thead><tr><th>Espacio</th><th>Cliente</th><th>Costo</th><th>Vencimiento</th><th></th></tr></thead><tbody>'+b.slots.map(s=>'<tr><td>Perfil '+s.number+'</td><td>'+esc(s.clientName||'Disponible')+'</td><td>'+money(s.costBOB)+' Bs</td><td><div class="expiry-date-badge">'+dayBadge({expiresAt:s.expiresAt||b.expiresAt})+'<span>'+date(s.expiresAt||b.expiresAt)+'</span></div></td><td>'+(s.saleId?'<span class="pill">Vendido</span>':button('inventory-sell',days(b.expiresAt)<0?'Anotar venta anterior':'Vender perfil',b.id,'data-slot="'+s.number+'"'))+'</td></tr>').join('')+'</tbody></table></div>'+(!sold?button('reverse','Anular compra',b.id):'')+'</details>';
 }).join('')+(batches.length?'':empty('Registra primero la cuenta completa; después podrás asignar sus perfiles a los clientes.'))+'</section>';}

function offerSelected(){const f=$('#sale-form'),o=state.offers.find(o=>o.id===f.elements.offerId.value);if(!o)return;f.elements.product.value=`${o.product} · ${o.variant} · ${o.duration??''} ${o.unit}`.slice(0,150);const w=providerCostWallet(provider(o.providerId));f.elements.cost.value=o.price!=null&&o.currency===w?.currency?o.price:'';f.elements.expiresAt.value='';if(o.duration&&['meses','dias'].includes(o.unit)){const d=new Date((f.elements.historyMode.value==='history'?f.elements.saleDate.value:today())+'T12:00:00Z');if(o.unit==='dias')d.setUTCDate(d.getUTCDate()+o.duration);else{const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+o.duration);const end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,end));}f.elements.expiresAt.value=d.toISOString().slice(0,10);}salePreview();}
const binanceWallet=()=>activeWallets().find(w=>w.id==='binance'&&w.currency==='USDT'&&!w.providerId);
const providerPolicy=p=>p?.chargePolicy||null;
const isDirectPayment=p=>providerPolicy(p)?.mode==='direct'&&providerPolicy(p)?.currency==='BOB';
const providerCostWallet=p=>isDirectPayment(p)?activeWallets().find(w=>w.id==='bank'&&!w.providerId&&w.currency==='BOB'):wallet(p?.walletId);
function salePaymentBlock(p,w){
 if(providerPolicy(p)?.currency==='PEN'&&w?.currency!=='PEN')return 'Actualiza primero Cygnus a soles en Capital → Establecer saldo.';
 if(w?.currency==='CREDIT')return 'Actualiza primero el saldo de este distribuidor en Capital → Establecer saldo.';
 if(!p||!w||w.archived||w.migratedTo||!['BOB','USDT','PEN'].includes(w.currency)||
    (!isDirectPayment(p)&&(!['prepago','directo_binance'].includes(p.paymentMode)||
    (p.paymentMode==='prepago'&&w.providerId!==p.id)||(p.paymentMode==='directo_binance'&&w.currency!=='USDT'))))
  return 'Configura la regla de pago del distribuidor en Distribuidores → Configurar antes de registrar esta venta.';
 return '';
}
const isDirectProviderWallet=w=>providerPolicy(provider(w.providerId))?.mode==='direct';
function canRechargeWallet(w){
  if(!w?.providerId||!['BOB','USDT','PEN'].includes(w.currency)||isDirectProviderWallet(w))return false;
  const p=provider(w.providerId),policy=providerPolicy(p);
  return !!p&&!p.archived&&p.paymentMode==='prepago'&&p.walletId===w.id&&['USDT','PEN'].includes(w.currency)&&policy?.mode==='prepaid'&&policy.currency===w.currency;
}
function providerPaymentText(p){
  const policy=providerPolicy(p);
  if(policy?.mode==='direct')return 'Pago directo en Bs · sin saldo prepago';
  if(policy?.mode==='prepaid')return policy.currency==='PEN'?'Recarga USDT · saldo en soles (PEN)':'Saldo prepago en '+currency(policy.currency);
  const w=wallet(p.walletId);
  return p.paymentMode==='prepago'&&w&&!w.archived&&['BOB','USDT'].includes(w.currency)?'Saldo prepago en '+currency(w.currency):
    p.paymentMode==='directo_binance'&&w&&!w.archived?'Pago directo en USDT · '+w.name:'Moneda o regla de pago sin confirmar';
}
function rateReferenceMarkup(){
  return `<section class="notice full"><p id="money-quote" class="help" role="status">Consultando referencia de Binance P2P…</p><div class="actions">${button('money-quote-use','Usar referencia','','disabled')}${button('binance-refresh','Consultar ahora')} <a href="https://p2p.binance.com/en/trade/all-payments/USDT?fiat=BOB" target="_blank" rel="noopener noreferrer">Ver Binance P2P</a></div></section>`;
}
function freshMoneyQuote(q,now=Date.now()){
  const rate=Number(q?.rate),time=Date.parse(q?.checkedAt||'');
  return Number.isFinite(rate)&&rate>0&&!q.stale&&Number.isFinite(time)&&now-time>=0&&now-time<180000;
}
function marketRateText(q,compact=false){
  const prefix='P2P: ';
  const rate=Number(q?.rate),checked=Date.parse(q?.checkedAt||'');
  if(!Number.isFinite(rate)||rate<=0||!Number.isFinite(checked))return prefix+(q?'sin cotización disponible':'consultando…');
  return prefix+'1 USDT = '+money(rate)+' Bs'+(freshMoneyQuote(q)?'':' · dato antiguo');
}
function renderMarketRate(){
  for(const el of document.querySelectorAll('[data-market-rate]')){
    el.textContent=marketRateText(binanceQuote,el.dataset.marketRate==='compact');
  }
}
function renderMoneyQuote(){
  const text=$('#money-quote'),use=modal.querySelector('[data-action="money-quote-use"]');if(!text||!use)return;
  const q=binanceQuote,fresh=freshMoneyQuote(q);
  use.disabled=!fresh;
  if(Number(q?.rate)>0&&q.checkedAt){
    const time=new Date(q.checkedAt).toLocaleTimeString('es-BO',{timeZone:'America/La_Paz',hour:'2-digit',minute:'2-digit'});
    text.textContent=(fresh?'Referencia de compra Binance P2P: ':'Última referencia de Binance P2P (no vigente): ')+money(q.rate)+' Bs/USDT · '+time+' (Bolivia).';
  }else text.textContent=q?.error?'Binance no respondió. Puedes ingresar la tasa manualmente.':'Consultando referencia de Binance P2P…';
}
function moneyForm(type,destination='',intent=''){
  const isTransfer=type==='transfer',buy=intent==='buy_usdt',recharge=intent==='provider_recharge';
  if((buy||recharge)&&isSeller())return;
  const binance=binanceWallet();
  if((buy||recharge)&&!binance){toast('Configura primero la billetera Binance en USDT.');return;}
  const w=destination?activeWallets().find(x=>x.id===destination&&x.providerId):null;
  if(destination&&!canRechargeWallet(w)){toast(isDirectProviderWallet(w||{})?'Este distribuidor cobra por pedido; no se recarga saldo.':'Falta configurar una billetera del proveedor en la moneda indicada.');return;}
  const fixed=buy?binance:w;
  const displayWallet=(name,label,x)=>`<label>${label}<input readonly value="${esc(x.name+' · '+currency(x.currency))}"><input type="hidden" name="${name}" value="${esc(x.id)}"></label>`;
  const bank=activeWallets().find(w=>w.id==='bank'&&w.currency==='BOB'&&!w.providerId);
  if(buy&&!bank){toast('Configura una billetera BOB de banca móvil antes de registrar la compra.');return;}
  const origin=recharge?displayWallet('sourceId','Origen',binance):buy?displayWallet('sourceId','Origen · Banca Móvil',bank):
    select('sourceId','Origen',walletOptions('binance',source=>!['CREDIT','PEN'].includes(source.currency)&&source.id!=='loan-petty'&&source.id!==fixed?.id));
  const dest=fixed?displayWallet('destinationId','Destino',fixed):select('destinationId','Destino',walletOptions('tecno',target=>!target.providerId&&target.currency!=='CREDIT'&&target.id!=='loan-petty'));
  const title=buy?'Registrar compra de USDT':w?'Recargar '+w.name:isTransfer?'Transferir o recargar':type==='deposit'?'Aporte / saldo inicial':'Retirar capital';
  openModal(title,`<form id="money-form" data-type="${type}" data-intent="${intent}" class="form">
    ${isTransfer?origin+dest:select('walletId','Método de capital',walletOptions('',w=>!['CREDIT','PEN'].includes(w.currency)&&w.id!=='loan-petty'))}
    ${isTransfer?amount('sent',buy?'Total pagado en Bs':recharge?'Importe total que salió de Binance (USDT)':'Importe pagado (moneda del origen)')+
      amount('received',buy?'USDT netos recibidos en Binance':recharge?(w?.currency==='PEN'?'Soles netos recibidos (PEN)':'Crédito neto recibido en el proveedor'):'Dinero realmente recibido')+
      (buy||recharge?'':amount('fee','Comisión adicional cobrada aparte (origen)','0',false)):amount('amount','Importe en la moneda del método')}
    ${isTransfer?rateReferenceMarkup():''}
    ${amount('rate',buy?'Tasa de referencia (no reemplaza lo que pagaste)':'Tasa BOB por USDT',state.settings.rate)}
    ${isTransfer?textfield('commissionNote','Referencia del pago / observación',''):field('note','Motivo','','text',true)}
    <div id="money-help" class="notice full" role="status"></div>${submit('Guardar movimiento')}</form>`);
  moneyHelp();
  if(isTransfer){renderMoneyQuote();void refreshBinance();}
}
function rechargeOverview(intent,src,dst,sent,received,fee=0){
  if(!(sent>0&&received>0)||fee<0)return '';
  if(src==='BOB'&&dst==='USDT')return 'Costo de esta recarga: '+money((sent+fee)/received)+' Bs/USDT, incluyendo cualquier comisión indicada. Tu tasa comercial no cambia.';
  if(intent==='provider_recharge'&&src==='USDT'&&dst==='PEN')return 'Recibiste '+money(received/sent)+' soles por USDT. No es una comisión ni modifica la tasa comercial.';
  if(intent==='provider_recharge'&&src==='USDT'&&dst==='USDT'){
    const diff=sent-received;
    if(diff>=0)return 'Comisión incluida: '+money(diff)+' USDT ('+money(diff/sent*100)+'%). No se vuelve a sumar a lo que salió de Binance.';
    return 'Crédito recibido por encima del importe pagado: '+money(-diff)+' USDT. Confirma el neto antes de guardar.';
  }
  return '';
}
function moneyHelp(){
  const f=$('#money-form');if(!f)return;
  let message='Introduce los importes reales en la moneda de cada cuenta. La comisión adicional solo se anota si no está incluida en el importe pagado.';
  if(f.dataset.type==='transfer'){
    const src=wallet(f.querySelector('[name="sourceId"]').value),dst=wallet(f.querySelector('[name="destinationId"]').value);
    const sent=Number(f.querySelector('[name="sent"]').value),received=Number(f.querySelector('[name="received"]').value),fee=Number(f.querySelector('[name="fee"]')?.value||0);
    message=rechargeOverview(f.dataset.intent,src?.currency,dst?.currency,sent,received,fee)||message;
    if(src?.currency==='USDT'&&dst?.currency==='USDT'&&!f.dataset.intent)message+=' Esta transferencia mueve USDT entre billeteras; no vuelve a calcular cuánto pagaste en bolivianos.';
  }
  $('#money-help').textContent=message;
}

function providerForm(id){const p=provider(id)||{};openModal(p.id?'Configurar distribuidor':'Añadir distribuidor',`<form id="provider-form" data-id="${esc(p.id||'')}" class="form">${field('name','Nombre',p.name||'','text',true)}${field('url','Página oficial HTTPS',p.url||'','url')}${field('telegramChannel','Canal público de Telegram (solo el nombre, opcional)',p.telegramChannel||'')}${select('paymentMode','Regla de pago',[['prepago','Saldo en el distribuidor'],['directo_bob','Pago directo en Bs desde Banca Móvil'],['directo_binance','Pago directo desde USDT'],['sin_configurar','Por configurar']].map(([v,l])=>opt(v,l,isDirectPayment(p)?'directo_bob':p.paymentMode||'prepago')).join(''))}${select('walletId','Billetera para pago directo',walletOptions(p.walletId||'binance',w=>w.currency==='USDT'&&w.id!=='loan-petty'))}${select('currency','Moneda de un saldo de proveedor nuevo',opt('USDT','USDT',wallet(p.walletId)?.currency||'USDT')+opt('BOB','Bolivianos',wallet(p.walletId)?.currency||'USDT')+(providerPolicy(p)?.currency==='PEN'?opt('PEN','Soles (PEN)',wallet(p.walletId)?.currency||'PEN'):''))}${amount('commissionPct','Comisión orientativa % (no descuenta automáticamente)',p.commissionPct||'0',false)}${select('commissionKnown','¿Comisión confirmada?',opt('false','No, por confirmar',String(!!p.commissionKnown))+opt('true','Sí, editable por recarga',String(!!p.commissionKnown)))}${select('loginRequired','¿Requiere iniciar sesión?',opt('true','Sí',String(p.loginRequired??true))+opt('false','Catálogo público',String(p.loginRequired??true)))}<p class="help full">Cada recarga guarda los importes reales. Este porcentaje es orientativo y puedes cambiarlo cuando el proveedor cambie sus condiciones. Un proveedor nuevo comienza sin conector validado.</p>${submit('Guardar distribuidor')}</form>`);}
function offerForm(id,candidate,pid){const o=state.offers.find(o=>o.id===id)||candidate||{};openModal(o.id?'Editar opción':'Añadir opción',`<form id="offer-form" data-id="${esc(o.id||'')}" data-source-provider="${esc(pid||o.providerId||'')}" data-source-id="${esc(o.sourceId||'')}" data-description="${esc(o.description||'')}" class="form">${select('providerId','Distribuidor',providerOptions(o.providerId||pid||activeProviders()[0]?.id))}${field('product','Servicio / producto',o.product||'','text',true)}${field('variant','Tipo de cuenta / plan (Perfil, Cuenta completa…)',o.variant||'','text',true)}${field('category','Categoría',o.category||'Otros')}${field('guarantee','Garantía',o.guarantee||'Por confirmar')}${amount('duration','Duración',o.duration??'',false)}${select('unit','Unidad del plazo',['meses','dias','unico','pendiente'].map(v=>opt(v,({meses:'Meses',dias:'Días',unico:'Pago único',pendiente:'Por confirmar'})[v],o.unit||'pendiente')).join(''))}${select('currency','Moneda del precio',['USDT','BOB','USD','PEN',...(o.currency==='CREDIT'?['CREDIT']:[])].map(v=>opt(v,currency(v),o.currency||'USDT')).join(''))}${amount('price','Precio (vacío si no se conoce)',o.price??'',false)}${amount('stock','Stock (vacío si no se conoce)',o.stock??'',false)}${amount('profiles','Perfiles incluidos',o.profiles??'',false)}${amount('devices','Dispositivos incluidos',o.devices??'',false)}${field('seller','Vendedor dentro del marketplace',o.seller||'')}${field('url','Enlace de origen HTTPS',o.url||'','url')}${field('purchaseUrl','Enlace directo de compra HTTPS',o.purchaseUrl||'','url')}<p class="help full">Usa una ficha específica del producto. Si el proveedor te da un enlace directo de Telegram, puedes pegarlo aquí. Si solo tienes el perfil o una publicación, guárdalo como origen. No inventes parámetros ni uses enlaces de pago.</p>${textfield('notes','Notas',o.notes||'')}${o.history?.length?`<details class="full"><summary>Histórico de precio y stock</summary>${o.history.slice(-10).reverse().map(h=>`<div class="row"><span>${date(h.date)}</span><span>${h.price==null?'Sin precio':money(h.price)+' '+currency(h.currency)} · stock ${h.stock??'?'}</span></div>`).join('')}</details>`:''}${submit('Guardar opción')}</form>`);}
function dedicatedBotCatalog(p){
  const scan=p.browserCatalog;if(!scan)return '';
  const status={success:'Lectura completa',partial:'Lectura parcial',needs_access:'Falta acceso',read_error:'No se pudo leer'}[scan.status]||'Por verificar';
  const freshness=Date.now()-Date.parse(scan.checkedAt)>60*60*1000;
  return `<details class="panel"><summary>Bot recolector · ${esc(status)} · ${esc(connectionTime(scan.checkedAt))}</summary><p class="help">Precios tal como aparecen en el panel. «A pedido» no indica unidades confirmadas. No modifica precios públicos.</p>${(scan.rows||[]).map(row=>`<div class="row"><div><b>${esc(row.variant)}</b><small>${esc(row.seller)} · ${esc(({available:'Disponible',on_request:'A pedido',out_of_stock:'Agotado',unknown:'Por verificar'})[row.availability]||'Por verificar')}${row.stock==null?'':' · '+esc(row.stock)+' uds'}${row.stale||freshness?' · Último dato, no vigente':''}</small></div><b>${esc(row.priceSymbol)} ${esc(row.price)}</b></div>`).join('')}</details>`;
}
const catalogWorkflow='https://github.com/damgkss-coder/jacare-db/actions/workflows/catalog-sync.yml';
const reviewLabels={recent:'Lectura reciente',historical:'Dato anterior',api_pending:'Sin lectura automática confirmada',needs_access:'Falta acceso autorizado',read_error:'No se pudo leer',no_source:'Sin fuente automática confirmada'};
const reviewStock={available:'Disponible sin cantidad',out_of_stock:'Agotado sin cantidad',unavailable:'No disponible',on_request:'A pedido',pending:'Sin confirmar'};
let priceReview=null,priceReviewBusy=false,priceRequestBusy=false,priceReviewEpoch=0,priceRunId=null,pricePage=0,priceProvider='',priceQuery='';
function priceCatalogView(){
  return head('Catálogo de precios','Costos de proveedores, stock observado y condiciones informadas.')+
    `<section class="panel"><div id="catalog-clock"></div><div id="catalog-actions"></div></section>
    <section class="panel gap"><div class="filters">
      <label>Buscar producto<input id="catalog-query" type="search" maxlength="150" value="${esc(priceQuery)}" placeholder="Netflix, CapCut, Disney…"></label>
      <label>Distribuidor<select id="catalog-provider"></select></label>
    </div><div id="catalog-results">${empty('Cargando lecturas del recolector…')}</div></section>`;
}
function syncReviewClock(now=Date.now()){
  const clockEl=$('#catalog-clock'),actions=$('#catalog-actions'),dropdown=$('#catalog-provider');
  if(!clockEl||!actions||!dropdown)return;
  if(!priceReview){
    clockEl.innerHTML='<p class="help">Consultando el horario y las lecturas guardadas…</p>';
    return;
  }
  const old=Date.parse(priceReview.nextReviewAt);
  const target=Number.isFinite(old)?old+Math.max(0,Math.floor((now-old)/3600000)+1)*3600000:NaN;
  const secs=Math.max(0,Math.ceil((target-now)/1000));
  const countdown=Number.isFinite(secs)?[Math.floor(secs/60),secs%60].map(x=>String(x).padStart(2,'0')).join(':'):'—';
  const last=priceReview.latest;
  const behind=last&&now-Date.parse(last)>3600000;
  if(!$('#catalog-countdown')){
    clockEl.innerHTML='<div class="catalog-clock-grid"><div><small>Próxima revisión prevista</small><strong id="catalog-countdown"></strong><small id="catalog-next"></small></div><div><small>Último dato recibido de un proveedor</small><strong id="catalog-last"></strong><small id="catalog-clock-note"></small></div></div>';
  }
  $('#catalog-countdown').textContent=countdown;
  $('#catalog-next').textContent=Number.isFinite(target)?connectionTime(new Date(target).toISOString())+' · hora Bolivia':'Horario no disponible';
  $('#catalog-last').textContent=connectionTime(last);
  $('#catalog-clock-note').textContent=behind?'Pasó más de una hora desde la última lectura. El horario de GitHub puede retrasarse.':'Una corrida puede tardar; el contador no confirma que el bot haya terminado.';
  if(!dropdown.options?.length){
    dropdown.innerHTML=opt('','Todos los distribuidores',priceProvider)+priceReview.providers.map(p=>opt(p.id,p.name+' · '+(reviewLabels[p.status]||'Por verificar'),priceProvider)).join('');
  }
  if(actions.dataset.ready!=='yes'){
    actions.dataset.ready='yes';
    const runId=priceRunId||priceReview.lastRequest?.runId;
    const runUrl=Number.isSafeInteger(runId)&&runId>0?'https://github.com/damgkss-coder/jacare-db/actions/runs/'+runId:catalogWorkflow;
    actions.innerHTML=`<div class="actions gap">${priceReview.dispatchEnabled?button('catalog-run','Actualizar ahora','','class="primary" aria-describedby="catalog-review-help"'):''}
      <a href="${runUrl}" target="_blank" rel="noopener noreferrer">${priceReview.dispatchEnabled?'Ver ejecuciones en GitHub ↗':'Actualizar ahora en GitHub ↗'}</a></div>
      <p id="catalog-review-help" class="help">${priceReview.dispatchEnabled?'Solo lectura de proveedores conectados. No cambia precios de venta ni realiza compras.':'Desde GitHub, usa Run workflow para arrancar el mismo bot. El botón directo requiere vincular el acceso de Central.'}</p>
      <div class="actions gap">${button('catalog-tecno-pair',priceReview.tecnoReader?.active?'Renovar código del lector local de Tecno':'Vincular lector local de Tecno')}${priceReview.tecnoReader?.active?button('catalog-tecno-revoke','Desvincular lector'):''}</div>
      <p class="help">${priceReview.tecnoReader?.lastReceivedAt?'Último informe del lector local: '+esc(connectionTime(priceReview.tecnoReader.lastReceivedAt)):priceReview.tecnoReader?.active?'Código activo. Todavía no llegó ningún informe desde tu PC.':'Tecno puede enviar lecturas desde un navegador autorizado en tu PC.'}</p>
      <div class="actions gap">${button('catalog-tienda-pair',priceReview.tiendaReader?.active?'Renovar código de Tienda Stream':'Vincular lector local de Tienda Stream')}${priceReview.tiendaReader?.active?button('catalog-tienda-revoke','Desvincular Tienda Stream'):''}</div>
      <p class="help">${priceReview.tiendaReader?.lastReceivedAt?'Último informe de Tienda Stream: '+esc(connectionTime(priceReview.tiendaReader.lastReceivedAt)):priceReview.tiendaReader?.active?'Tienda Stream: código activo; todavía sin lecturas.':'Tienda Stream usa un lector de solo catálogo en tu PC.'}</p>`;
  }
  const runButton=actions.querySelector('[data-action="catalog-run"]');
  if(runButton){
    const retryAt=Date.parse(priceReview.lastRequest?.at)+300000;
    runButton.disabled=priceRequestBusy||(Number.isFinite(retryAt)&&retryAt>now);
    runButton.textContent=priceRequestBusy?'Solicitando revisión…':runButton.disabled?'Espera antes de pedir otra revisión':'Actualizar ahora';
  }
}
function renderPriceRows(now=Date.now()){
  const el=$('#catalog-results');if(!el||!priceReview)return;
  const providers=priceReview.providers.filter(p=>!priceProvider||p.id===priceProvider),key=offerSearchKey(priceQuery);
  const all=providers.flatMap(p=>p.rows.filter(r=>offerSearchKey(r.product+' '+r.variant+' '+p.name).includes(key)).map(r=>({...r,provider:p.name,partial:p.partial&&r.source==='Web'})));
  const pageSize=45,lastPage=Math.max(0,Math.ceil(all.length/pageSize)-1);
  pricePage=Math.min(pricePage,lastPage);
  const selected=providers[0];
  const status=priceProvider&&selected?`<p class="help">${esc(reviewLabels[selected.status])}${selected.partial?' · la web no se pudo leer por completo':''}.</p>`:
    `<p class="help">${providers.filter(p=>p.status==='recent').length} con lectura reciente · ${providers.filter(p=>p.status==='historical').length} con datos antiguos · ${providers.filter(p=>!p.rows.length).length} sin lectura utilizable.</p>`;
  el.innerHTML=status+(!all.length?empty(key?'No hay resultados para esa búsqueda.':'No hay datos del recolector para esta selección.'):
    `<div class="table-wrap"><table><thead><tr><th>Producto</th><th>Proveedor</th><th>Costo</th><th>Stock</th><th>Condiciones</th><th>Lectura</th></tr></thead><tbody>
    ${all.slice(pricePage*pageSize,(pricePage+1)*pageSize).map(r=>{
      const fresh=r.fresh&&now-Date.parse(r.checkedAt)<=3600000;
      const stock=r.stock===0?'Agotado · 0 uds.':r.stock>0?r.stock+' uds.':reviewStock[r.availability]||'Sin confirmar';
      const term=r.duration?r.duration+' '+(r.unit==='meses'?(r.duration===1?'mes':'meses'):(r.duration===1?'día':'días')):'';
      return `<tr><td class="wide"><b>${esc(r.product)}</b><small>${esc(r.variant)}</small></td>
        <td>${esc(r.provider)}<small>${esc(r.source)}${r.partial?' · lectura parcial':''}</small></td>
        <td>${r.price&&r.currency?esc(r.price)+' '+esc(currency(r.currency)):'Sin confirmar'}</td>
        <td>${esc(stock)}${fresh?'':'<small>No confirma stock actual</small>'}</td>
        <td>${r.terms?esc(r.terms):r.description?'':'No informadas'}${term?'<small>'+esc(term)+'</small>':''}${r.description?`<details><summary>Información del proveedor</summary><p>${esc(r.description)}</p></details>`:''}</td>
        <td>${esc(connectionTime(r.checkedAt))}<small>${fresh?'Reciente':'Dato anterior'}</small></td></tr>`;
    }).join('')}</tbody></table></div>
    <div class="actions gap">${button('catalog-page','Anterior','-1',pricePage?'':'disabled')}<span>Página ${pricePage+1} de ${lastPage+1} · ${all.length} opciones</span>${button('catalog-page','Siguiente','1',pricePage<lastPage?'':'disabled')}</div>`);
}
async function refreshPriceCatalog(force=false){
  if(priceReviewBusy||page!=='prices'||!state||isSeller()||(!force&&document.hidden))return;
  priceReviewBusy=true;
  const epoch=priceReviewEpoch;
  try{
    const data=await api('catalog-review');
    if(epoch!==priceReviewEpoch)return;
    priceReview=data;
    const actions=$('#catalog-actions'),dropdown=$('#catalog-provider');
    if(actions)delete actions.dataset.ready;
    if(dropdown)dropdown.innerHTML='';
    syncReviewClock();renderPriceRows();
  }catch{
    const el=$('#catalog-results');
    if(el&&!priceReview)el.innerHTML=empty('No se pudieron cargar las lecturas. El panel volverá a consultar automáticamente.');
  }finally{priceReviewBusy=false;}
}
document.addEventListener('input',e=>{if(e.target.id==='catalog-query'){priceQuery=e.target.value;pricePage=0;renderPriceRows();}});
document.addEventListener('change',e=>{if(e.target.id==='catalog-provider'){priceProvider=e.target.value;pricePage=0;renderPriceRows();}});
setInterval(()=>{if(state&&page==='prices'&&!document.hidden)syncReviewClock();},1000);
setInterval(()=>{if(state&&page==='prices'&&!document.hidden)refreshPriceCatalog();},30000);

function automaticApiCatalog(p,now=Date.now()){
  const sync=p.apiConnection?.scheduler,scan=p.scan;
  if(scan?.source!=='api'||!sync?.lastSyncedAt||scan.checkedAt!==sync.lastSyncedAt||!scan.candidates?.length)return '';
  const age=now-Date.parse(sync.lastSyncedAt);
  const fresh=Number.isFinite(age)&&age>=-60000&&age<=3600000&&sync.status==='success';
  return `<details class="panel api-observations"><summary>Precios y stock del recolector API · ${scan.candidates.length} opciones</summary>
  <p class="help">${fresh?'Lectura reciente':'Último dato guardado; no confirma disponibilidad actual'} · ${esc(connectionTime(sync.lastSyncedAt))}. Costos del proveedor; no son precios de venta.</p>
  <div class="table-wrap"><table><thead><tr><th>Producto / opción</th><th>Costo observado</th><th>Stock observado</th></tr></thead><tbody>
  ${scan.candidates.map(c=>{
    const count=/^\d{1,10}$/.test(String(c.stock??''))?Number(c.stock):null, signal=c.explicitAvailability;
    const conflict=(count===0&&signal==='available')||(count>0&&['out_of_stock','unavailable'].includes(signal));
    const stock=conflict?'Datos contradictorios':count===0?'Agotado · 0 uds.':count>0?count+' uds.':
      ({available:'Disponible · sin cantidad',out_of_stock:'Agotado · sin cantidad',unavailable:'No disponible · sin cantidad'})[signal]||'Sin confirmar';
    const price=c.currency&&/^\d{1,9}(?:\.\d{1,6})?$/.test(String(c.price??''))&&Number(c.price)>0
      ?esc(String(c.price))+' '+esc(c.currency):'Sin confirmar';
    return `<tr><td><b>${esc(c.product)}</b><small>${esc(c.variant||'Modalidad sin confirmar')}</small></td>
      <td>${price}</td><td>${esc(stock)}${fresh?'':'<small>Dato histórico</small>'}</td></tr>`;
  }).join('')}</tbody></table></div></details>`;
}
function connectionModal(id){const p=provider(id);if(!p)return;const scan=p.scan||{};openModal(p.name,`${dedicatedBotCatalog(p)}${isSeller()?'':automaticApiCatalog(p)}${isSeller()?'':providerStatusHTML(p)}${connectionMeta(p)}${p.publicScan?`<p class="help">Última revisión pública: ${esc(connectionTime(p.publicScan.checkedAt))}. ${p.publicScan.status==='public'?'Sitio público revisado.':'No se confirmó el catálogo público.'} La revisión pública no reemplazó las observaciones API.</p>`:''}<div class="notice ${scan.status==='public'?'':'warning'}">${esc(scan.message||'Todavía no hay observaciones de este catálogo.')}</div><p class="help">Última revisión: ${date(scan.checkedAt)}. Una página pública revisada no equivale a una sesión autenticada. La aplicación no pide contraseñas de proveedores ni elude restricciones de acceso.</p><div class="actions">${p.apiConnection&&!isSeller()?button('sync-provider-api','Actualizar catálogo API',p.id):''}${button('scan','Revisar sitio público',p.id)}${p.url?button('review','Abrir sitio del proveedor',p.id):''}${p.telegramChannel&&!isSeller()?button('tg-read','Leer canal @'+esc(p.telegramChannel),p.id):''}${button('edit-provider','Configurar',p.id)}</div>${scan.candidates?.length?`<div class="panel gap"><div class="panel-top"><h3>Observaciones por confirmar (${scan.candidates.length})</h3>${button('bulk-offers','Importar varias opciones',p.id,'class="primary"')}</div><p class="help">Puedes revisar una por una o seleccionar y guardar varias en una sola operación. Los datos desconocidos quedan pendientes.</p>${scan.candidates.map((c,i)=>`<div class="row"><div>${esc(c.product)}<small>${c.price==null?esc(c.priceLabel||'Precio pendiente'):money(c.price)+' '+currency(c.currency)} · ${esc(c.variant||'Condiciones por confirmar')}</small>${telegramOriginAnchor(c.url)}</div>${button('candidate','Revisar / añadir',p.id,`data-index="${i}"`)}</div>`).join('')}</div>`:'<p class="help gap">Puedes registrar precios manualmente en el catálogo. El acceso dentro de un modal no está disponible para este proveedor.</p>'}`);}
function bulkOfferForm(id){const p=provider(id),items=p?.scan?.candidates||[];if(!p||!items.length)return toast('No hay ofertas pendientes para importar.');const rows=items.map((c,i)=>`<tr><td><input type="checkbox" name="selected" value="${i}" data-candidate="${esc(JSON.stringify(c))}" checked aria-label="Seleccionar ${esc(c.product)}"></td><td><input name="product_${i}" value="${esc(c.product)}" maxlength="150" required></td><td><input name="variant_${i}" value="${esc(c.variant||'Por confirmar')}" maxlength="150"></td><td><input name="price_${i}" type="number" min="0" step="0.000001" value="${esc(c.price??'')}" placeholder="Pendiente"></td><td><input name="stock_${i}" type="number" min="0" step="1" value="${esc(c.stock??'')}" placeholder="Sin confirmar"></td><td><select name="currency_${i}">${['USD','USDT','BOB','CREDIT'].map(v=>opt(v,v,c.currency||'USD')).join('')}</select></td><td><input name="duration_${i}" type="number" min="1" step="1" value="${esc(c.duration??'')}" placeholder="—"></td><td><select name="unit_${i}">${['pendiente','dias','meses','unico'].map(v=>opt(v,({pendiente:'Pendiente',dias:'Días',meses:'Meses',unico:'Pago único'})[v],c.unit||'pendiente')).join('')}</select><input type="hidden" name="notes_${i}" value="${esc(c.notes||'')}"></td></tr>`).join('');openModal('Importación masiva · '+p.name,`<form id="bulk-offer-form" data-provider="${esc(id)}" data-count="${items.length}" class="form" novalidate><div class="notice full">Revisa la selección y los datos detectados. Puedes guardar hasta 500 ofertas. Los campos vacíos quedan pendientes; si una fila tiene un error, las demás se guardan y puedes corregir esa fila.</div><div class="actions full">${button('bulk-select-all','Seleccionar todos')}${button('bulk-select-none','Quitar selección')}</div><div class="table-wrap full"><table><thead><tr><th>Incluir</th><th>Producto</th><th>Modalidad</th><th>Precio</th><th>Stock observado</th><th>Moneda</th><th>Duración</th><th>Unidad</th></tr></thead><tbody>${rows}</tbody></table></div><p class="help full">Se conservarán garantía y notas detectadas. Se conserva la descripción y la observación recibida. Los perfiles/dispositivos no informados permanecen pendientes.</p>${submit('Guardar seleccionados')}</form>`);}
async function saveConfig(type,data){await api('config',{type,data,revision:state.revision});modal.close();await reload();toast('Cambios guardados.');}
async function saveOperation(command){
  const fingerprint=JSON.stringify(command);let pending;try{pending=JSON.parse(sessionStorage.getItem('jacare.pending')||'null');}catch{}
  if(!pending||pending.fingerprint!==fingerprint)pending={key:crypto.randomUUID(),fingerprint};
  sessionStorage.setItem('jacare.pending',JSON.stringify(pending));
  const r=await api('operation',{command,key:pending.key});sessionStorage.removeItem('jacare.pending');modal.close();await reload();toast(r.duplicate?'La operación ya estaba guardada; no se duplicó.':command.historical||command.alreadyIncluded?'Registro guardado sin volver a mover tus saldos.':'Registro guardado. Consulta el detalle de saldos.');
}
function normalizePhone(f){let p=f.elements.phone.value.replace(/[\s()-]/g,'');if(!p)return '';if(p.startsWith('00'))p='+'+p.slice(2);if(p.startsWith('+'))return p;if(f.elements.country.value==='other')throw Error('Escribe el número completo comenzando con +.');if(f.elements.country.value==='591'&&!/^\d{8}$/.test(p))throw Error('En Bolivia escribe ocho dígitos locales o el número completo con +591.');return '+'+f.elements.country.value+p;}
document.addEventListener('submit',async e=>{
  if(e.target.id==='ai-form')return; e.preventDefault();const f=e.target,submitButton=f.querySelector('button[type="submit"],button.primary')||f.querySelector('button');if(submitButton)submitButton.disabled=true;
  const error=f.querySelector('.error');if(error)error.textContent='';
  try{
    if(f.id==='combo-plan-form'){await saveComboDraft(f);return;}
    const b=Object.fromEntries(new FormData(f));
    if(f.id==='login-form'){
      await api('login',{username:b.username,password:b.password,...(b.secondFactor?.trim()?{secondFactor:b.secondFactor.trim()}:{})});
      if(otherAccountPage())window.history?.replaceState(null,'',mobileEntry()?'/mobile':'/');
      await reload();
    }
    else if(f.id==='seller-manual-form'){
      if(!isSeller())return;
      const {date,product,clientName,serviceType,wholesaleBs,retailBs}=b;
      const data={date,product,clientName,serviceType,wholesaleBs,retailBs,clientPhone:normalizePhone(f)};
      const editing=f.dataset.edit==='1';
      for(const k of ['durationDays','expiresAt','accountEmail','renewability'])if(editing||b[k])data[k]=k==='durationDays'?(b[k]?Number(b[k]):null):(b[k]||'');
      if(b.accountPassword)data.accountPassword=b.accountPassword;
      if(b.clearPassword==='on'){
        if(b.accountPassword)throw Error('Elige guardar la nueva contraseña o eliminar la existente, no ambas.');
        data.clearPassword=true;
      }
      if(editing)await api('reseller-sales/'+encodeURIComponent(f.dataset.id),{edit:true,expectedEditVersion:Number(f.dataset.version),...data},'PATCH');
      else await api('reseller-sales',{id:f.dataset.id,...data});
      if(!state)return;
      modal.close();await loadResellerSales();toast(editing?'Cambios guardados. No se volvieron a mover saldos.':'Venta guardada. No se movieron saldos.');
    }
    else if(f.id==='reseller-support-form'){
      if(!isSeller())return;
      const result=await api('reseller-support',{id:f.dataset.id,saleId:f.dataset.saleId,message:b.message});
      if(!state)return;
      resetSupport();modal.close();toast(result.ticket.notice==='sent'?'Solicitud enviada a Central y aviso a Telegram confirmado.':'Solicitud guardada en Central. '+supportNotice(result.ticket));
    }
    else if(f.id==='reseller-reconcile-form'){
      if(isSeller())return;
      const mode=f.dataset.mode;
      if(b.confirmReceived!=='on'||(mode==='recognize'&&b.confirmNotPreviouslyRecorded!=='on'))throw Error('Confirma el ingreso recibido y revisa que no esté duplicado.');
      if(mode==='link'&&!b.centralOperationId)throw Error('Selecciona la venta que ya registraste.');
      await api('resellers/reconcile',{id:f.dataset.id,mode,expectedCentralSaleCents:Number(f.dataset.centralCents),
        expectedSupplierCostCents:Number(f.dataset.costCents),confirmReceived:true,
        ...(mode==='link'?{centralOperationId:b.centralOperationId}:{confirmNotPreviouslyRecorded:true})});
      modal.close();await reload();
      if(onAssignedSales())await loadResellerSales();
      toast(mode==='link'?'Venta vinculada sin duplicar el margen.':'Margen contabilizado. No se movió dinero.');
    }
    else if(f.id==='reseller-cost-form'){
      if(isSeller())return;
      const data={};
      if(b.providerId!==undefined&&b.providerId!==f.dataset.provider)data.providerId=b.providerId;
      if(b.supplierAmount!==undefined){
        const amount=b.supplierAmount.trim(),code=b.supplierCurrency,rate=b.supplierRate?.trim()||'';
        if(amount!==f.dataset.supplierAmount||code!==f.dataset.supplierCurrency||(code!=='BOB'&&rate!==f.dataset.supplierRate)){
          if(!amount)data.supplierCostBs=null;
          else{
            if(supplierCostEquivalent(amount,code,rate)===null)throw Error('Revisa el costo y la tasa de cambio.');
            data.supplierAmount=amount;data.supplierCurrency=code;
            if(code!=='BOB')data.supplierRate=rate;
          }
        }
      }
      if(b.centralSaleBs!==undefined&&b.centralSaleBs!==f.dataset.centralSale)data.centralSaleBs=b.centralSaleBs;
      if(b.settlementChoice){
        const parts=supplierSettlementParts(f);
        if(parts.id&&parts.cost>0n){
          if(parts.settle==='debit'){
            if(!parts.walletCurrency)throw Error('Este distribuidor no tiene una billetera compatible. Elige No descontar por ahora para guardar el costo.');
            if(!parts.same){
              if(!(costMicro(b.walletAmount)>0n))throw Error('Escribe cuánto salió de la billetera en '+parts.walletCurrency+'.');
              data.walletAmount=b.walletAmount.trim();
            }
          }
          data.settlementAction=parts.settle;
        }else if(parts.settle==='already_reflected')throw Error('Indica el distribuidor y el costo de la compra.');
      }
      const recognize=b.recognizeReceived==='on';
      if(!Object.keys(data).length&&!recognize){modal.close();return;}
      const id=f.dataset.id;
      const result=Object.keys(data).length?await api('reseller-sales/'+encodeURIComponent(id),data,'PATCH'):{};
      if(!state)return;
      let recognition=null;
      if(recognize){
        try{recognition=await recognizeResellerAfterReceipt(id);}
        catch(err){recognition={status:'review',reason:err.message||'No se pudo confirmar el registro de la ganancia.'};}
      }
      if(!state)return;
      modal.close();
      if(data.settlementAction==='debit'||recognize)await reload();
      await loadResellerSales();
      const base=data.settlementAction==='debit'&&result.sale?.supplierSettlement?.mode==='debit'?'Guardado. Descuento registrado en Capital.':'Origen y precios guardados.';
      if(recognition?.status==='recognized')toast(base+' Margen contabilizado automáticamente.');
      else if(recognition?.status==='already')toast(base+' El margen ya estaba contabilizado; no se duplicó.');
      else if(recognition?.status==='review')openModal('Revisar contabilización',`<p>${esc(base)} ${esc(recognition.reason)}</p><p class="help">Verifica el registro antes de repetir la operación.</p>${button('reseller-reconcile','Revisar venta',id)}`);
      else toast(base);
    }
    else if(f.id==='streamzone-integration-form'){const r=await api('integrations/streamzone/setup',b);f.reset();await reload();toast('StreamZone conectado: '+r.count+' productos en observaciones.');}
    else if(f.id==='generic-integration-form'){const r=await api('integrations/generic/save',b);f.reset();await reload();toast('Conexión de '+r.name+' guardada cifrada. Ya puedes probarla o sincronizar.');}
    else if(f.id==='generic-sync-form'){const r=await api('integrations/generic/sync',{integrationId:b.integrationId,providerId:b.providerId});await reload();connectionModal(b.providerId);toast(r.count+' productos recibidos. No se realizaron compras.');}

    else if(f.id==='canboso-form'){const r=await api('canboso/sync',{providerId:b.providerId});modal.close();await reload();connectionModal(b.providerId);toast(r.count+' productos recibidos desde Canboso. Saldo API: '+(r.balanceError?'no disponible ('+r.balanceError+')':JSON.stringify(r.balance).slice(0,260))+'. No se realizó ninguna compra.');}
    else if(f.id==='import-form'){const r=await api('import/text',{providerId:b.providerId,text:b.text});modal.close();await reload();connectionModal(b.providerId);toast(r.count+' ofertas por confirmar.');}
    else if(f.id==='inbox-form'){await api('inbox/apply',{id:f.dataset.id,providerId:b.providerId});modal.close();await reload();connectionModal(b.providerId);}
    else if(f.id==='bulk-offer-form'){
      const count=Number(f.dataset.count),offers=[],indexes=[];
      for(let i=0;i<count;i++)if(f.querySelector(`input[name="selected"][value="${i}"]`)?.checked){
        const val=n=>{const field=f.elements[n+'_'+i];return field?.validity?.badInput?'No válido':field?.value??'';};
        const row=f.querySelector(`input[name="selected"][value="${i}"]`),c=JSON.parse(row.dataset.candidate||'{}');
        if(row.disabled)continue;
        indexes.push(i);
        offers.push({product:val('product'),variant:val('variant')||'Por confirmar',category:c.category||'Otros',guarantee:c.guarantee||'Por confirmar',duration:val('duration'),unit:val('unit')||'pendiente',currency:val('currency')||'USD',price:val('price'),stock:val('stock'),profiles:c.profiles??'',devices:c.devices??'',seller:c.seller||'',url:c.url||'',sourceId:c.sourceId||'',description:c.description||'',notes:val('notes')||'Importado en lote desde observaciones del proveedor; datos no indicados pendientes de confirmar.'});
      }
      if(!offers.length)throw Error('Selecciona al menos una oferta.');
      const result=await api('offers/bulk',{providerId:f.dataset.provider,offers,revision:state.revision});
      const rejected=result.rejected||[];
      if(!rejected.length){modal.close();await reload();connectionModal(f.dataset.provider);}
      else{
        const pending=new Set(rejected.map(r=>indexes[r.index]));
        for(const i of indexes)if(!pending.has(i)){
          const row=f.querySelector(`input[name="selected"][value="${i}"]`);
          row.checked=false;row.disabled=true;
        }
        await reload();
        if(error)error.textContent='No se guardaron '+rejected.length+' filas. '+rejected.slice(0,5).map(r=>'Fila '+(indexes[r.index]+1)+': '+r.message).join(' · ');
      }
      toast(`${result.created} opciones nuevas; ${result.updated} actualizadas. ${rejected.length?rejected.length+' por corregir.':'Revisa los datos antes de usarlos en una venta.'}`);
    }
    else if(f.id==='user-form'){await api('users/save',{id:f.dataset.id||undefined,name:b.name,username:b.username,password:b.password||undefined});modal.close();await loadUsers();render();toast('Usuario guardado.');}
    else if(f.id==='password-form'){await api('password',{current:b.current,password:b.password});modal.close();toast('Contraseña cambiada.');}
    else if(f.id==='reset-form'){if(b.confirm!=='RESTABLECER')throw Error('Escribe RESTABLECER para confirmar.');await download('/api/backup','jacare-respaldo-antes-de-restablecer-'+today()+'.json');await api('reset-capital',{confirm:b.confirm});modal.close();await reload();toast('Saldos restablecidos. Clientes y cuentas se conservaron.');}
    else if(f.id==='complete-sale-price-form'){
      await api('sales/complete-price',{id:f.dataset.id,unitPrice:b.unitPrice,currency:b.currency});
      modal.close();await reload();toast('Precio actualizado. No se movió dinero.');
    }
    else if(f.id==='combo-form')await saveOperation(comboCommand(f,b));
    else if(f.id==='personal-bulk-form'){
      if(isSeller())throw Error('Solo administración.');
      const {accountProvider,accountProviderName,lines,...defaults}=b,manual=accountProvider===':manual:';
      if(manual&&!accountProviderName?.trim())throw Error('Escribe el nombre del proveedor.');
      const rows=lines.split(/\r?\n/).filter(line=>line.trim()).map((line,i)=>{
        const values=line.split('\t');
        if(values.length!==4||values.some(v=>!v.trim()))throw Error('Fila '+(i+1)+': deben ser nombre, correo, contraseña y perfil separados por tabulaciones.');
        const [clientName,username,password,accountType]=values;
        return {...defaults,clientName:clientName.trim(),username:username.trim(),password,accountType:accountType.trim(),phone:'',
          providerId:manual?'':accountProvider||'',providerName:manual?(accountProviderName||'').trim():''};
      });
      const result=await api('accounts/personal/bulk',{revision:state.revision,rows});
      modal.close();await reload();toast(result.count+' fichas personales guardadas. Los saldos no cambiaron.');
    }
    else if(f.id==='account-form'){
      const {accountProvider,accountProviderName,...data}=b,manual=accountProvider===':manual:';
      if(manual&&!accountProviderName?.trim())throw Error('Escribe el nombre del proveedor.');
      await api('accounts/save',{revision:state.revision,data:{...data,id:f.dataset.id,...(f.dataset.personal==='true'?{personal:true}:{}),...(isSeller()?{}:{providerId:manual?'':accountProvider||'',providerName:manual?(accountProviderName||'').trim():''}),phone:normalizePhone(f),clearPassword:b.clearPassword==='on',clearPin:b.clearPin==='on'}});
      modal.close();await reload();toast('Datos de cuenta guardados. Los saldos no cambiaron.');
    }
    else if(f.id==='delivery-pin-form'){
      if(!b.pin&&b.noPin!=='on')throw Error('Introduce el PIN o marca que la cuenta no utiliza PIN.');
      const epoch=messageEpoch,a=account(f.dataset.id),secret=await api('accounts/secret',{id:a.id});
      if(epoch!==messageEpoch||!modal.open)return;
      messagePreview(a,accountMessage('delivery',a,{password:secret.password,pin:b.noPin==='on'?'':b.pin}));
    }
    else if(f.id==='account-message-form'){
      const a=account(f.dataset.id),url=whatsappLink(a.client.phone,b.message,b.whatsappTarget==='web');
      // Android WebView does not support new windows. A main-frame HTTPS navigation
      // reaches its existing external-link handler, leaving Central open.
      if(mobileEntry())window.location.assign(url);
      else window.open(url,'_blank','noopener,noreferrer');
      modal.close();
      toast('Mensaje preparado. Pulsa Enviar en WhatsApp; Jacare no lo envía automáticamente.');
    }
    else if(f.id==='balance-form')await saveOperation({type:'set_balance',walletId:f.dataset.id,expectedBalance:f.dataset.balance,amount:b.amount,currency:b.currency,basisUSDT:b.basisUSDT,rate:state.settings.rate,note:b.note});
    else if(f.id==='client-form')await saveConfig('client',{id:f.dataset.id,name:b.clientName,phone:normalizePhone(f)});
    else if(f.id==='review-product-form'){await api('config',{type:'offer',data:b,revision:state.revision});state=await api('state');render();toast('Producto guardado. Puedes seguir revisando la página.');}
    else if(f.id==='inventory-form'){
      const alreadyIncluded=b.alreadyIncluded==='true',direct=!alreadyIncluded&&isDirectPayment(provider(b.providerId));
      await saveOperation({...b,type:'inventory_purchase',alreadyIncluded,...(direct?{directProviderPayment:true,walletId:'bank',currency:'BOB'}:{})});
    }
    else if(f.id==='renewal-form'){
      const a=account(f.dataset.id),p=provider(a?.providerId),w=providerCostWallet(p);
      if(!a||!canRenewAccount(a))throw Error('Cuenta no disponible para renovar.');
      const block=salePaymentBlock(p,w);if(block)throw Error(block);
      await saveOperation({type:'sale',renewalAccountId:a.id,expectedExpiresAt:f.dataset.expiry,expectedLastRenewalId:f.dataset.last,expectedUpdatedAt:f.dataset.updated,
        providerId:p.id,costCurrency:b.costCurrency,cost:b.cost,received:b.received,destinationId:b.destinationId,
        rate:b.rate,costEvidence:'commercial',fee:'0',expiresAt:b.expiresAt,quantity:1,confirmRenewal:b.confirmRenewal==='on',
        ...(isDirectPayment(p)?{directProviderPayment:true}:{})});
    }
    else if(f.id==='sale-form'){const p=provider(b.providerId),direct=b.saleKind!=='profile'&&b.historyMode!=='history'&&isDirectPayment(p);if(b.saleKind!=='profile'&&b.historyMode!=='history'){const block=salePaymentBlock(p,providerCostWallet(p));if(block)throw Error(block);}await saveOperation({type:'sale',providerId:b.providerId,destinationId:b.destinationId,cost:b.cost,received:b.received,quantity:b.quantity,costEvidence:b.costEvidence,costBOB:b.costBOB,paymentAt:b.paymentAt?b.paymentAt+'-04:00':'',fee:'0',historical:b.historyMode==='history',saleDate:b.saleDate,costCurrency:direct?'BOB':b.costCurrency,...(direct?{directProviderPayment:true}:{}),rate:b.rate||state.settings.rate,inventoryId:b.saleKind==='profile'?b.inventoryId:undefined,slotNumber:b.slotNumber,serviceType:b.serviceType,product:b.product,expiresAt:b.expiresAt,renewability:b.renewability,client:{name:b.clientName,phone:normalizePhone(f)}});}
    else if(f.id==='reverse-form')await saveOperation({type:'reversal',targetId:f.dataset.id,note:b.note,rate:state.settings.rate});
    else if(f.id==='finance-form')await saveOperation({...b,type:f.dataset.type==='loan_repay'&&b.returnTo==='pool'?'loan_refill':f.dataset.type,loanId:b.loanId,alreadyIncluded:f.dataset.type==='loan_receive'?b.receiptMode==='existing':b.alreadyIncluded==='on',toPetty:f.dataset.type==='loan_receive'&&b.receiptMode==='pool',rate:state.settings.rate});
    else if(f.id==='finance-budget-form'){
      if(isSeller())return;
      const included=b.budgetMode==='already_paid',payWallet=b.budgetWallet?wallet(b.budgetWallet):null;
      if(included&&b.includedConfirmed!=='on')throw Error('Confirma que el pago ya está reflejado en Capital.');
      if(!included&&!eligibleBudgetWallet(payWallet))throw Error('Selecciona de qué cuenta salió el dinero.');
      const amountBs=b.amountBs.trim().replace(',','.');
      const payload={category:f.dataset.category,amountBs,date:b.date,purpose:b.purpose.trim(),
        ...(included?{mode:'already_paid',includedConfirmed:true,paymentSource:(b.paymentSource||'').trim()}:
          {walletId:payWallet.id,walletCurrency:payWallet.currency,walletAmount:payWallet.currency==='BOB'?amountBs:b.walletAmount}),
      };
      const storageKey='jacare.pending-finance-budget.'+state.me.id;
      const pending=JSON.stringify(payload);let id=f.dataset.id;
      try{
        const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');
        if(saved?.pending===pending)id=saved.id;
        else if(f.dataset.pending!==pending)id=crypto.randomUUID();
        sessionStorage.setItem(storageKey,JSON.stringify({id,pending}));
      }catch{}
      f.dataset.id=id;f.dataset.pending=pending;
      await api('finance-budget',{id,...payload});
      try{const current=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(current?.id===id)sessionStorage.removeItem(storageKey);}catch{}
      if(!state)return;
      modal.close();await reload();toast(included?'Gasto guardado solo en el presupuesto. Los saldos no cambiaron.':'Movimiento guardado y descontado de '+payWallet.name+'.');
    }
    else if(f.id==='money-form')await saveOperation({type:f.dataset.type,...(f.dataset.intent?{intent:f.dataset.intent}:{}),...b});
    else if(f.id==='provider-form')await saveConfig('provider',{...b,id:f.dataset.id,loginRequired:b.loginRequired==='true',commissionKnown:b.commissionKnown==='true'});
    else if(f.id==='offer-form'){
      const sameProvider=b.providerId===f.dataset.sourceProvider;
      const data={...b,id:f.dataset.id,sourceId:sameProvider?f.dataset.sourceId:'',description:f.dataset.description};
      if(!data.id&&data.sourceId){
        await api('offers/bulk',{providerId:b.providerId,offers:[data],revision:state.revision});
        modal.close();await reload();connectionModal(b.providerId);toast('Opción guardada.');
      }else await saveConfig('offer',data);
    }
    else if(f.id==='wallet-form')await saveConfig('wallet',b);
    else if(f.id==='ai-model-form')await saveConfig('ai-model',b);
    else if(f.id==='mfa-begin-form'){showMfaEnrollment(await api('security/admin-mfa',{action:'begin',password:b.password}));}
    else if(f.id==='mfa-enable-form'){
      await api('security/admin-mfa',{action:'enable',id:f.dataset.id,password:b.password,code:b.code,saved:b.saved==='on'});mfaChanged(true);
    }
    else if(f.id==='mfa-disable-form'){await api('security/admin-mfa',{action:'disable',password:b.password,code:b.code});mfaChanged(false);}
    else if(f.id==='rate-form')await saveConfig('settings',b);
  }catch(err){if(error)error.textContent=err.message;else toast(err.message);}finally{if(submitButton)submitButton.disabled=false;}
});
let searchTimer;
document.addEventListener('input',e=>{if(e.target.id==='combo-plan-search'){comboSearch=e.target.value;renderComboPlanList();}const comboForm=e.target.closest('#combo-plan-form');if(comboDraft&&comboForm){comboDraft=collectComboPlan(comboForm);renderComboPlanTotals();}if(e.target.closest('#finance-form'))loanFormPreview();if(e.target.closest('#finance-budget-form'))budgetPreview(e.target.form);if(e.target.closest('#inventory-form'))inventoryPreview();if(e.target.closest('#sale-form'))salePreview();if(['offer-search','sale-search','account-search'].includes(e.target.id)){const input=e.target,position=input.selectionStart;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(input.id==='offer-search')search=input.value;else if(input.id==='account-search')accountSearch=input.value;else saleSearch=input.value;render();const next=document.getElementById(input.id);next?.focus();next?.setSelectionRange(position,position);},180);}});
document.addEventListener('change',async e=>{try{
 const renewalFormElement=e.target.closest('#renewal-form');
 if(renewalFormElement&&e.target.name==='destinationId'){
   const newCurrency=wallet(e.target.value)?.currency;
   if(newCurrency&&newCurrency!==renewalFormElement.dataset.receiveCurrency){
     renewalFormElement.querySelector('[name="received"]').value='';
     renewalFormElement.dataset.receiveCurrency=newCurrency;
     toast('La moneda del cobro cambió; escribe el importe en '+currency(newCurrency)+'.');
   }
 }

  const t=e.target;if(t.name==='registrationKind'&&t.closest('#sale-form,#combo-form')){changeRegistrationType(t.closest('form'));return;}if(t.closest('#finance-form'))loanFormPreview();
  if(t.closest('#finance-budget-form'))budgetPreview(t.form);
  if(t.closest('#inventory-form')){if(['months','purchasedAt'].includes(t.name))updateInventoryExpiry();if(t.name==='providerId'||t.name==='alreadyIncluded'){const f=$('#inventory-form'),w=providerCostWallet(provider(f.elements.providerId.value));if(f.elements.alreadyIncluded.value==='false'&&w&&w.currency!=='CREDIT'&&w.id!=='loan-petty')f.elements.walletId.value=w.id;}inventoryPreview();}
  if(t.closest('#sale-form')){if(['historyMode','saleKind'].includes(t.name)){populateInventory(t.form.elements.inventoryId.value);inventorySelected();}if(t.name==='inventoryId')inventorySelected();salePreview();}
  if(t.id==='offer-search'){search=t.value;render();}if(t.id==='provider-filter'){providerFilter=t.value;render();}if(t.id==='provider-connection-filter'){providerConnectionFilter=t.value;render();$('#provider-connection-filter')?.focus();}if(t.id==='offer-availability-filter'){offerAvailabilityFilter=t.value;render();}if(t.id==='link-review-filter'){linkReviewOnly=t.checked;render();}if(t.id==='sale-search'){saleSearch=t.value;render();}
  if(t.id==='account-section'){accountSection=t.value;render();$('#account-section')?.focus();}
  if(t.id==='account-filter'){accountFilter=t.value;render();}
  if(t.name==='accountProvider'&&t.closest('#account-form,#personal-bulk-form')){const custom=t.value===':manual:',field=t.form.elements.accountProviderName;field.parentElement.hidden=!custom;field.required=custom;field.disabled=!custom;if(custom)field.focus();}
  if(t.closest('#combo-form')){
    const form=$('#combo-form');updateComboItems();
    if(t.name==='saleTemplate'&&t.value)applyComboSaleTemplate();
    if(t.name==='destinationId'&&form?.dataset.templateAmount&&wallet(t.value)?.currency!=='BOB'&&
      form.elements.received.value===form.dataset.templateAmount){
      form.elements.received.value='';form.elements.templateReviewed.checked=false;
      form.querySelector('[data-combo-template-status]').textContent='La sugerencia estaba en Bs. Ingresa el cobro real en la nueva moneda.';
    }
  }
  if(t.name==='accountClient'&&t.closest('#account-form,#combo-form')){const c=(state.clients||[]).find(c=>c.id===t.value);if(c){t.form.elements.clientName.value=c.name;t.form.elements.phone.value=c.phone;}}
  if(t.id==='seller-finance-month'){sellerFinanceMonth=t.value;renderSellerFinance();}
  if(t.closest('#reseller-cost-form')&&['supplierCurrency','providerId','settlementChoice'].includes(t.name)){updateSupplierCostPreview();updateSupplierSettlement();}
  if(t.closest('#seller-manual-form')){
    if(t.name==='savedClient'&&t.value!==''){
      const c=sellerFormClients[Number(t.value)];
      if(c){t.form.elements.clientName.value=c.name;t.form.elements.phone.value=c.phone||'';}
    }
    if(t.name==='date'||t.name==='durationDays')updateExpiryHint();
  }
  if(t.id==='sale-user'){userSalesScope=null;saleUser=t.value;render();}
  if(t.id==='import-file'&&t.files[0]){const f=t.files[0];if(f.size>300000)return toast('El archivo es muy grande (máximo 300 KB).');const box=document.querySelector('#import-form textarea');if(box)box.value=(await f.text()).slice(0,20000);}
  if(t.id==='report-month'){reportMonth=t.value;await reload();}
  if(t.closest('#sale-form')){if(t.name==='savedClient'){const c=(state.clients||[]).find(c=>c.id===t.value);const f=t.form;f.elements.clientName.value=c?.name||'';f.elements.phone.value=c?.phone||'';}if(t.name==='providerId')saleProviderChanged();if(t.name==='offerId')offerSelected();if(t.name==='phone'){let p=t.value.replace(/[\s()-]/g,'');if(p.startsWith('00'))p='+'+p.slice(2);if(p.startsWith('+')){const f=t.form,code=['591','51','54','55','56','57','52','34','1'].find(c=>p.startsWith('+'+c));if(code){f.elements.country.value=code;t.value=p.slice(code.length+1);}else f.elements.country.value='other';}}}
  if(t.closest('#money-form'))moneyHelp();
  if(t.id==='import-file'&&t.files[0]){const file=t.files[0];if(file.size>5_000_000)throw Error('El archivo supera 5 MB.');const payload=JSON.parse(await file.text());await api(t.dataset.mode==='restore'?'restore':'import-legacy',payload);await reload();toast('Archivo importado.');}
}catch(err){toast(err.message);}});
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action]');if(!b)return;const {action,id}=b.dataset;
  try{
    if(action==='nav'){if(!Object.hasOwn(navNames(),id))return;page=id;if(id==='support')resetSupport();if(id==='users')await loadUsers();if(id==='sales'){salesView='standard';userSalesScope=null;saleUser='';}if(id==='accounts'&&!isSeller()){resellerEpoch++;resellerData=null;resellerError='';resellerBusy=false;}if(isSeller()&&(id==='sales'||id==='finance')){resellerEpoch++;resellerData=null;resellerError='';resellerBusy=false;}render();window.scrollTo(0,0);}
    else if(action==='recovery-activate'){
      if(!window.confirm('Aplicar desde ahora: sueldo personal 20%, recuperación 20%, reinversión 30%, garantías 20%, marketing 10%. No cambia los saldos anteriores.'))return;
      await api('finance-recovery/activate',{});resetFinanceBudget();await reload();
    }
    else if(action==='admin-mfa')await adminMfaModal();
    else if(action==='vaultflow-link'){
      const data=await api('vaultflow/link',{});
      window.prompt('Copia este código en VaultFlow. Al generar uno nuevo, el anterior queda revocado.',data.token);
    } else if(action==='vaultflow-revoke'){
      await api('vaultflow/link',{revoke:true});toast('VaultFlow desvinculado.');
    }
    else if(action?.startsWith('combo-plan-'))await comboPlanAction(action,id);
    else if(action==='sales-view'){
      if(page!=='sales'||!['standard','assigned'].includes(id)||salesView===id)return;
      salesView=id;
      if(id==='assigned'){resellerEpoch++;resellerData=null;resellerError='';resellerBusy=false;}
      render();window.scrollTo(0,0);
    }
    else if(action==='account-scope'){
      if(isSeller()||page!=='accounts'||!['own','resellers','personal'].includes(id))return;
      accountViewScope=id;accountFilter='active';accountSearch='';render();$('#account-scope-'+id)?.focus();
    }
    else if(action==='reseller-account-archive'){
      if(!onResellerAccounts())return;
      b.disabled=true;
      try{await api('reseller-sales/'+encodeURIComponent(id),{accountArchived:b.dataset.archived!=='true'},'PATCH');await loadResellerSales();}
      finally{b.disabled=false;}
    }
    else if(action==='support-refresh')await loadSupport();
    else if(action==='support-send')supportForm(id);
    else if(action==='support-sale'){
      if(isSeller())return;
      page='sales';salesView='assigned';userSalesScope=null;resellerEpoch++;resellerData=null;resellerBusy=false;resellerError='';
      // Set busy before render to avoid starting a second request; explicit load below is awaited.
      resellerBusy=true;render();resellerBusy=false;await loadResellerSales();
      resellerDetail(id);
    }
    else if(action==='reseller-refresh')await loadResellerSales();
    else if(action==='seller-manual')saleForm();
    else if(action==='seller-edit'&&isSeller())sellerManualForm(id);
    else if(action==='reseller-edit-reviewed'){
      if(isSeller())return;
      b.disabled=true;
      try{await api('reseller-sales/'+encodeURIComponent(id),{acknowledgeSellerEdit:Number(b.dataset.version)},'PATCH');modal.close();await loadResellerSales();toast('Revisión registrada.');}
      finally{b.disabled=false;}
    }
    else if(action==='seller-expiry-use'){const f=b.closest('form');if(isSeller()&&f?.id==='seller-manual-form'&&b.dataset.due)f.querySelector('[name="expiresAt"]').value=b.dataset.due;}
    else if(action==='reseller-reconcile'){await resellerReconcileForm(id);}
    else if(action==='reseller-detail'){
      const legacy=b.dataset.legacy==='1';
      resellerDetail(id,legacy);
      if(b.dataset.reveal==='1'){
        const reveal=modal.querySelector('[data-action="reseller-secret"]');
        if(reveal)await revealResellerSecret(reveal.dataset.id,legacy);
      }
    }
    else if(action==='reseller-cost')resellerCostForm(id);
    else if(action==='reseller-secret'){b.disabled=true;await revealResellerSecret(id,b.dataset.legacy==='1');}
    else if(action==='catalog-run'){
      if(priceRequestBusy)return;
      priceRequestBusy=true;b.disabled=true;
      try{
        const result=await api('catalog-review/run',{});
        toast('Revisión solicitada. Los datos se mostrarán cuando el recolector entregue el resultado.');
        if(result.runId)priceRunId=result.runId;
      }finally{priceRequestBusy=false;await refreshPriceCatalog(true);}
    }
    else if(action==='catalog-tienda-pair'){
      if(priceReview?.tiendaReader?.active&&!confirm('Generar otro código desconecta el lector de Tienda Stream. ¿Continuar?'))return;
      b.disabled=true;
      const result=await api('catalog-review/tiendastream-pair',{mode:'issue'});
      openModal('Vincular lector local de Tienda Stream',`<p>Copiá solo este código para el lector local. No lo compartas por chat. Vence el ${esc(connectionTime(result.expiresAt))}.</p><label>Código para el lector<input readonly value="${esc(result.token)}" autocomplete="off" spellcheck="false"></label>`);
      await refreshPriceCatalog(true);
    }
    else if(action==='catalog-tienda-revoke'){
      if(!confirm('Tienda Stream dejará de actualizarse. Se conservan las lecturas anteriores. ¿Desvincular?'))return;
      await api('catalog-review/tiendastream-pair',{mode:'revoke'});await refreshPriceCatalog(true);toast('Lector de Tienda Stream desvinculado.');
    }
    else if(action==='catalog-tecno-pair'){
      const active=priceReview?.tecnoReader?.active;
      if(active&&!confirm('Generar otro código desconecta el lector que ya estaba vinculado. ¿Continuar?'))return;
      b.disabled=true;
      const result=await api('catalog-review/tecno-pair',{mode:'issue'});
      openModal('Vincular lector local de Tecno',`<p>Copiá este código solo en el programa local de Tecno. No es tu contraseña de Google. Se muestra una sola vez y vence el ${esc(connectionTime(result.expiresAt))}.</p><label>Código para el lector<input readonly value="${esc(result.token)}" autocomplete="off" spellcheck="false"></label><p class="help">En tu PC, el lector debe quedar abierto junto con su navegador dedicado. No compartas el código por chat.</p>`);
      await refreshPriceCatalog(true);
    }
    else if(action==='catalog-tecno-revoke'){
      if(!confirm('El lector dejará de enviar actualizaciones. Se conservarán las lecturas anteriores. ¿Desvincular?'))return;
      await api('catalog-review/tecno-pair',{mode:'revoke'});await refreshPriceCatalog(true);toast('Lector local desvinculado.');
    }
    else if(action==='portal-buy-preview'){
      if(!isSeller()||page!=='portal'||!/^\d{1,6}$/.test(id))return;
      const row=portalVisibleRows[Number(id)];if(!row)return;
      openModal('Compra de prueba',`<p><b>${esc(row.product)}</b></p><p>Precio de venta: <b>Por definir</b>.</p><p>Stock informado: ${esc(portalAvail[row.status]||portalAvail.unknown)}.</p><p class="help">Esta vista no crea un pedido, no cobra y no mueve saldo. La compra se habilitará solo después de fijar el precio y aprobar el piloto.</p><div class="actions">${button('close','Cerrar')}</div>`);
    }
    else if(action==='portal-refresh')await loadSellerPortal(true);
    else if(action==='portal-page'){portalPage+=Number(id||0);renderPortalRows();}
    else if(action==='catalog-page'){pricePage=Math.max(0,pricePage+Number(id||0));renderPriceRows();}
    else if(action==='close')modal.close();
    else if(action==='user-new'||action==='user-edit')userForm(id);
    else if(action==='import-open')importForm();
    else if(action==='streamzone-copy'){const r=await api('integrations/streamzone/status');if(!r.connected||!r.webhookUrl)throw Error('Primero conecta StreamZone.');await navigator.clipboard.writeText(r.webhookUrl);toast('URL privada del webhook copiada.');}
    else if(action==='generic-test'){b.disabled=true;const r=await api('integrations/generic/test',{id});toast('Conexión correcta: '+r.productCount+' productos. '+(r.balance===null?'Saldo no configurado.':'Saldo consultado.'));}
    else if(action==='canboso-test'){b.disabled=true;const result=await api('integrations/canboso/test',{});const box=$('#canboso-status');if(box){const d=result.diagnostic;const msg=d?(d.outcome==='empty'?'La clave respondió correctamente, pero no devolvió productos.':'Filas recibidas: '+d.received+' · Revisadas: '+d.inspected+' · Productos interpretados: '+d.mapped+'.'):'Productos interpretados: '+result.productCount+'.';box.textContent=msg+(result.balance?' Saldo API: '+result.balance.balance+' '+(result.balance.currency||'moneda no informada')+'.':'');}toast('Consulta de catálogo de Canboso completada.');}
    else if(action==='tg-read'){b.disabled=true;const r=await api('import/telegram',{providerId:id});await reload();connectionModal(id);toast(r.count+' ofertas por confirmar.');}
    else if(action==='tg-setup'){await api('telegram/setup',{});toast('Bot conectado.');}
    else if(action==='inbox-extract'){b.disabled=true;const r=await api('inbox/extract',{id});await reload();toast(r.count+' ofertas encontradas. Asígnalas a un distribuidor.');}
    else if(action==='inbox-discard'){if(confirm('¿Descartar este elemento de la bandeja?')){await api('inbox/discard',{id});await reload();}}
    else if(action==='inbox-apply')openModal('Asignar a un distribuidor',`<form id="inbox-form" data-id="${esc(id)}" class="form">${select('providerId','Distribuidor',providerOptions(activeProviders()[0]?.id))}<div class="notice full">Las ofertas quedarán en «Observaciones por confirmar» del distribuidor. Allí revisas y guardas cada una.</div>${submit('Asignar')}</form>`);
    else if(action==='user-sales'){
      const u=[usersData?.admin,...(usersData?.users||[])].find(u=>u?.id===id);if(!u||isSeller())return;
      userSalesScope={id,name:u.name,month:usersData.month||''};saleUser=id;saleSearch='';page='sales';
      salesView=u.stats?.resellerSales?'assigned':'standard';
      if(salesView==='assigned'){resellerEpoch++;resellerData=null;resellerError='';resellerBusy=false;}
      render();window.scrollTo(0,0);
    }
    else if(action==='user-sales-clear'){userSalesScope=null;saleUser='';render();}
    else if(action==='user-toggle'){const u=usersData.users.find(x=>x.id===id);if(u&&confirm((u.active===false?'¿Activar a ':'¿Desactivar a ')+u.name+'? '+(u.active===false?'':'Perderá el acceso de inmediato.'))){await api('users/active',{id,active:u.active===false});await loadUsers();render();}}
    else if(action==='my-password')openModal('Cambiar mi contraseña',`<form id="password-form" class="form"><label>Contraseña actual<input name="current" type="password" autocomplete="current-password" required maxlength="256"></label><label>Nueva contraseña (mínimo 10 caracteres)<input name="password" type="password" autocomplete="new-password" required minlength="10" maxlength="256"></label>${submit('Cambiar contraseña')}</form>`);
    else if(action==='reset-capital')openModal('Restablecer saldos',`<form id="reset-form" class="form"><div class="notice warning full">Todos los saldos pasarán a cero y el historial de capital y ventas quedará archivado. Se conservan clientes, cuentas, catálogo, distribuidores y usuarios. Primero se descargará un respaldo completo; guárdalo.</div><label class="full">Escribe RESTABLECER para confirmar<input name="confirm" autocomplete="off" required></label>${submit('Descargar respaldo y restablecer')}</form>`);
    else if(action==='combo-new'&&!isSeller())comboForm();
    else if(action==='combo-sale-template'&&!isSeller())applyComboSaleTemplate();
    else if(action==='combo-add-item')addComboRow();
    else if(action==='combo-remove-item'){b.closest('[data-combo-line]')?.remove();updateComboItems();}
    else if(action==='account-new'||action==='account-edit')accountForm(id);
    else if(action==='account-renew')renewalForm(id);
    else if(action==='personal-bulk')personalBulkForm();
    else if(action==='account-eye')await revealAccount(id);
    else if(action==='account-import'){b.disabled=true;const result=await api('accounts/import-sales',{});await reload();toast(result.count+' cuentas incorporadas. No se movió dinero.');}
    else if(action==='account-archive'){await api('accounts/archive',{id,revision:state.revision});await reload();}
    else if(action==='account-whatsapp')whatsappMenu(id);
    else if(action==='wa-template')await prepareAccountMessage(id,b.dataset.kind);
    else if(action==='wa-connect')connectWhatsapp();
    else if(action==='form-eye'){const el=b.closest('form').elements[b.dataset.field];el.type=el.type==='password'?'text':'password';b.textContent=el.type==='text'?'Ocultar':'👁 Mostrar';}
    else if(action==='budget-new')budgetForm(id);
    else if(action==='budget-history'){
      if((id!=='resellers'&&!budgetRollover.some(x=>x.id===id))||isSeller()||page!=='finance')return;
      if(openBudgetHistory.has(id))openBudgetHistory.delete(id);else openBudgetHistory.add(id);
      if((openBudgetHistory.has('resellers')&&!financeBudget?.resellerReferences)||([...openBudgetHistory].some(x=>x!=='resellers')&&!financeBudget?.history))await loadFinanceBudget();else renderFinanceBudget();
      document.getElementById('budget-history-button-'+id)?.focus();
    }
    else if(action==='start-finance-baseline'){if(state.financeBaseline){toast('El control financiero ya tiene punto de inicio.');return;}if(confirm('Esto marca tus saldos y deudas actuales como punto de partida. Las ventas anteriores se conservan, pero dejarán de formar parte del nuevo reparto. ¿Iniciar el control financiero desde hoy?'))await saveOperation({type:'finance_baseline',rate:state.settings.rate});}
    else if(action==='loan_refill'){ const l=(state.loans||[]).find(l=>l.pool&&Number(l.outstanding)>0&&(!id||l.id===id));if(!l){toast('No tienes un préstamo activo de caja chica para reponer.');return;}financeForm('loan_repay',l.id);const f=$('#finance-form');f.elements.returnTo.value='pool';loanFormPreview();}
    else if(action==='refresh')await reload();
    else if(action==='logout'){await api('logout',{});keepAccountScope();state=null;modal.close();login();}
    else if(action==='complete-sale-price'){
      const sale=state.operations.find(o=>o.id===id&&o.pricePending&&!isReversed(o.id));
      if(sale)openModal('Completar precio de venta',`<form id="complete-sale-price-form" data-id="${esc(id)}" class="form"><p class="full">${esc(sale.product)} · ${date(sale.date)}. No se moverán saldos.</p>${amount('unitPrice','Precio cobrado por unidad')}${select('currency','Moneda del cobro',opt('BOB','Bolivianos','BOB')+opt('USDT','USDT','BOB'))}${submit('Guardar precio')}</form>`);
    }
    else if(action==='reverse')openModal('Anular registro incorrecto',`<form id="reverse-form" data-id="${esc(id)}" class="form"><div class="notice warning full">Esto registra un movimiento inverso y conserva el original. No ejecuta un reembolso bancario. Úsalo para corregir registros equivocados; después registra la operación correcta.</div>${field('note','Motivo de anulación','','text',true)}${submit('Anular y corregir saldos')}</form>`);
    else if(action==='shop-admin'){
      b.disabled=true;
      const {createShopAdmin}=await import('./shop-admin.js');
      await createShopAdmin({api,openModal,toast,reload,modal}).open();
    }
    else if(action==='restore-providers')await saveConfig('restore-providers',{});
    else if(action==='binance-refresh')await refreshBinance();
    else if(action==='gudfy-read'){b.disabled=true;try{await api('provider/scan',{id});}catch(err){toast(err.message);}state=await api('state');showGudfyCatalog(id);}
    else if(action==='gudfy-pick')pickGudfy(id,Number(b.dataset.index));
    else if(action==='set-balance')balanceForm(id);
    else if(action==='new-client'||action==='edit-client')clientForm(id);
    else if(action==='clients')clientsModal();
    else if(action==='save-client-only'){
      const f=$('#sale-form')||$('#combo-form');await api('config',{type:'client',data:{name:f.elements.clientName.value,phone:normalizePhone(f)},revision:state.revision});
      state=await api('state');render();toast('Cliente guardado. La venta no se ha registrado ni se han movido saldos.');
    }
    else if(action==='check-offer-link'){const result=await api('offers/link-check',{id});await reload();toast(offerLinkLabels[result.status]||'Enlace requiere revisión');}
    else if(action==='review'||action==='open-offer')reviewProvider(action==='open-offer'?state.offers.find(o=>o.id===id)?.providerId:id,action==='open-offer'?state.offers.find(o=>o.id===id)?.url:'');
    else if(action==='review-go')loadReviewURL();
    else if(action==='ai-check'){b.disabled=true;const box=$('#ai-status');box.textContent='Probando conexión…';try{const r=await api('ai/check',{});box.textContent=r.message;}catch(err){box.textContent=err.message;}}
    else if(['loan_receive','loan_repay','loan_draw','salary'].includes(action))financeForm(action,id);
    else if(action==='recharge-provider'){if(!isSeller())moneyForm('transfer',id,'provider_recharge');}
    else if(action==='buy-usdt'){if(!isSeller())moneyForm('transfer','','buy_usdt');}
    else if(action==='money-quote-use'){const f=$('#money-form');if(f&&freshMoneyQuote(binanceQuote)){f.querySelector('[name="rate"]').value=binanceQuote.rate;moneyHelp();}}
    else if(action==='inventory-new')inventoryForm();else if(action==='inventory-sell')saleForm(id,b.dataset.slot);else if(action==='new-sale')saleForm();else if(['deposit','transfer','withdrawal'].includes(action))moneyForm(action);
    else if(action==='new-wallet')openModal('Añadir método de capital',`<form id="wallet-form" class="form">${field('name','Nombre','','text',true)}${select('currency','Moneda',opt('BOB','Bolivianos','BOB')+opt('USDT','USDT','BOB'))}<p class="help full">Se crea con saldo cero. Pulsa Establecer saldo en Capital para escribir cuánto dinero tienes ahora.</p>${submit('Crear método')}</form>`);
    else if(action==='new-provider'||action==='edit-provider')providerForm(id);
    else if(action==='new-offer'||action==='edit-offer')offerForm(id);
    else if(action.startsWith('archive-')){const collection={'archive-wallet':'wallets','archive-provider':'providers','archive-offer':'offers'}[action];if(confirm('¿Archivar este registro? Se conservará su historial.'))await saveConfig('archive',{collection,id});}
    else if(action==='unarchive')await saveConfig('archive',{collection:b.dataset.collection,id});
    else if(action==='connection')reviewProvider(id);
    else if(action==='scan'){b.disabled=true;await api('provider/scan',{id});await reload();connectionModal(id);}
    else if(action==='scan-all'){b.disabled=true;let count=0;for(const p of activeProviders()){try{await api('provider/scan',{id:p.id});count++;}catch{}}await reload();toast(`Revisión terminada: ${count} proveedores procesados. Consulta el estado de cada uno.`);}
    else if(action==='candidate')offerForm('',provider(id).scan.candidates[Number(b.dataset.index)],id);
    else if(action==='sync-provider-api'){
      const connection=provider(id)?.apiConnection;if(!connection)return;
      b.disabled=true;
      try{
        const result=connection.kind==='canboso'
          ?await api('canboso/sync',{providerId:id})
          :await api('integrations/generic/sync',{providerId:id,integrationId:connection.id});
        await reload();connectionModal(id);toast(result.count+' productos observados; no se realizaron compras.');
      }catch(err){await reload();connectionModal(id);toast(err.message);}
    }
    else if(action==='bulk-offers')bulkOfferForm(id);
    else if(action==='bulk-select-all'||action==='bulk-select-none'){const f=$('#bulk-offer-form');if(f)f.querySelectorAll('input[name="selected"]:not(:disabled)').forEach(x=>x.checked=action==='bulk-select-all');}
    else if(action==='all-months'){reportMonth='';await reload();}
    else if(action==='print')window.print();
    else if(action==='backup')await download('/api/backup','jacare-backup-'+today()+'.json');
    else if(action==='csv')await download('/api/report?format=csv'+(reportMonth?'&month='+reportMonth:''),'jacare-reporte.csv');
    else if(action==='restore'||action==='legacy-import'){if(confirm(action==='restore'?'Se restaurará el backup v4 solo si esta base no tiene movimientos. ¿Continuar?':'Se conservará el backup v3 como histórico separado, sin modificar saldos. ¿Continuar?')){const f=$('#import-file');f.dataset.mode=action;f.value='';f.click();}}
    else if(action==='legacy-view'){const legacy=await api('legacy'),d=legacy?.data;openModal('Histórico de la versión anterior',d?`<div class="notice">Consulta histórica. Estos datos no modifican el capital ni los resultados v4.</div><p>${d.accounts.length} cuentas · ${d.clients.length} clientes · ${d.transactions.length} movimientos</p><div class="table-wrap"><table><thead><tr><th>Cuenta / plataforma</th><th>Vencimiento</th><th>Cliente</th></tr></thead><tbody>${d.accounts.map(a=>`<tr><td>${esc(a.platform||a.name||'Cuenta')}</td><td>${esc(a.expiry||a.expiresAt||'—')}</td><td>${esc(d.clients.find(c=>c.id===a.clientId)?.name||a.client||'—')}</td></tr>`).join('')}</tbody></table></div><p class="help">El respaldo completo v4 incluye el archivo original v3 con sus movimientos.</p>`:empty('Sin archivo histórico.'));}
    else if(action==='whatsapp'){const renewalId=state.operations.find(o=>o.id===id)?.renewalAccountId;const linked=(state.accounts||[]).filter(a=>(renewalId?a.id===renewalId:a.saleId===id)&&!a.archived&&!a.cancelled);const a=linked[0];if(linked.length>1)openModal('Cuentas del combo',`<div class="actions">${linked.map(x=>button('account-whatsapp',esc(x.product),x.id)).join('')}</div>`);else if(a)whatsappMenu(a.id);else toast('Abre Cuentas y pulsa Incorporar ventas anteriores para preparar la entrega.');}
  }catch(err){toast(err.message);}finally{b.disabled=false;}
});
async function download(url,name){const r=await fetch(url,{headers:accountHeaders(url)});if(!r.ok)throw Error('No se pudo descargar; comprueba tu sesión.');const blob=await r.blob(),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
Promise.resolve().then(()=>otherAccountPage()?login():reload()).catch(err=>{login();if(!err.message.includes('Inicia sesión'))$('#login-error').textContent=err.message;});

// Edición explícita de saldo: se registra la diferencia sin alterar ganancias.
function balanceForm(id){
 const w=wallet(id);if(!w)return;
 const pen=providerPolicy(provider(w.providerId))?.currency==='PEN',migrate=pen&&w.currency!=='PEN';
 openModal('Establecer saldo · '+w.name,`<form id="balance-form" class="form" data-id="${esc(id)}" data-balance="${esc(w.balance)}"><p class="notice full">Introduce el total que tienes ahora, no el importe que deseas añadir. Este ajuste no registra una venta ni una ganancia.</p>${amount('amount',pen?'Saldo actual en soles (PEN)':'Saldo actual (puede ser cero)',migrate||w.currency==='CREDIT'?'':w.balance,false)}${pen?'<input name="currency" type="hidden" value="PEN">':w.currency==='CREDIT'?select('currency','Moneda de tu dinero',opt('USDT','USDT','USDT')+opt('BOB','Bolivianos','USDT')):`<p>Moneda: <b>${currency(w.currency)}</b></p>`}${pen?amount('basisUSDT','Valor de adquisición del saldo actual en USDT',migrate?'':w.basisUSDT,false)+'<p class="help full">Si aún no anotaste una recarga, registra primero el saldo anterior, después la recarga con USDT pagados y soles recibidos. No se cambia Binance al establecer saldo.</p>':''}${field('note','Motivo','Actualización de saldo actual','text',true)}${migrate||w.currency==='CREDIT'?'<p class="help full">Se conserva el historial anterior. No se convierte automáticamente el saldo antiguo: tú confirmas el importe actual y su moneda.</p>':''}${submit('Guardar saldo actual')}</form>`);$('#balance-form').elements.amount.required=true;if(pen)$('#balance-form').elements.basisUSDT.required=true;
}
function clientForm(id){const c=(state.clients||[]).find(c=>c.id===id)||{};openModal(c.id?'Editar cliente':'Guardar cliente sin venta',`<form id="client-form" data-id="${esc(c.id||'')}" class="form">${field('clientName','Nombre',c.name||'','text',true)}${select('country','Código de país',[['591','Bolivia +591'],['51','Perú +51'],['54','Argentina +54'],['55','Brasil +55'],['56','Chile +56'],['57','Colombia +57'],['52','México +52'],['34','España +34'],['1','EE. UU. / Canadá +1'],['other','Otro (número con +)']].map(([v,l])=>opt(v,l,'591')).join(''))}${field('phone','WhatsApp (opcional)',c.phone||'','tel')}<p class="help full">No requiere saldo. No registra una venta ni mueve dinero.</p>${submit('Guardar cliente')}</form>`);}
function clientsModal(){openModal('Clientes guardados',`<div class="actions">${button('new-client','＋ Cliente')}</div>${(state.clients||[]).map(c=>`<div class="row"><span>${esc(c.name)}<small>${esc(c.phone||'Sin WhatsApp')}</small></span>${button('edit-client','Editar',c.id)}</div>`).join('')||empty('Todavía no hay clientes guardados.')}`);}
function reviewURL(value){const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)throw Error('Usa un enlace HTTPS sin contraseñas.');return u.href;}
function reviewProvider(id,source){const p=provider(id);if(!p)return;const url=reviewURL(source||p.url);openModal('Revisión manual · '+p.name,`<div class="review-toolbar"><label>Dirección del distribuidor / producto<input id="review-url" type="url" value="${esc(url)}"></label>${button('review-go','Abrir dirección')}</div><p class="help">La ventana depende de que el proveedor permita incrustar su página e iniciar sesión. Si aparece en blanco o bloqueada, usa <a id="review-external" href="${esc(url)}" target="_blank" rel="noopener noreferrer">abrir en otra pestaña</a> y conserva este formulario para anotar. Jacare no puede quitar ese bloqueo.</p><div class="review-grid"><iframe id="provider-frame" title="Página del distribuidor ${esc(p.name)}" sandbox="allow-scripts allow-forms allow-same-origin allow-popups" referrerpolicy="no-referrer"></iframe><section class="review-notes"><h3>Añadir producto rápido</h3><form id="review-product-form" class="form">${select('providerId','Distribuidor',providerOptions(id))}${field('product','Nombre del producto','','text',true)}${select('variant','Tipo de cuenta',opt('Perfil','Perfil','Perfil')+opt('Cuenta completa','Cuenta completa','Perfil')+opt('Individual','Individual','Perfil')+opt('Otro','Otro','Perfil'))}${amount('price','Precio')}${select('currency','Moneda',opt('USDT','USDT','USDT')+opt('BOB','Bolivianos','USDT')+opt('USD','USD (precio publicado)','USDT'))}${amount('duration','Duración','1')}${select('unit','Tiempo',opt('meses','Meses','meses')+opt('dias','Días','meses')+opt('unico','Pago único','meses'))}${field('guarantee','Garantía','Por confirmar')}${amount('stock','Cantidad disponible','',false)}${field('url','Enlace directo del producto',url,'url',true)}${textfield('notes','Detalles / plan')}<p class="help full">El enlace se rellena con la dirección abierta aquí. Si navegas dentro de la página, pega el enlace exacto del producto: Jacare no puede leerlo automáticamente. Puedes editar o eliminar el producto desde el catálogo.</p><p class="error full" role="alert"></p><button class="primary">Guardar producto y continuar</button></form></section></div>`);modal.classList.add('review-dialog');if(id==='gudfy'||new URL(url).hostname==='gudfy.com'){showGudfyCatalog(id);}else if(url)loadReviewURL();}
function loadReviewURL(){const url=reviewURL($('#review-url').value);$('#review-external').href=url;$('#review-product-form').elements.url.value=url;if(new URL(url).hostname==='gudfy.com'){toast('Gudfy bloquea ventanas externas. Usa el catálogo público integrado o abre su página en otra pestaña.');return;}if(!$('#provider-frame')){toast('En esta vista usa el catálogo de Gudfy o el enlace externo. El enlace del producto sí quedó actualizado.');return;}$('#provider-frame').src=url;$('#review-external').href=url;$('#review-product-form').elements.url.value=url;}

// Cotización independiente: no modifica la tasa comercial ni ventas ya registradas.
let binanceQuotePending=null;
async function refreshBinance(){
  if(!state)return;
  if(binanceQuotePending)return binanceQuotePending;
  binanceQuotePending=(async()=>{
    try{binanceQuote=await api('binance');}
    catch{binanceQuote={...binanceQuote,stale:true,error:'No se pudo consultar Binance.'};}
    renderMoneyQuote();
    renderMarketRate();
    if(state&&!modal.open&&['overview','capital'].includes(page))render();
  })();
  try{await binanceQuotePending;}finally{binanceQuotePending=null;}
}
setInterval(()=>{if(state&&!document.hidden)refreshBinance();},60000);
document.addEventListener('visibilitychange',()=>{if(state&&!document.hidden)refreshBinance();});
function capitalSummaryHTML(){
 const q=binanceQuote,rate=q?.rate?Number(q.rate):null;
 const liquid=activeWallets().filter(w=>!w.providerId);
 const retained=activeWallets().filter(w=>w.providerId&&!['gudfy','premium','marketflix'].includes(w.providerId));
 const bob=w=>w.currency==='BOB'?Number(w.balance):rate?Number(['CREDIT','PEN'].includes(w.currency)?w.basisUSDT:w.balance)*rate:null;
 const sum=rows=>rows.some(w=>bob(w)===null)?null:rows.reduce((n,w)=>n+bob(w),0);
 const inventoryValue=Number(summary.finance.inventoryBOB||0),liq=sum(liquid),held=sum(retained),total=liq===null||held===null?null:liq+held;
 const debts=(state.loans||[]).filter(l=>Number(l.outstanding)>0),debt=debts.some(l=>l.currency==='USDT'&&!rate)?null:debts.reduce((n,l)=>n+Number(l.outstanding)*(l.currency==='BOB'?1:rate),0);
 const equity=total===null||debt===null?null:total-debt;
 const fmt=n=>n===null?'Pendiente de Binance':money(n)+' Bs';
 const quoteHTML=`<section class="notice"><b>${esc(marketRateText(q))}</b> ${button('binance-refresh','Actualizar')} <a href="https://p2p.binance.com/en/trade/all-payments/USDT?fiat=BOB" target="_blank" rel="noopener">Ver Binance</a><small>Referencia de compra, no precio garantizado para tu monto o banco. Se consulta cada minuto mientras usas Jacare. Tasa comercial de ventas: ${money(state.settings.rate)} Bs.</small></section>`;
 const cards=`<div class="stats"><div class="card featured"><div class="card-label">Capital total en BOB</div><div class="value">${fmt(total)}</div><small>${q?.stale?'Valoración con última referencia disponible':'Banco + billeteras + proveedores; incluye dinero prestado'}</small></div><div class="card"><div class="card-label">Resultado del período</div><div class="value">${money(summary.profitBOB)} Bs</div><small>Incluye estimaciones · revisa Control financiero</small></div><div class="card"><div class="card-label">Dinero líquido en BOB</div><div class="value">${fmt(liq)}</div><small>USDT valorados con Binance P2P</small></div><div class="card"><div class="card-label">Capital en proveedores</div><div class="value">${fmt(held)}</div><small>Gudfy y Marketflix no tienen saldo retenido</small></div></div>`;
 const detail=`<div class="notice"><b>Deuda pendiente: ${fmt(debt)} · Capital propio neto: ${fmt(equity)}</b><small>Costo pendiente de recuperar en perfiles: ${money(inventoryValue)} Bs (fuera del capital monetario). El capital total incluye dinero prestado. La variación de Binance cambia la valoración, no la ganancia de ventas.</small></div><div class="grid"><section class="panel"><h2>Banco y billeteras</h2>${liquid.map(w=>'<div class="row"><span>'+esc(w.name)+'<small>'+money(w.balance)+' '+currency(w.currency)+(w.currency==='PEN'?' · '+money(w.basisUSDT)+' USDT (costo)':'')+'</small></span><b>'+fmt(bob(w))+'</b></div>').join('')}</section><section class="panel"><h2>Saldo por distribuidor</h2>${retained.map(w=>'<div class="row"><span>'+esc(w.name)+'<small>'+money(w.balance)+' '+currency(w.currency)+(w.currency==='PEN'?' · '+money(w.basisUSDT)+' USDT (costo)':'')+'</small></span><b>'+fmt(bob(w))+'</b></div>').join('')||empty('Sin saldos de proveedores configurados.')}</section></div>`;
 return mobileEntry()?cards+detail:quoteHTML+cards+detail;
}
function showGudfyCatalog(id){
 const frame=$('#provider-frame');if(frame){const panel=document.createElement('section');panel.id='gudfy-catalog';panel.className='panel';frame.replaceWith(panel);}
 const panel=$('#gudfy-catalog');if(!panel)return;const p=provider(id);
 panel.innerHTML='<h3>Catálogo público de Gudfy</h3><p class="help">Gudfy bloquea abrir su sitio dentro de otra web (SAMEORIGIN). Esta vista lee únicamente productos públicos; no reproduce su sesión privada. Para iniciar sesión usa el enlace de otra pestaña.</p>'+button('gudfy-read','Leer / actualizar catálogo',id)+(p.scan?.candidates||[]).map((c,i)=>'<div class="row"><span>'+esc(c.product)+'<small>'+esc(c.variant)+' · '+(c.price==null?'Precio por confirmar':money(c.price)+' '+currency(c.currency))+'</small></span>'+button('gudfy-pick','Anotar',id,'data-index="'+i+'"')+'</div>').join('')+'<p class="help">'+esc(p.scan?.message||'Pulsa Leer / actualizar catálogo para consultar productos.')+'</p>';
}
function pickGudfy(id,index){const c=provider(id)?.scan?.candidates?.[index],f=$('#review-product-form');if(!c||!f)return;for(const k of ['product','price','currency','duration','unit','guarantee','stock','url','notes'])if(f.elements[k])f.elements[k].value=c[k]??'';f.elements.notes.value=[c.variant,c.notes].filter(Boolean).join(' · ');f.elements.variant.value=/perfil/i.test(c.variant)?'Perfil':/completa/i.test(c.variant)?'Cuenta completa':'Otro';}

// Panel de cuentas y preparación de mensajes; el envío lo confirma el usuario en WhatsApp.
let accountSearch='',accountFilter='active',accountSection='clients',accountViewScope='own';
const emptyResellerAccountFilters=()=>({seller:'',query:'',provider:'',type:''});
let resellerAccountFilters=emptyResellerAccountFilters();
const onResellerAccounts=()=>page==='accounts'&&!isSeller()&&accountViewScope==='resellers';
const onPersonalAccounts=()=>page==='accounts'&&!isSeller()&&accountViewScope==='personal';
const renewabilityLabels={yes:'Renovable',no:'No renovable',unknown:'Por confirmar'};
const renewableLabel=value=>Object.hasOwn(renewabilityLabels,value)?renewabilityLabels[value]:renewabilityLabels.unknown;
const renewableField=(value='unknown')=>select('renewability','Renovación del servicio',Object.entries(renewabilityLabels).map(([v,l])=>opt(v,l,Object.hasOwn(renewabilityLabels,value)?value:'unknown')).join(''));
const accountViewScopes=()=>isSeller()?'':`<div class="actions gap" aria-label="Vistas de cuentas">${[['own','Jacaré Store'],['resellers','Revendedores'],['personal','Mis cuentas']].map(([id,label])=>button('account-scope',label,id,`id="account-scope-${id}" aria-pressed="${accountViewScope===id}" class="${accountViewScope===id?'primary':''}"`)).join('')}</div>`;
const normalizeAccountSearch=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
function resetAccountViews(){
 accountSearch='';accountFilter='active';accountSection='clients';accountViewScope='own';resellerAccountFilters=emptyResellerAccountFilters();
 openAccountGroups.clear();
}
function accountExpirySummary(rows){
 const valid=rows.filter(a=>!a.cancelled),diffs=valid.map(a=>a.expiresAt?days(a.expiresAt):NaN),expired=diffs.filter(x=>x<0).length;
 const upcoming=diffs.filter(x=>x>=0),unknown=diffs.filter(x=>!Number.isFinite(x)).length;
 if(!valid.length)return 'Venta anulada';
 if(valid.length===1)return expired?'Vencida':unknown?'Sin vencimiento':upcoming[0]===0?'Vence hoy':upcoming[0]===1?'Queda 1 día':'Quedan '+upcoming[0]+' días';
 const next=upcoming.length?Math.min(...upcoming):null;
 return [next===null?'':next===0?'Próxima: hoy':next===1?'Próxima: en 1 día':'Próxima: en '+next+' días',expired?expired+(expired===1?' vencida':' vencidas'):'',unknown?unknown+' sin vencimiento':''].filter(Boolean).join(' · ');
}
const accountFilterOptions=()=>[['active','Todas sin archivar'],['soon','Vencen en menos de 5 días'],['expired','Vencidas'],['archived','Archivadas']].map(([v,l])=>opt(v,l,accountFilter)).join('');
const visibleAccountByStatus=a=>(accountFilter==='archived'?!!a.archived:!a.archived)&&
 (accountFilter==='soon'?!a.cancelled&&a.expiresAt&&days(a.expiresAt)>=0&&days(a.expiresAt)<5:
  accountFilter==='expired'?!a.cancelled&&a.expiresAt&&days(a.expiresAt)<0:true);
function resellerAccountsData(){
 const sellers=new Map((state.users||[]).map(u=>[u.id,u.name||u.username]));
 const rows=finishedResellerRows().map(s=>{
   const a=s.accountId?account(s.accountId):null;
   return {...s,record:s,accountRow:a,owner:s.resellerId,seller:s.resellerName||sellers.get(s.resellerId)||'Revendedor',
    client:s.clientName||a?.client?.name||'',email:s.accountEmail||a?.username||'',expiresAt:s.expiresAt||a?.expiresAt||'',
    accountType:s.serviceType||a?.accountType||'',supplier:s.providerName||(a?accountProviderName(a):''),
    archived:a?!!a.archived:!!s.accountArchived,cancelled:!!a?.cancelled,renewability:s.renewability??a?.renewability};
 });
 const linked=new Set(rows.map(r=>r.accountRow?.id).filter(Boolean));
 for(const a of state.accounts||[])if(!a.personal&&a.ownerId&&a.ownerId!=='admin'&&!linked.has(a.id)){
  rows.push({...a,accountRow:a,owner:a.ownerId,seller:sellers.get(a.ownerId)||'Revendedor anterior',
   client:a.client?.name||'',email:a.username||'',supplier:accountProviderName(a)});
 }
 return rows;
}
function resellerAccountsView(){
 const fields=[['seller','Buscar revendedor','Ej. Hamet'],['query','Servicio, cliente o correo','Ej. Netflix o correo'],['provider','Distribuidor','Ej. TecnoStream'],['type','Tipo de cuenta','Ej. Perfil']];
 return head('Cuentas de revendedores','Busca por revendedor y filtra sus cuentas. Los distribuidores solo se muestran en Central.')+accountViewScopes()
  +`<section class="panel account-groups"><h2>Revendedores</h2><div class="filters">${fields.map(([id,label,hint])=>`<label>${label}<input id="reseller-account-${id}" value="${esc(resellerAccountFilters[id])}" placeholder="${hint}" autocomplete="off"></label>`).join('')}<label>Mostrar<select id="account-filter">${accountFilterOptions()}</select></label></div><p class="help" id="reseller-accounts-status" role="status"></p><div id="reseller-accounts-rows"></div></section>`;
}
function renderResellerAccounts(){
 if(!onResellerAccounts())return;
 const element=$('#reseller-accounts-rows'),status=$('#reseller-accounts-status');if(!element||!status)return;
 status.textContent=resellerError||(resellerBusy?'Consultando Central…':'');
 const f=Object.fromEntries(Object.entries(resellerAccountFilters).map(([k,v])=>[k,normalizeAccountSearch(v)]));
 const groups=new Map();
 for(const a of resellerAccountsData().filter(a=>visibleAccountByStatus(a)&&normalizeAccountSearch(a.seller).includes(f.seller)&&
  normalizeAccountSearch([a.product,a.client,a.email].join(' ')).includes(f.query)&&normalizeAccountSearch(a.supplier).includes(f.provider)&&normalizeAccountSearch(a.accountType).includes(f.type))
  .sort((a,b)=>(a.expiresAt||'9999').localeCompare(b.expiresAt||'9999'))){
   if(!groups.has(a.owner))groups.set(a.owner,{name:a.seller,rows:[]});groups.get(a.owner).rows.push(a);
 }
 element.innerHTML=[...groups].map(([key,g])=>{
  const token='resellers:'+key;
  return `<details class="account-group" data-account-group="${esc(token)}"${openAccountGroups.has(token)||Object.values(f).some(Boolean)?' open':''}>
   <summary><span>${esc(g.name)}</span>${groupExpiryBadge(g.rows)}<small>${g.rows.length} ${g.rows.length===1?'cuenta':'cuentas'} · ${esc(accountExpirySummary(g.rows))}</small></summary>
   <div class="table-wrap"><table><thead><tr><th>Días</th><th>Servicio / cliente</th><th>Usuario / correo</th><th>Distribuidor</th><th>Vencimiento</th><th>Acciones</th></tr></thead><tbody>
   ${g.rows.map(a=>`<tr><td>${dayBadge(a)}</td><td><b>${esc(a.product)}</b><small>${esc(a.client||'Sin cliente')} · ${esc(a.accountType||'Tipo sin registrar')}</small><small>${esc(renewableLabel(a.renewability))}</small></td><td>${esc(a.email||'Sin correo')}</td><td>${esc(a.supplier||'Sin registrar')}</td><td>${a.expiresAt?date(a.expiresAt):'Sin vencimiento'}</td><td><div class="actions">
    ${a.record?button('reseller-detail','Ver detalle',a.record.id):(!a.archived&&!a.cancelled?button('account-edit','Ver ficha',a.id):'')}
    ${a.archived||(!a.cancelled&&a.expiresAt&&days(a.expiresAt)<0)?a.accountRow?button('account-archive',a.archived?'Restaurar':'Archivar vencida',a.accountRow.id):button('reseller-account-archive',a.archived?'Restaurar':'Archivar vencida',a.id,`data-archived="${a.archived}"`):''}
   </div></td></tr>`).join('')}</tbody></table></div></details>`;
 }).join('')||(!resellerBusy?empty('No hay cuentas que coincidan con los filtros.'):'');
}
document.addEventListener('input',e=>{
 if(!onResellerAccounts())return;
 const key=e.target.id?.match(/^reseller-account-(seller|query|provider|type)$/)?.[1];
 if(key){resellerAccountFilters[key]=e.target.value;renderResellerAccounts();}
});
const openAccountGroups=new Set();
document.addEventListener('toggle',e=>{
 const group=e.target,key=group.dataset?.accountGroup;
 if(!key||!group.isConnected)return;
 if(group.hasAttribute('open'))openAccountGroups.add(key);
 else{openAccountGroups.delete(key);hideAccountSecrets();}
},true);
const account=id=>(state.accounts||[]).find(a=>a.id===id);
const eyes=new Map();
function hideAccountSecrets(){for(const [id,timer] of eyes){clearTimeout(timer);const el=document.getElementById('secret-'+id);if(el){el.value='';el.type='password';}const b=document.querySelector('[data-action="account-eye"][data-id="'+id+'"]');if(b){b.textContent='👁';b.setAttribute('aria-label','Mostrar contraseña');b.setAttribute('aria-pressed','false');}}eyes.clear();}
function groupExpiryBadge(rows){
 // A group may contain several different dates. Show its most urgent known
 // non-cancelled expiration, while retaining the textual breakdown and the
 // individual account badges so this is never mistaken for every profile.
 const valid=rows.filter(a=>!a.cancelled);
 const dated=valid.filter(a=>Number.isFinite(days(a.expiresAt||'')))
   .sort((a,b)=>days(a.expiresAt)-days(b.expiresAt));
 const representative=dated[0]||valid[0]||{cancelled:true};
 return `<span class="group-expiry-badge" title="${rows.length>1?'Vencimiento más urgente del grupo':'Vencimiento de la cuenta'}">${dayBadge(representative)}</span>`;
}
function dayBadge(a){
 if(a.cancelled)return '<span class="days-square expired"><b>—</b><small>Anulada</small></span>';
 const d=days(a.expiresAt||'');
 if(!Number.isFinite(d))return '<span class="days-square neutral" aria-label="Sin vencimiento registrado"><b>∞</b><small>Sin fecha</small></span>';
 const label=d<0?'Vencida':d===0?'Vence hoy':d===1?'día':'días';
 return `<span class="days-square ${d<0?'expired':d<5?'soon':''}" aria-label="${d<0?'Venció hace '+Math.abs(d)+(d===-1?' día':' días'):d===0?'Vence hoy':d===1?'Falta 1 día':'Faltan '+d+' días'}"><b>${Math.abs(d)}</b><small>${label}</small></span>`;
}
const accountProviderName=a=>provider(a.providerId)?.name||a.providerName||'';
function accountProviderFields(a){
 if(isSeller())return '';
 const id=a.providerId||'',custom=!id&&!!a.providerName;
 const opts=opt('','Sin proveedor registrado',id|| (custom?':manual:':''))+providerOptions(id)+
  (id&&!activeProviders().some(p=>p.id===id)?opt(id,accountProviderName(a)||'Proveedor histórico',id):'')+
  opt(':manual:','Otro proveedor (escribir nombre)',custom?':manual:':'');
 return select('accountProvider','Proveedor de compra',opts)+
  `<label id="account-provider-custom"${custom?'':' hidden'}>Nombre del proveedor<input name="accountProviderName" value="${esc(custom?a.providerName:'')}" maxlength="150" ${custom?'required':'disabled'}></label>`;
}
function comboAccountRows(rows){
 const grouped=new Map();
 for(const a of rows)if(a.comboItem&&a.saleId){if(!grouped.has(a.saleId))grouped.set(a.saleId,[]);grouped.get(a.saleId).push(a);}
 const seen=new Set();
 return rows.flatMap(a=>{
  if(!a.comboItem||!a.saleId)return [{a}];
  if(seen.has(a.saleId))return [];
  seen.add(a.saleId);
  return grouped.get(a.saleId).sort((x,y)=>x.comboItem-y.comboItem).map((a,i)=>({a,group:i===0}));
 });
}
let comboRowNumber=0;
function addComboRow(seed={}){
 const container=$('#combo-items');if(!container||container.children.length>=10)return;
 const k=String(++comboRowNumber),eligible=(state.inventory||[]).filter(x=>!x.cancelled);
 const slots=eligible.flatMap(b=>b.slots.filter(s=>!s.saleId&&!s.reserved).map(s=>opt(JSON.stringify([b.id,s.number]),b.product+' · Perfil '+s.number+' · vence '+date(b.expiresAt),''))).join('');
 container.insertAdjacentHTML('beforeend',`<fieldset class="panel full combo-line" data-combo-line="${k}"><legend>Cuenta</legend>
  <div class="form">
  ${select('slot_'+k,'Perfil de inventario propio',opt('','Sin vincular a inventario','')+slots)}
  ${field('expiry_'+k,'Vencimiento','','date')}
  <div class="form full" data-combo-manual>
   ${field('product_'+k,'Servicio',seed.name||'','text',true)}
   ${field('type_'+k,'Tipo de cuenta / duración (opcional)',seed.serviceType||'')}
   <div class="form full" data-combo-item-cost>${select('provider_'+k,'Proveedor',opt('','Selecciona el proveedor',seed.providerId||'')+providerOptions(seed.providerId||''))}
   ${amount('cost_'+k,'Costo de esta cuenta',seed.cost||'')}
   ${select('costCurrency_'+k,'Moneda del costo ya pagado',opt('BOB','Bolivianos','BOB')+opt('USDT','USDT','BOB'))}
   ${select('alreadyPaid_'+k,'Compra del proveedor',opt('true','Ya pagada: no descontar otra vez','true')+opt('false','Registrar costo contra el saldo del proveedor','true'))}</div>
  </div>
  ${button('combo-remove-item','Quitar cuenta',k)}
  </div></fieldset>`);
 updateComboItems();
}
function updateComboItems(){
 const f=$('#combo-form');if(!f)return;
 const rows=[...f.querySelectorAll('[data-combo-line]')],mode=f.elements.historyMode.value;
 const historical=mode!=='current',shared=mode==='history-total';
 f.elements.saleDate.disabled=!historical;
 const group=f.querySelector('[data-combo-shared-purchase]');
 group.hidden=!shared;group.style.display=shared?'':'none';
 group.querySelectorAll('input,select').forEach(control=>control.disabled=!shared);
 f.elements.sharedProvider.required=shared;
 const destination=f.elements.destinationId;
 for(const option of destination.options)option.disabled=shared&&wallet(option.value)?.currency!=='BOB';
 if(shared&&wallet(destination.value)?.currency!=='BOB')destination.value=[...destination.options].find(o=>!o.disabled)?.value||'';
 f.querySelector('button.primary').textContent=historical?'Guardar venta anterior y cuentas':'Registrar un solo cobro y guardar las cuentas';
 rows.forEach((row,index)=>{
  const k=row.dataset.comboLine,slot=f.elements['slot_'+k],chosen=!shared&&!!slot.value;
  slot.disabled=shared;slot.closest('label').hidden=shared;slot.closest('label').style.display=shared?'none':'';
  row.querySelector('legend').textContent='Cuenta '+(index+1);
  const manual=row.querySelector('[data-combo-manual]');
  manual.hidden=chosen;manual.style.display=chosen?'none':'';
  manual.querySelectorAll('input,select').forEach(x=>x.disabled=chosen);
  const itemCost=row.querySelector('[data-combo-item-cost]');
  itemCost.hidden=shared;itemCost.style.display=shared?'none':'';
  for(const input of itemCost.querySelectorAll('input,select'))input.disabled=shared||chosen;
  f.elements['alreadyPaid_'+k].disabled=chosen||historical;
  f.elements['costCurrency_'+k].disabled=shared||chosen||!historical&&f.elements['alreadyPaid_'+k].value==='false';
  const wording=f.elements['cost_'+k].closest('label').firstChild;
  const moneyAccount=providerCostWallet(provider(f.elements['provider_'+k].value));
  wording.nodeValue=!historical&&f.elements['alreadyPaid_'+k].value==='false'?'Costo en '+(moneyAccount?currency(moneyAccount.currency):'moneda del proveedor'):'Costo de esta cuenta';
  row.querySelector('[data-action="combo-remove-item"]').disabled=rows.length<=2;
 });
 f.querySelector('[data-action="combo-add-item"]').disabled=rows.length>=10;
}
const comboSalePlans=new WeakMap();
async function loadComboSaleTemplates(form){
 if(isSeller()||!form)return;
 const status=form.querySelector('[data-combo-template-status]');
 try{
  const data=await api('combo-plans');
  if($('#combo-form')!==form||isSeller())return;
  const plans=Array.isArray(data?.plans)?data.plans:[];
  comboSalePlans.set(form,plans);
  const picker=form.elements.saleTemplate;
  picker.innerHTML=opt('','Elegir combo guardado','')+plans.map(p=>opt(p.id,p.name+' · '+p.duration+' · '+comboBs(comboCents(p.finalPrice)),'')).join('');
  picker.disabled=!plans.length;
  form.querySelector('[data-action="combo-sale-template"]').disabled=!plans.length;
  status.textContent=plans.length?'Al elegir un combo se cargan su nombre, servicios e importe sugerido, no el cliente ni la fecha.':'No hay plantillas guardadas. Podés registrar el combo manualmente.';
 }catch{if($('#combo-form')===form)status.textContent='No pude cargar las plantillas. Podés registrar el combo manualmente.';}
}
function applyComboSaleTemplate(){
 const form=$('#combo-form');if(!form||isSeller())return;
 const plan=(comboSalePlans.get(form)||[]).find(p=>p.id===form.elements.saleTemplate.value);
 if(!plan||!Array.isArray(plan.items)||plan.items.length<2||plan.items.length>10)return;
 const shared=form.elements.historyMode.value==='history-total';
 form.elements.product.value=plan.name;
 const container=form.querySelector('#combo-items');container.innerHTML='';comboRowNumber=0;
 let incomplete=false;
 for(const item of plan.items){
  const providerId=activeProviders().some(p=>p.id===item.providerId)?item.providerId:'';
  const cost=comboCents(item.cost)>0?item.cost.replace(',','.'):'';
  if(!providerId||!cost)incomplete=true;
  addComboRow({name:item.name,serviceType:[item.accountType,item.duration||plan.duration].filter(Boolean).join(' · ').slice(0,100),
    providerId:shared?'':providerId,cost:shared?'':cost});
 }
 const bob=wallet(form.elements.destinationId.value)?.currency==='BOB';
 form.elements.received.value=bob?plan.finalPrice.replace(',','.'):'';
 form.dataset.templateAmount=bob?form.elements.received.value:'';
 form.dataset.templateLoaded='1';
 form.elements.templateReviewed.disabled=false;
 form.elements.templateReviewed.checked=false;
 const review=form.querySelector('[data-combo-template-review]');review.hidden=false;
 form.querySelector('[data-combo-template-status]').textContent=
   'Plantilla cargada; verificá los importes reales, el pago al proveedor y los vencimientos. No se registró nada.'+
   (shared?' El costo total y el proveedor de la compra conjunta se completan manualmente.':incomplete?' Hay costos o proveedores sin confirmar; completalos antes de guardar.':'')+
   (!bob?' El precio de la plantilla está en Bs; anota el cobro en la moneda elegida.':'');
}
function comboForm(draft=null){
 comboRowNumber=0;
 openModal('Registrar venta',`<form id="combo-form" class="form">
  ${select('historyMode','¿El cobro ya está incluido en tus saldos?',opt('current','No · cobrar y mover saldos ahora','current')+opt('history','Sí · venta anterior, costo por cuenta','current')+opt('history-total','Sí · venta anterior, costo total del combo (Bs)','current'))}
  ${field('saleDate','Fecha de la venta',today(),'date',true)}
  ${select('accountClient','Cliente guardado',opt('','Nuevo cliente','')+(state.clients||[]).map(c=>opt(c.id,c.name,'')).join(''))}
  ${field('clientName','Nombre del cliente','','text',true)}
  <div class="form">${select('country','País',[['591','Bolivia +591'],['51','Perú +51'],['54','Argentina +54'],['55','Brasil +55'],['56','Chile +56'],['57','Colombia +57'],['52','México +52'],['34','España +34'],['1','EE. UU. / Canadá +1'],['other','Otro / número completo']].map(([v,l])=>opt(v,l,'591')).join(''))}${field('phone','WhatsApp (opcional)','','tel')}</div>
  <div class="full">${button('save-client-only','Guardar cliente sin venta')}</div>
  ${registrationTypePicker('combo')}
  <fieldset class="panel form full"><legend>Usar combo guardado (opcional)</legend>
   ${select('saleTemplate','Combo guardado',opt('','Elegir combo guardado',''))}
   <div class="actions">${button('combo-sale-template','Cargar plantilla','','disabled')}</div>
   <p class="help full" role="status" data-combo-template-status>Cargando combos…</p>
   <label class="full" data-combo-template-review hidden><input type="checkbox" name="templateReviewed" required disabled> Revisé los datos, el costo y el total cobrado de esta venta.</label>
  </fieldset>
  ${field('product','Nombre del combo (ej.: Promo del 13/12)','','text',true)}
  ${select('destinationId','Dónde se recibió el cobro',walletOptions('',w=>['BOB','USDT'].includes(w.currency)&&w.id!=='loan-petty'&&!w.providerId))}
  ${amount('received','Total cobrado (en la moneda elegida)')}
  <fieldset class="panel form full" data-combo-shared-purchase hidden style="display:none"><legend>Compra ya pagada</legend>
   ${select('sharedProvider','Proveedor de todas las cuentas',opt('','Selecciona el proveedor','')+providerOptions(''))}
   <label>Costo total del combo (Bs)<input name="sharedTotal" type="number" min="0.01" step="0.01" required disabled></label>
   <p class="help full">El importe se registra una vez en la venta. Las fichas quedan sin costo individual y no se mueven saldos.</p>
  </fieldset>
  <p class="help full">El cliente, la fecha y el total se ingresan una vez. Si ya registraste la venta en Jacare, no vuelvas a ingresarla. Seleccioná perfiles comprados o indicá las cuentas y sus costos. Las fichas quedarán agrupadas en Cuentas; las credenciales se añaden de forma segura desde cada ficha.</p>
  <div id="combo-items" class="full"></div>
  <div class="actions full">${button('combo-add-item','＋ Agregar otra cuenta')}</div>
  ${submit('Registrar un solo cobro y guardar las cuentas')}
 </form>`);
 for(let i=0;i<3;i++)addComboRow();
 const form=$('#combo-form');restoreRegistrationDraft(form,draft);updateComboItems();form.elements.saleTemplate.disabled=true;void loadComboSaleTemplates(form);
}
function comboCommand(f,b){
 if(f.dataset.templateLoaded&&b.templateReviewed!=='on')throw Error('Revisa los datos y confirma los importes reales de la plantilla antes de guardar.');
 const ids=[...f.querySelectorAll('[data-combo-line]')].map(row=>row.dataset.comboLine);
 const links=new Set(),shared=b.historyMode==='history-total';
 const items=ids.map(k=>{
  const selected=b['slot_'+k],expiresAt=b['expiry_'+k]||'';
  if(shared)return {product:b['product_'+k],serviceType:b['type_'+k],expiresAt};
  if(selected){if(links.has(selected))throw Error('Elegí un perfil distinto en cada cuenta.');links.add(selected);const [inventoryId,slotNumber]=JSON.parse(selected);return {inventoryId,slotNumber,expiresAt};}
  const providerId=b['provider_'+k],alreadyPaid=b['alreadyPaid_'+k]!=='false',direct=b.historyMode!=='history'&&!alreadyPaid&&isDirectPayment(provider(providerId));
  return {product:b['product_'+k],providerId,serviceType:b['type_'+k],cost:b['cost_'+k],costCurrency:direct?'BOB':b['costCurrency_'+k],
    ...(direct?{directProviderPayment:true}:{}),alreadyPaid,expiresAt};
 });
 return {type:'sale',product:b.product,client:{name:b.clientName,phone:normalizePhone(f)},destinationId:b.destinationId,
  historical:b.historyMode!=='current',saleDate:b.saleDate,rate:state.settings.rate,received:b.received,fee:'0',items,
  ...(shared?{sharedPurchase:{providerId:b.sharedProvider,totalBOB:b.sharedTotal}}:{})};
}
function upcomingAccountRenewals(){
 const accounts=(state.accounts||[]).filter(a=>!a.personal&&!a.archived&&!a.cancelled&&a.renewability!=='no');
 const linked=new Set((state.accounts||[]).map(a=>a.saleId).filter(Boolean));
 const missing=(state.operations||[]).filter(o=>o.type==='sale'&&!o.renewalAccountId&&!isReversed(o.id)&&!linked.has(o.id)&&o.renewability!=='no');
 return [...accounts,...missing].filter(a=>a.expiresAt&&days(a.expiresAt)>=0&&days(a.expiresAt)<5)
   .sort((a,b)=>a.expiresAt.localeCompare(b.expiresAt));
}
function canRenewAccount(a){
 return !isSeller()&&a&&!a.personal&&!a.archived&&!a.cancelled&&!a.inventoryId&&(!a.ownerId||a.ownerId==='admin')&&a.expiresAt&&a.renewability!=='no';
}
function nextRenewalExpiry(a,previous){
 const start=new Date((previous?.renewalPrevious?.expiresAt&&previous.renewalPrevious.expiresAt>previous.saleDate?
   previous.renewalPrevious.expiresAt:a.purchasedAt)+'T12:00:00Z');
 const end=new Date(a.expiresAt+'T12:00:00Z');
 const base=new Date((a.expiresAt>today()?a.expiresAt:today())+'T12:00:00Z');
 const days=Math.round((end-start)/86400000);
 if(!Number.isFinite(days)||days<=0||days>3650)return '';
 const months=(end.getUTCFullYear()-start.getUTCFullYear())*12+end.getUTCMonth()-start.getUTCMonth();
 const addMonths=(d,m)=>{const x=new Date(d),day=x.getUTCDate();x.setUTCDate(1);x.setUTCMonth(x.getUTCMonth()+m);x.setUTCDate(Math.min(day,new Date(Date.UTC(x.getUTCFullYear(),x.getUTCMonth()+1,0)).getUTCDate()));return x;};
 const next=months>0&&addMonths(start,months).getTime()===end.getTime()?addMonths(base,months):new Date(base.getTime()+days*86400000);
 return next.toISOString().slice(0,10);
}
function renewalForm(id){
 const a=account(id);if(!canRenewAccount(a))return toast('Esta cuenta no se puede renovar desde este flujo.');
 const p=provider(a.providerId),w=providerCostWallet(p),block=salePaymentBlock(p,w);
 if(block)return openModal('Configurar renovación',`<p>${esc(block)}</p><p>Confirma el distribuidor en la ficha antes de registrar el cobro.</p><div class="actions">${button('account-edit','Editar ficha',id)}${button('close','Cerrar')}</div>`);
 const previous=state.operations.find(o=>o.id===(a.lastRenewalId||a.saleId)&&o.type==='sale'&&!isReversed(o.id));
 const single=previous&&!previous.comboItems&&Number(previous.quantity??1)===1;
 const previousCost=single?previous.cost:a.cost;
 const previousCurrency=single?previous.costCurrency:a.currency;
 const cost=previousCurrency===w.currency?previousCost??'':'';
 const destinations=activeWallets().filter(w=>!w.providerId&&w.id!=='loan-petty'&&['BOB','USDT'].includes(w.currency));
 const oldDestination=single?previous.entries?.find(e=>Number(e.delta)>0)?.walletId:undefined;
 const destination=destinations.find(w=>w.id===oldDestination)||destinations.find(w=>w.currency===(single?previous.receivedCurrency:'BOB'))||destinations[0];
 if(!destination)return toast('Configura una cuenta de cobro en Capital.');
 const price=single&&!previous.pricePending&&destination.currency===previous.receivedCurrency?previous.unitPrice??previous.received??'':'';
 openModal('Renovar cuenta existente',`<form id="renewal-form" data-id="${esc(id)}" data-expiry="${esc(a.expiresAt)}" data-last="${esc(a.lastRenewalId||'')}" data-updated="${esc(a.updatedAt||'')}" data-receive-currency="${esc(destination.currency)}" class="form">
 <div class="notice full"><b>${esc(a.product)} · ${esc(a.client.name)}</b><br>Vence actualmente: ${date(a.expiresAt)} · ${esc(p.name)}<br>Se conserva la misma ficha, correo, contraseña y perfil.</div>
 <p class="help full">Confirma el importe realmente pagado y cobrado. Los valores anteriores se rellenan cuando están disponibles y coinciden con la moneda.</p>
 <input type="hidden" name="costCurrency" value="${esc(w.currency)}">
 ${amount('cost','Costo de renovación ('+currency(w.currency)+')',cost)}
 <label>Salida de capital<input readonly value="${esc(w.name+' · '+money(w.balance)+' '+currency(w.currency))}"></label>
 ${select('destinationId','Dónde recibiste el pago',destinations.map(w=>opt(w.id,w.name+' · '+currency(w.currency),destination.id)).join(''))}
 ${amount('received','Precio cobrado (moneda de la billetera seleccionada)',price)}
 ${amount('rate','Tasa comercial Bs/USDT',state.settings.rate)}
 ${field('expiresAt','Nuevo vencimiento',nextRenewalExpiry(a,previous),'date',true)}
 <label class="full"><input type="checkbox" name="confirmRenewal" required> Confirmo que el proveedor renovó la cuenta, recibí el pago y estos importes aún no se registraron en Central.</label>
 <p class="help full">Se registrará el ingreso y el costo en Control financiero. No se creará otra ficha ni se comprará nada automáticamente.</p>
 ${submit('Registrar renovación')}</form>`);
}
function accountTable(rows){
 return `<div class="table-wrap"><table class="accounts-table"><thead><tr><th>Días</th><th>Producto / ${onPersonalAccounts()?'beneficiario':'cliente'}</th><th>Usuario</th><th>Contraseña</th><th>Compra / vencimiento</th><th>Costo de compra</th><th>Acciones</th></tr></thead><tbody>${comboAccountRows(rows).map(({a,group})=>`${group?`<tr class="combo-group"><td colspan="7"><b>Combo: ${esc(a.comboName)}</b><small>${esc(a.client?.name||'Sin cliente')} · ${date(a.purchasedAt)}</small></td></tr>`:''}<tr><td>${dayBadge(a)}</td><td class="wide"><b>${esc(a.product)}</b><small>${esc(a.client?.name||'Sin cliente')} · ${esc(a.code)}</small><small>${esc(a.accountType)}${a.historical?' · Histórica':''}${a.cancelled?' · Venta anulada':''} · ${esc(renewableLabel(a.renewability))}</small>${a.personal&&a.notes?'<small>'+esc(a.notes)+'</small>':''}${isSeller()?'':`<small>Proveedor: ${esc(accountProviderName(a)||'Sin registrar')}</small>`}</td><td class="wide">${esc(a.username||'Pendiente')}</td><td><div class="password-cell"><input id="secret-${esc(a.id)}" type="password" readonly autocomplete="off" aria-label="Contraseña de ${esc(a.product)}" placeholder="${a.hasPassword?'••••••••':'Sin guardar'}">${button('account-eye','👁',a.id,`aria-label="Mostrar contraseña" aria-pressed="false" ${!a.hasPassword||a.cancelled||a.archived?'disabled':''}`)}</div></td><td>${date(a.purchasedAt)}<small>${a.expiresAt?date(a.expiresAt):'Sin vencimiento'}</small></td><td>${a.comboCostBasis==='total_bob'?'<small>Incluido en el costo total del combo</small>':`${money(a.cost)} ${currency(a.currency)}${a.currency!=='BOB'?`<small>(${money(a.costBOB)} Bs)</small>`:''}`}</td><td><div class="actions">${!a.archived&&!a.cancelled?button('account-edit','Editar',a.id)+(canRenewAccount(a)?button('account-renew','Renovar',a.id,'class="primary"'):'')+button('account-whatsapp','WhatsApp ▾',a.id,'class="whatsapp-button"'):''}${isSeller()?'':button('account-archive',a.archived?'Restaurar':a.expiresAt&&days(a.expiresAt)<0?'Archivar vencida':'Archivar',a.id)}</div></td></tr>`).join('')}</tbody></table></div>`;
}
function accountsByClient(rows){
 const groups=new Map();
 const contacts=new Map((state.clients||[]).filter(c=>c.phone).map(c=>[c.phone,c]));
 for(const a of rows){
  const phone=a.client?.phone?.trim(),name=a.client?.name?.trim();
  // A name alone can belong to two people. A confirmed phone or a shared sale is safer.
  const key=phone?'phone:'+phone:name?'record:'+(a.saleId||a.id):'unassigned';
  if(!groups.has(key))groups.set(key,{name:contacts.get(phone)?.name||name||'Sin cliente asignado',rows:[]});
  groups.get(key).rows.push(a);
 }
 return [...groups].map(([key,g])=>{
  const token=accountSection+':'+key;
  const n=g.rows.length,expiry=accountExpirySummary(g.rows),combos=new Set(g.rows.filter(a=>a.comboItem&&a.saleId).map(a=>a.saleId)).size;
  return `<details class="account-group" data-account-group="${esc(token)}"${openAccountGroups.has(token)||accountSearch.trim()?' open':''}>
   <summary><span>${esc(g.name)}</span>${groupExpiryBadge(g.rows)}<small>${n} ${n===1?'cuenta':'cuentas'}${combos?' · '+combos+' '+(combos===1?'combo':'combos'):''} · ${esc(expiry)}</small></summary>
   ${accountTable(g.rows)}
  </details>`;
 }).join('');
}
function personalAccountsView(){
 const query=normalizeAccountSearch(accountSearch);
 const rows=(state.accounts||[]).filter(a=>a.personal===true&&visibleAccountByStatus(a)&&
   normalizeAccountSearch([a.product,a.username,a.client?.name,a.code,a.accountType,a.notes,accountProviderName(a)].join(' ')).includes(query))
   .sort((a,b)=>(a.expiresAt||'9999').localeCompare(b.expiresAt||'9999')||String(a.client?.name).localeCompare(String(b.client?.name)));
 return head('Mis cuentas','Servicios de uso personal y regalos. No son ventas ni inventario de Jacaré Store.',
   '<div class="actions">'+button('wa-connect',mobileEntry()?'WhatsApp del dispositivo':'Vincular mi WhatsApp')+button('personal-bulk','＋ Varias cuentas')+button('account-new','＋ Cuenta personal','','class="primary"')+'</div>')+
   accountViewScopes()+`<section class="panel account-groups"><h2>Uso personal · ${rows.length} ${rows.length===1?'cuenta':'cuentas'}</h2>
   <div class="filters"><label>Buscar cuenta o beneficiario<input id="account-search" value="${esc(accountSearch)}" placeholder="Producto, correo, perfil o persona"></label>
   <label>Mostrar<select id="account-filter">${accountFilterOptions()}</select></label></div>
   <p class="help">Costos informativos; guardar, editar o archivar no descuenta dinero ni registra ganancias. Solo administración.</p>
   ${rows.length?accountTable(rows):empty('No hay cuentas personales en esta vista.')}</section>`;
}
function personalBulkForm(){
 if(!onPersonalAccounts())return;
 openModal('Registrar varias cuentas personales',`<form id="personal-bulk-form" class="form">
  <p class="help full">Todas las fichas tendrán estos datos de compra. Pega de 1 a 50 filas sin encabezado, cada una con nombre, correo, contraseña y perfil separados por tabulaciones. No se guardará una fila si el lote contiene un duplicado activo.</p>
  ${field('product','Nombre del producto','','text',true)}${accountProviderFields({})}
  ${field('purchasedAt','Fecha de compra',today(),'date',true)}${field('expiresAt','Fecha de vencimiento','','date')}
  ${renewableField('yes')}${amount('cost','Costo de compra por cuenta','0',false)}
  ${select('currency','Moneda del costo',['BOB','USDT'].map(c=>opt(c,currency(c),'BOB')).join(''))}${amount('rate','Tasa de compra: Bs por USDT',state.settings.rate)}
  <label class="full">Nota común (opcional)<textarea name="notes" maxlength="1000"></textarea></label>
  <label class="full">Fichas (nombre, correo, contraseña, perfil)<textarea name="lines" required rows="8" autocomplete="off" spellcheck="false" placeholder="Nombre&#9;correo@example.test&#9;contraseña&#9;Perfil 1"></textarea></label>
  <p class="help full">WhatsApp y PIN podrán añadirse al editar cada ficha. Las claves se cifran al guardar; no se registrarán ventas ni movimientos de saldo.</p>
  ${submit('Guardar fichas personales')}</form>`);
}
function accountsView(){
 if(onPersonalAccounts())return personalAccountsView();
 if(onResellerAccounts())return resellerAccountsView();
 const sections=[['clients','Por cliente'],['offers','Ofertas y combos'],...(!isSeller()?[['inventory','Cuentas completas']]:[])];
 const showInventory=accountSection==='inventory'&&!isSeller();
 const showOffers=accountSection==='offers';
 const query=accountSearch.trim().toLowerCase();
 const rows=(state.accounts||[]).filter(a=>
   !a.personal&&(isSeller()||!a.ownerId||a.ownerId==='admin')&&
   (accountFilter==='archived'?a.archived:!a.archived)&&
   (!showOffers||(a.comboItem&&a.saleId))&&
   (`${a.product} ${a.username} ${a.client?.name} ${a.code} ${a.comboName||''} ${accountProviderName(a)}`).toLowerCase().includes(query)
 ).filter(a=>accountFilter==='soon'?!a.cancelled&&a.expiresAt&&days(a.expiresAt)>=0&&days(a.expiresAt)<5:accountFilter==='expired'?a.expiresAt&&days(a.expiresAt)<0:true)
 .sort((a,b)=>(a.expiresAt||'9999').localeCompare(b.expiresAt||'9999'));
 return head('Tus cuentas, siempre a mano.','Accesos, clientes y vencimientos. Editar una ficha no mueve dinero.',`<div class="actions">${button('wa-connect',mobileEntry()?'WhatsApp del dispositivo':'Vincular mi WhatsApp')}${button('account-import','Incorporar ventas anteriores')}${isSeller()?'':button('combo-new','＋ Registrar combo')}${button('account-new','＋ Cuenta','','class="primary"')}</div>`)
  +accountViewScopes()+`<div class="account-section-picker"><label>Sección<select id="account-section">${sections.map(([v,l])=>opt(v,l,accountSection)).join('')}</select></label></div>`
  +(showInventory?inventoryPanel():`<section class="panel account-groups"><h2>${showOffers?'Ofertas y combos por cliente':'Cuentas por cliente'}</h2><div class="filters"><label>Buscar cuenta o cliente<input id="account-search" value="${esc(accountSearch)}" placeholder="Producto, cliente, combo, proveedor o código"></label><label>Mostrar<select id="account-filter">${[['active','Todas sin archivar'],['soon','Vencen en menos de 5 días'],['expired','Vencidas'],['archived','Archivadas']].map(([v,l])=>opt(v,l,accountFilter)).join('')}</select></label></div>
  <p class="help">${showOffers?'Aquí aparecen los combos de ofertas ya registrados. Usa «Registrar combo» para anotar una venta con varios servicios.':'Despliega el nombre del cliente para ver sus fichas. Las ventas nuevas crean su ficha automáticamente.'}</p>
  ${rows.length?accountsByClient(rows):empty(showOffers?'No hay combos en esta vista.':'No hay cuentas en esta vista.')}</section>`);
}
function accountForm(id){
 const a=account(id)||{},client=a.client||{},personal=a.personal===true||(!a.id&&onPersonalAccounts());
 if(personal&&isSeller())return;
 openModal(a.id?(personal?'Editar cuenta personal':'Editar datos de cuenta'):(personal?'Añadir cuenta personal':'Añadir cuenta'),`<form id="account-form" data-id="${esc(a.id||'')}" data-personal="${personal}" class="form">${field('product','Nombre del producto',a.product||'','text',true)}${accountProviderFields(a)}${personal?'':select('accountClient','Cliente guardado',opt('','Escribir cliente','')+(state.clients||[]).map(c=>opt(c.id,c.name,'')).join(''))}${field('clientName',personal?'Nombre del beneficiario':'Nombre del cliente',client.name||'','text',personal)}${select('country','Código de país',[['591','Bolivia +591'],['51','Perú +51'],['54','Argentina +54'],['55','Brasil +55'],['56','Chile +56'],['57','Colombia +57'],['52','México +52'],['34','España +34'],['1','EE. UU. / Canadá +1'],['other','Otro (número con +)']].map(([v,l])=>opt(v,l,'591')).join(''))}${field('phone',personal?'WhatsApp del beneficiario (opcional)':'WhatsApp del cliente',client.phone||'','tel')}${field('username','Usuario / correo',a.username||'')}<label>Contraseña ${a.hasPassword?'(deja vacío para conservarla)':''}<input name="password" type="password" maxlength="500" autocomplete="new-password">${button('form-eye','👁 Mostrar','','data-field="password" aria-label="Mostrar contraseña escrita"')}</label>${field('accountType','Tipo / perfil asignado',a.accountType==='Por completar'?'':a.accountType||'','text',true)}<label>PIN ${a.hasPin?'(deja vacío para conservarlo)':'(si corresponde)'}<input name="pin" type="password" maxlength="40" autocomplete="new-password">${button('form-eye','👁 Mostrar','','data-field="pin" aria-label="Mostrar PIN escrito"')}</label>${a.hasPassword?'<label><input type="checkbox" name="clearPassword"> Eliminar contraseña guardada</label>':''}${a.hasPin?'<label><input type="checkbox" name="clearPin"> Eliminar PIN guardado</label>':''}${field('purchasedAt','Fecha de compra',a.purchasedAt||today(),'date',true)}${field('expiresAt','Fecha de vencimiento',a.expiresAt||'','date')}${renewableField(a.renewability)}${a.comboCostBasis==='total_bob'?'<p class="help full">Costo incluido en el total del combo; no hay importe asignado a esta cuenta.</p>':amount('cost','Costo de compra',a.cost||'0',false)+select('currency','Moneda del costo',['USDT','BOB',...(a.currency==='CREDIT'?['CREDIT']:[]),...(a.currency==='PEN'?['PEN']:[])].map(c=>opt(c,currency(c),a.currency||(personal?'BOB':'USDT'))).join(''))+amount('rate','Tasa de compra: Bs por USDT',a.rate||state.settings.rate)}${personal?`<label class="full">Nota (uso personal, regalo…)<textarea name="notes" maxlength="1000">${esc(a.notes||'')}</textarea></label>`:''}<p class="help full">${personal?'Cuenta personal: el costo es informativo y esta ficha no registra ventas ni descuenta saldo.':a.saleId?'Vinculada a la venta '+esc(a.code)+'. Cambiar esta ficha no modifica los importes de la venta.':'Esta ficha es un registro operativo. Para cobrar y descontar saldos usa Registrar venta.'} Las credenciales se guardan cifradas y no se incluyen en consultas a Gemini.</p>${submit('Guardar cuenta')}</form>`);
}
async function revealAccount(id){
 const el=document.getElementById('secret-'+id),b=document.querySelector('[data-action="account-eye"][data-id="'+id+'"]');if(!el)return;
 if(eyes.has(id)){clearTimeout(eyes.get(id));eyes.delete(id);el.value='';el.type='password';b.textContent='👁';b.setAttribute('aria-label','Mostrar contraseña');b.setAttribute('aria-pressed','false');return;}
 const secret=await api('accounts/secret',{id});
 if(!document.contains(el)||document.hidden||el.closest('details:not([open])'))return;
 el.type='text';el.value=secret.password;b.textContent='Ocultar';b.setAttribute('aria-label','Ocultar contraseña');b.setAttribute('aria-pressed','true');
 eyes.set(id,setTimeout(()=>{if(eyes.has(id)){eyes.delete(id);el.value='';el.type='password';b.textContent='👁';b.setAttribute('aria-label','Mostrar contraseña');b.setAttribute('aria-pressed','false');}},30000));
}
function whatsappMenu(id){
 const a=account(id);if(!a)return;
 if(!/^\+[1-9]\d{6,14}$/.test(a.client?.phone||'')){
  openModal('WhatsApp · '+(a.client?.name||'Cliente'),`<p>Falta el WhatsApp del destinatario con código de país. Añádelo en la ficha para preparar los mensajes.</p><div class="actions">${button('account-edit','Añadir o corregir WhatsApp',id,'class="primary"')}${button('close','Cerrar')}</div>`);
  return;
 }
 openModal('WhatsApp · '+(a.client?.name||'Cliente'),`<p>${esc(a.product)} · ${esc(a.client?.phone||'Falta el teléfono del cliente')}</p><div class="message-menu">${button('wa-template','🔑 Entrega de datos y reglas',id,'data-kind="delivery"')}${button('wa-template','📋 Reglas de uso',id,'data-kind="rules"')}${button('wa-template','📅 Recordatorio de vencimiento',id,'data-kind="expiry"')}</div><p class="help gap">Revisa el mensaje antes de abrir WhatsApp. Se utilizará la sesión de WhatsApp que tengas abierta en este dispositivo. Tú pulsas Enviar.</p>`);
}
let messageEpoch=0;
async function prepareAccountMessage(id,kind){
 const a=account(id);if(!a)return;
 if(!a.client?.phone)throw Error('Edita la cuenta y añade el WhatsApp del cliente.');
 if(kind==='delivery'){
  const epoch=++messageEpoch,secret=await api('accounts/secret',{id});if(epoch!==messageEpoch||!modal.open)return;
  if(!a.username||!secret.password)throw Error('Edita la cuenta y completa su usuario y contraseña antes de entregarla.');
  openModal('Entrega · confirmar PIN',`<form id="delivery-pin-form" data-id="${esc(id)}" class="form"><p class="help full">Destino: ${esc(a.client.name)} · ${esc(a.client.phone)}<br>${esc(a.product)}</p><label>PIN del perfil<input name="pin" type="password" maxlength="40" autocomplete="off" value="${esc(secret.pin)}"></label><label><input name="noPin" type="checkbox"> Esta cuenta no utiliza PIN</label><p class="help full">Si falta el PIN, escríbelo o marca No aplica. El PIN introducido aquí se usará solo en este mensaje; para conservarlo edita la cuenta.</p>${submit('Preparar mensaje')}</form>`);
 }else messagePreview(a,accountMessage(kind,a));
}
function messagePreview(a,message){
 openModal('Revisar mensaje · '+(a.client.name||'Cliente'),`<form id="account-message-form" data-id="${esc(a.id)}" class="form"><p class="full"><b>Para ${esc(a.client.name||'Cliente')}</b> · ${esc(a.client.phone)}</p><label class="full">Mensaje editable<textarea name="message" class="message-preview" maxlength="6000" required>${esc(message)}</textarea></label>${mobileEntry()?'<input type="hidden" name="whatsappTarget" value="auto"><p class="help full">Se abrirá el chat en el WhatsApp del teléfono (WhatsApp o Business, según tu Android).</p>':select('whatsappTarget','Abrir en',opt('auto','WhatsApp del dispositivo','auto')+opt('web','WhatsApp Web','auto'))}<p class="help full">Abrir el chat no envía el mensaje. Comprueba el destinatario y pulsa Enviar en WhatsApp.</p><p class="error full" role="alert"></p><div class="actions full"><button class="primary">Abrir chat con este mensaje</button>${button('close','Cancelar')}</div></form>`);
}
function connectWhatsapp(){
 if(mobileEntry()){
  openModal('WhatsApp del dispositivo',`<p>No necesitas vincular un QR en Central móvil. Inicia sesión en WhatsApp o WhatsApp Business en este teléfono.</p><ol><li>En Cuentas, abre la ficha del destinatario y verifica su número con código de país.</li><li>Pulsa WhatsApp y elige Entrega, Reglas o Recordatorio de vencimiento.</li><li>Revisa el texto y abre el chat. Si Android te pregunta qué aplicación usar, elige WhatsApp Business o WhatsApp.</li><li>Confirma el envío en WhatsApp.</li></ol><p class="help">Central prepara el mensaje, no lo envía por sí solo ni solicita acceso a tus contactos.</p><div class="actions">${button('close','Entendido','','class="primary"')}</div>`);
  return;
 }
 openModal('Vincular tu WhatsApp',`<p>Abre WhatsApp Web y vincula tu número allí. Jacare utilizará esa sesión al abrir los chats preparados.</p><ol><li>Abre WhatsApp Web con el botón de abajo.</li><li>En tu teléfono: WhatsApp → Dispositivos vinculados → Vincular un dispositivo.</li><li>Escanea el QR que muestra WhatsApp Web.</li><li>Vuelve a Cuentas y elige un mensaje desde WhatsApp ▾.</li></ol><p><a class="link-button" href="https://web.whatsapp.com/" target="_blank" rel="noopener noreferrer">Abrir WhatsApp Web para vincular</a></p><p class="help">La vinculación ocurre en WhatsApp, no dentro de Jacare. No se guarda tu QR ni se comprueba tu estado de conexión desde esta página. En el celular puedes abrir directamente tu aplicación de WhatsApp.</p>`);
}
modal.addEventListener('close',()=>{messageEpoch++;clearResellerSecret();sellerFormClients=[];$('#modal-body').replaceChildren();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){hideAccountSecrets();clearResellerSecret();const preview=$('#account-message-form');if(preview)modal.close();for(const el of document.querySelectorAll('#account-form input[type="text"][name="password"],#account-form input[type="text"][name="pin"]'))el.type='password';}});

setInterval(()=>{if(state&&page==='accounts'&&!document.hidden&&!modal.open)render();},60000);

// Plan financiero acumulado. No se reinicia al seleccionar otro mes en Resumen.
const budgetRollover=[
  {id:'salary',title:'Sueldo previsto',action:'Registrar retiro'},
  {id:'expansion',title:'Reinversión del negocio',action:'Registrar gasto'},
  {id:'guarantees',title:'Garantías previstas',action:'Registrar gasto'},
  {id:'marketing',title:'Marketing previsto',action:'Registrar gasto'},
  {id:'recovery',title:'Recuperación del préstamo',action:null},
];
const visibleBudget=()=>budgetRollover.filter(b=>b.id!=='recovery'||financeBudget?.recoveryPolicy||summary?.finance?.recoveryPolicy);
let financeBudget=null,financeBudgetBusy=false,financeBudgetError='',financeBudgetEpoch=0;
const openBudgetHistory=new Set();
const resetFinanceBudget=()=>{financeBudget=null;financeBudgetBusy=false;financeBudgetError='';financeBudgetEpoch++;};
function financeBudgetPanel(){
  return '<section class="panel"><h2>Presupuesto disponible por rubro</h2>'+ (summary?.finance?.recoveryPolicy?'<p class="help">Desde la activación: sueldo 20%, recuperación 20%, reinversión 30%, garantías 20%, marketing 10%. El sueldo acumulado anterior se conserva. La reserva no es una amortización ni dinero adicional.</p>':button('recovery-activate','Activar recuperación del préstamo (20%)'))+'<p class="help">Cada rubro muestra lo asignado menos lo gastado. El plan es acumulado y no es dinero en Capital. Los gastos ya incluidos en Capital y las notas antiguas reducen el plan sin descontar otra cuenta. Registrar gastos no cambia los cobros de las ventas.</p><p id="finance-budget-status" class="help" role="status"></p><div id="finance-budget-content"></div></section>';
}
function budgetCents(value){
 const m=/^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value??''));
 if(!m)return null;
 const fraction=(m[3]||'').padEnd(3,'0');
 return (m[1]?-1n:1n)*(BigInt(m[2])*100n+BigInt(fraction.slice(0,2))+(fraction[2]>='5'?1n:0n));
}
function budgetTotal(plan=financeBudget?.budget){
 const cents=visibleBudget().map(({id})=>budgetCents(plan?.[id]?.availableBs));
 return cents.some(n=>n===null)?null:cents.reduce((acc,n)=>acc+n,0n);
}
const budgetMoney=value=>value==null?'—':money(value)+' Bs';
function budgetHeadline(){
 const total=budgetTotal();
 return `<section class="card gap" aria-label="Disponible del plan acumulado">
   <div class="card-label">Disponible del plan</div><div class="value${total!==null&&total<0n?' negative':''}" data-budget-total>${total===null?'—':budgetMoney(Number(total)/100)}</div>
   <small>${total===null?'Pendiente de consultar.':'Saldo de los rubros. Incluye costos estimados; no es el saldo del banco.'}</small>
   <small>No es el saldo de tus billeteras ni el sueldo que podés retirar.</small></section>`;
}
function budgetSigned(value){
 const n=Number(value)||0;
 return (n<0?'−':n>0?'+':'')+money(Math.abs(n))+' Bs';
}
function budgetHistoryTable(b,records){
 const expenses=records.filter(row=>row.category===b.id);
 const positive=financeBudget?.history||[];
 const entries=[...positive.map(row=>({...row,change:row.contributions[b.id]})),...expenses.map(row=>({...row,kind:'expense',change:row.countsTowardBudget===false?0:-row.amountBs}))]
  .sort((a,c)=>(c.date||'').localeCompare(a.date||''));
 return (financeBudget?.history?'':'<p class="help">Cargando movimientos…</p>')+(entries.length?`<div class="table-wrap"><table>
   <thead><tr><th>Fecha</th><th>Venta o gasto</th><th>Movimiento del rubro</th></tr></thead><tbody>${entries.map(row=>{
    const name=row.kind==='expense'?esc(row.purpose):esc(row.product)+(row.variant?' · '+esc(row.variant):'');
    const extras=row.kind==='sale'?`<small>${row.source==='reseller'?'Venta de revendedor · ':''}Venta ${money(row.grossBs)} Bs · Costo ${money(row.costBs)} Bs${row.estimated?' (estimado)':''} · Ganancia ${budgetSigned(row.profitBs)}</small>`:
      row.kind==='expense'?`<small>${row.source==='linked'?esc(row.walletName)+' · '+esc(String(Number(row.walletAmount)))+' '+currency(row.walletCurrency):row.source==='cash'?'Retiro desde billetera':row.source==='included'?'Gasto ya pagado · no descontó saldo'+(row.paymentSource?' · '+esc(row.paymentSource):''):'Nota histórica · no descontó saldo'}${row.reversed?' · Anulado':row.countsTowardBudget===false?' · Período anterior':''}</small>`:'';
    return `<tr><td>${row.date?date(row.date):'—'}</td><td>${name}${extras}</td><td class="${row.change<0?'negative':''}">${row.kind==='expense'&&row.countsTowardBudget===false?`— <small>${money(row.amountBs)} Bs registrados</small>`:budgetSigned(row.change)}</td></tr>`;
   }).join('')}</tbody></table></div>`:financeBudget?.history?empty('Todavía no hay movimientos en este rubro.'):'');
}
function budgetResellerReferences(){
 const open=openBudgetHistory.has('resellers'),rows=financeBudget?.resellerReferences;
 return `<div class="gap">${button('budget-history',open?'Ocultar ventas de revendedores':'Ver ventas de revendedores','resellers',`id="budget-history-button-resellers" aria-expanded="${open}" aria-controls="budget-history-resellers"`)}
   <section id="budget-history-resellers" class="gap"${open?'':' hidden'}>
     ${open?`<h3>Ventas de revendedores · solo referencia</h3>
       <p class="help">No cambian el presupuesto, el sueldo confirmado ni Capital por sí solas. Usa Contabilizar en Jacaré solo si el cobro ya ingresó. Una venta vinculada no se suma de nuevo.</p>
       ${rows?.length?`<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Servicio / revendedor</th><th>Precio de Central</th><th>Costo de Central</th><th>Margen de Central</th><th>Revisión</th></tr></thead><tbody>${rows.map(r=>
         `<tr><td>${r.date?date(r.date):'—'}</td><td>${esc(r.product)}${r.variant?' · '+esc(r.variant):''}<small>${esc(r.reseller)}</small></td>
          <td>${r.grossBs==null?'Pendiente':money(r.grossBs)+' Bs'}</td><td>${r.costBs==null?'Pendiente':money(r.costBs)+' Bs'}</td>
          <td>${r.marginBs==null?'Pendiente':budgetSigned(r.marginBs)}</td><td>${r.id?button('reseller-reconcile','Contabilizar en Jacaré',r.id):'—'}</td></tr>`).join('')}</tbody></table></div>`:
         rows?empty('No hay ventas de revendedores registradas.'):'<p class="help">Consultando ventas de revendedores…</p>'}` : ''}
   </section></div>`;
}
function budgetCards({actions=false}={}){
  const plan=financeBudget?.budget||{};
  return `<div class="stats">${visibleBudget().map(b=>{
    const info=plan[b.id],open=openBudgetHistory.has(b.id);
    return `<article class="card"><div class="card-label">${b.title}</div>
      <div class="value ${Number(info?.availableBs)<0?'negative':''}" data-budget-available="${b.id}">${budgetMoney(info?.availableBs)}</div>
      ${actions?`<div class="actions gap">${b.action?button('budget-new',b.action,b.id):''}
        ${button('budget-history',open?'Ocultar historial':'Ver historial',b.id,`id="budget-history-button-${b.id}" aria-expanded="${open}" aria-controls="budget-history-${b.id}"`)}</div>`:''}</article>`;
  }).join('')}</div>`;
}
function renderFinanceBudget(){
  if(isSeller()||!summary?.finance)return;
  const preview=$('#overview-finance-budget');
  if(preview)preview.innerHTML=budgetHeadline()+budgetCards();
  const content=$('#finance-budget-content'),status=$('#finance-budget-status');if(!content||!status)return;
  status.textContent=financeBudgetError||(financeBudgetBusy?'Cargando los movimientos…':'');
  const records=financeBudget?.withdrawals||[];
  content.innerHTML=`${budgetHeadline()}${budgetCards({actions:true})}
    ${financeBudget?.salaryCashAvailableBs==null?'':`<p class="help">Referencia prudente de sueldo confirmado: ${budgetMoney(financeBudget.salaryCashAvailableBs)}. No impide registrar gastos ya realizados ni se suma al plan.</p>`}
    ${visibleBudget().map(b=>`<section id="budget-history-${b.id}" class="gap"${openBudgetHistory.has(b.id)?'':' hidden'}><h3>${b.title}: historial</h3>
      <p class="help">Cada fila muestra lo que sumó o restó a este rubro. Los costos estimados pueden cambiar.</p>
      ${openBudgetHistory.has(b.id)?budgetHistoryTable(b,records):''}</section>`).join('')}
    ${budgetResellerReferences()}`;
}
async function loadFinanceBudget(){
  if(!state||isSeller()||!['overview','finance'].includes(page)||financeBudgetBusy)return;
  const epoch=++financeBudgetEpoch;financeBudgetBusy=true;financeBudgetError='';renderFinanceBudget();
  const history=page==='finance'&&[...openBudgetHistory].some(id=>id!=='resellers'),resellers=page==='finance'&&openBudgetHistory.has('resellers');
  const query=[history?'history=1':'',resellers?'resellers=1':''].filter(Boolean).join('&');
  try{const data=await api('finance-budget'+(query?'?'+query:''));if(epoch===financeBudgetEpoch)financeBudget=data;}
  catch(err){if(epoch===financeBudgetEpoch)financeBudgetError=err.message;}
  finally{if(epoch===financeBudgetEpoch){financeBudgetBusy=false;renderFinanceBudget();if(page==='finance'&&!financeBudgetError&&((!history&&[...openBudgetHistory].some(x=>x!=='resellers')&&!financeBudget?.history)||(!resellers&&openBudgetHistory.has('resellers')&&!financeBudget?.resellerReferences)))loadFinanceBudget();}}
}
const eligibleBudgetWallet=w=>!!w&&!w.archived&&!w.providerId&&w.id!=='loan-petty'&&['BOB','USDT'].includes(w.currency);
function budgetPreview(f){
  const included=f.querySelector('[name=budgetMode]')?.value==='already_paid',walletSelect=f.querySelector('[name=budgetWallet]');
  const w=included?null:wallet(walletSelect?.value),isUSDT=w?.currency==='USDT',ref=f.querySelector('[name=amountBs]');
  const amount=f.querySelector('[name=walletAmount]'),box=f.querySelector('[data-budget-preview]');
  if(walletSelect){walletSelect.disabled=included;walletSelect.required=!included;walletSelect.parentElement.hidden=included;}
  for(const k of ['paymentSource','includedConfirmed']){
    const control=f.querySelector('[name='+k+']');
    if(control){control.disabled=!included;control.required=included&&k==='includedConfirmed';control.parentElement.hidden=!included;}
  }
  if(amount){amount.disabled=!isUSDT;amount.required=isUSDT;amount.parentElement.hidden=!isUSDT;}
  if(included)box.textContent='Solo se resta del presupuesto del rubro. No se descuenta Banca Móvil, Binance ni el distribuidor.';
  else if(isUSDT){const a=Number(amount.value),r=Number(ref.value.trim().replace(',','.'));box.textContent=a>0&&r>0?'Salida: '+String(a)+' USDT de '+w.name+' · '+money(r)+' Bs al presupuesto · '+(r/a).toLocaleString('es-BO',{maximumFractionDigits:6})+' Bs/USDT.':'Ingresa los USDT que salieron y su equivalente en bolivianos.';}
  else if(w)box.textContent='El importe en Bs se descuenta de '+w.name+' y del rubro.';
  else box.textContent='Selecciona de qué cuenta salió el dinero. No se guardará sin una cuenta de salida.';
  const planned=budgetCents(financeBudget?.budget?.[f.dataset.category]?.availableBs),expense=budgetCents(String(ref.value??'').trim().replace(',','.'));
  if((included||w)&&planned!==null&&expense!==null&&expense>0n){
    const after=planned-expense;
    box.textContent+=' Presupuesto después del gasto: '+budgetMoney(Number(after)/100)+'.'+(after<0n?' El rubro quedaría en negativo.':'');
  }
}
function budgetForm(category){
  if(isSeller())return;
  const b=budgetRollover.find(x=>x.id===category&&x.action);if(!b)return;
  const walletSelector=`<label>Cuenta de salida<select name="budgetWallet" required>
    <option value="" selected disabled>Selecciona la cuenta</option>${walletOptions('',eligibleBudgetWallet)}
    </select></label>`+amount('walletAmount','USDT que salieron','',false);
  openModal(b.action+' · '+b.title,`<form id="finance-budget-form" class="form" data-id="${crypto.randomUUID()}" data-category="${esc(b.id)}">
    ${select('budgetMode','Cómo registrar el gasto',opt('wallet','Descontar también de una billetera','wallet')+opt('already_paid','Gasto ya pagado / incluido en saldo','wallet'))}
    ${walletSelector}
    ${field('paymentSource','Origen del pago (informativo, opcional)')}
    <label class="full" hidden><input type="checkbox" name="includedConfirmed"> Confirmo que el pago ya salió del saldo actual y aún no está registrado en este rubro. No descontar otra vez de Capital.</label>
    ${resellerAmount('amountBs','Importe / equivalente en bolivianos',true)}
    ${field('date','Fecha',today(),'date',true)}
    <label class="full">Motivo<textarea name="purpose" maxlength="200" required></textarea></label>
    <p class="help full" data-budget-preview aria-live="polite"></p>
    <p class="help full">${b.id==='salary'?'Si el pago aún no figura en Capital, descuenta una sola vez de la billetera y del presupuesto de sueldo, aunque el sueldo confirmado sea menor. Si ya conciliaste el saldo, elige Gasto ya pagado. No repitas un gasto ya anotado.':'Usa una cuenta de salida solo si el pago todavía no está anotado en Capital; si ya conciliaste el saldo elige Gasto ya pagado. Si el dinero pasó a un saldo de distribuidor para usarlo después, registra una recarga en Capital, no un gasto.'}</p>
    ${submit('Guardar movimiento')}</form>`);
  budgetPreview($('#finance-budget-form'));
}

function finance(){
 if(isSeller())return sellerFinanceView();
 const f=summary.finance,loans=state.loans||[];
 const amountRow=(title,value,note='')=>'<div class="row"><span>'+title+(note?'<small>'+note+'</small>':'')+'</span><b>'+money(value)+' Bs</b></div>';
 const startButton=f.baselineDate?'':button('start-finance-baseline','Iniciar control financiero desde hoy','','class="primary"');
 const startNote=f.baselineDate?'<div class="notice">Control financiero iniciado el '+date(f.baselineDate)+'. Los saldos y deudas de ese momento son tu punto de partida; solo las ventas posteriores generan un nuevo reparto.</div>':'<div class="notice warning">El control financiero aún suma ventas anteriores y no sabe cuánto capital te queda disponible de ellas. Inícialo desde hoy para tomar tus saldos actuales como capital inicial y empezar el reparto de cero.</div>';
 const reversedSales=new Set(state.operations.filter(o=>o.type==='reversal'&&o.originalType==='sale').map(o=>o.reverses));
 const saleRows=state.operations.filter(o=>o.type==='sale'&&!o.pricePending&&!reversedSales.has(o.id)&&(!f.baselineDate||Date.parse(o.date)>Date.parse(f.baselineDate))).sort((a,b)=>a.date.localeCompare(b.date));
 const saleGross=o=>o.incomeBOB??(Number(o.costBOB||0)+Number(o.profitBOB||0));
 const incomeAudit='<details class="panel gap"><summary>Ver de dónde salen los '+money(f.incomeBOB)+' Bs · '+f.totalSales+' ventas</summary><p class="help">'+(f.baselineDate?'Solo se muestran movimientos de ventas posteriores al punto de inicio.':'Las ventas anteriores ya están reflejadas en tus saldos actuales. Se muestran aquí para el historial y el control financiero, pero no representan nuevos cobros en el banco.')+'</p><div class="row"><span>Ventas anteriores · sin movimiento de saldo ('+f.historicalSales+')</span><b>'+money(f.historicalIncomeBOB)+' Bs</b></div><div class="row"><span>Ventas nuevas · movieron saldos ('+(f.totalSales-f.historicalSales)+')</span><b>'+money(f.currentIncomeBOB)+' Bs</b></div><div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Origen</th><th>Producto</th><th>Cliente</th><th>Cobro</th></tr></thead><tbody>'+saleRows.map(o=>'<tr><td>'+date(o.date)+'</td><td>'+(o.historical?'Anterior · sin mover saldos':'Nueva · movimiento registrado')+'</td><td>'+esc(o.product||'Servicio')+'</td><td>'+esc(o.client?.name||'Sin cliente')+'</td><td>'+money(saleGross(o))+' Bs</td></tr>').join('')+'</tbody></table></div></details>';
 return head('Control financiero',f.baselineDate?'Control desde '+date(f.baselineDate)+'. Las ventas anteriores forman parte del capital inicial.':'Todas las ventas registradas, incluidas las antiguas. Inicia el control financiero desde tus saldos actuales.',button('loan_receive','＋ Registrar préstamo')+startButton)+startNote+
 '<div class="notice">El costo registrado protege la reposición de esa venta; el precio futuro puede cambiar. Los porcentajes no mueven dinero. No sumes estas reservas al capital de tus billeteras.</div>'+
 financeBudgetPanel()+
 '<details class="panel"><summary>Ver cobros y costo de lo vendido</summary>'+
 amountRow('Cobros',f.incomeBOB,f.totalSales+' ventas registradas; no es el saldo del banco')+
 amountRow('Costo de lo vendido',f.costBOB,'Costo registrado, ajustado al liquidar préstamos')+
 '</details>'+incomeAudit+
 '<section class="panel"><h2>Capital prestado</h2><p class="help">Debes devolver la moneda original. Registrar un préstamo no es ingreso por venta; devolver el principal no es un gasto operativo. Los préstamos no incluyen intereses.</p><div class="table-wrap"><table><thead><tr><th>Prestamista</th><th>Principal</th><th>Usado en ventas</th><th>Pendiente</th><th></th></tr></thead><tbody>'+loans.map(l=>'<tr><td>'+esc(l.lender)+'<small>'+date(l.date)+'</small></td><td>'+money(l.principal)+' '+currency(l.currency)+'</td><td>'+money(l.used)+' '+currency(l.currency)+'</td><td>'+money(l.outstanding)+' '+currency(l.currency)+'</td><td>'+(Number(l.outstanding)>0?button('loan_repay','Registrar devolución',l.id):'<span class="pill">Liquidado</span>')+'</td></tr>').join('')+'</tbody></table></div>'+(loans.length?'':empty('Todavía no hay préstamos registrados.'))+'</section>';
}
function financeForm(type,id=''){
 if(type==='salary'){
  openModal('Registrar retiro personal','<form id="finance-form" class="form" data-type="salary">'+select('walletId','Banco BOB',walletOptions('bank',w=>!w.providerId&&w.currency==='BOB'))+amount('amount','Importe retirado en Bs')+field('note','Motivo','Sueldo personal','text',true)+'<p class="help full">Reserva disponible: '+money(summary.finance.salaryAvailableBOB)+' Bs. Este registro descuenta el saldo del banco.</p>'+submit('Registrar retiro')+'</form>');return;
 }
 const loans=(state.loans||[]).filter(l=>Number(l.outstanding)>0&&(type!=='loan_draw'||l.pool));
 if(type!=='loan_receive'&&!loans.length)return toast(type==='loan_draw'?'Registra primero un préstamo en caja chica.':'No tienes préstamos pendientes.');
 let content='';
 if(type==='loan_receive')content=field('lender','Quién te prestó','','text',true)+select('receiptMode','Cómo registrar el dinero',opt('pool','Dinero nuevo → Caja chica de préstamo (USDT)','pool')+opt('existing','Ya está en mi saldo actual → registrar solo deuda','pool'))+select('walletId','Si ya estaba incluido: cuenta actual',walletOptions('binance',w=>!w.providerId&&w.id!=='loan-petty'&&w.currency==='USDT'))+amount('amount','Préstamo recibido en USDT')+textfield('note','Notas')+'<p class="notice full">Caja chica guarda el dinero recibido. Después usa Prestar capital para pasar solo lo que necesites a Binance. Si ya registraste ese dinero en tus saldos, elige la segunda opción.</p>';
 else content=select('loanId','Préstamo',loans.map(l=>opt(l.id,l.lender+' · debes '+money(l.outstanding)+' '+currency(l.currency),id||loans[0].id)).join(''))+(type==='loan_draw'?'':select('returnTo','Qué devolución realizaste',opt('lender','Al prestamista → reducir deuda','lender')+opt('pool','A caja chica → reponer para volver a utilizar','lender')))+select('walletId',type==='loan_draw'?'A qué cuenta pasaste los USDT':'Desde dónde pagaste',walletOptions(type==='loan_draw'?'binance':'bank',w=>!w.providerId&&['BOB','USDT'].includes(w.currency)&&!(type==='loan_draw'&&(w.id==='loan-petty'||w.currency!=='USDT'))))+amount('amount',type==='loan_draw'?'USDT que tomaste de caja chica':'Principal devuelto (moneda del préstamo)')+(type==='loan_draw'?'':amount('repaymentBOB','Bs pagados / costo BOB de los USDT devueltos')+'<label class="full" id="repayment-accounted"><input name="alreadyIncluded" type="checkbox"> Ya desconté este pago al ajustar mis saldos: registrar solo la devolución de deuda.</label>')+amount('valuationRate','Tasa de este movimiento (Bs por USDT)',binanceQuote?.rate||state.settings.rate,false)+'<p class="help full" id="loan-rate-help">Si mueves USDT, esta tasa es una referencia editable; no mueve bolivianos. Si repones desde banco, la tasa se calcula con los Bs realmente pagados.</p>'+'<div class="notice full" id="loan-help"></div>';
 openModal(type==='loan_receive'?'Cargar préstamo':type==='loan_draw'?'Prestar capital desde caja chica':'Devolver capital','<form id="finance-form" class="form" data-type="'+type+'">'+content+submit('Guardar movimiento')+'</form>');loanFormPreview();
}
function loanFormPreview(){const f=$('#finance-form');if(!f||f.dataset.type==='salary')return;
 if(f.dataset.type==='loan_receive'){f.elements.walletId.disabled=f.elements.receiptMode.value==='pool';return;}
 const l=(state.loans||[]).find(l=>l.id===f.elements.loanId.value);if(!l)return;
 const poolAmount=l.pool?Math.max(0,Number(l.principal)-Number(l.drawn)+Number(l.refilled)-Number(l.poolReturned)):0,inUse=l.pool?Math.max(0,Number(l.drawn)-Number(l.refilled)-Number(l.paidOutside)):0;
 if(f.dataset.type==='loan_draw'){f.elements.valuationRate.required=true;$('#loan-help').textContent='Disponibles de este préstamo en caja chica: '+money(poolAmount)+' USDT. Se resta de caja chica y se suma a Binance; la deuda no aumenta por esta transferencia.';return;}
 const toPool=f.elements.returnTo.value==='pool';
 for(const o of f.elements.walletId.options){const w=wallet(o.value);o.disabled=(w?.id==='loan-petty'&&(!l.pool||toPool))||(l.currency==='BOB'&&w?.currency!=='BOB');}
 if(f.elements.walletId.selectedOptions?.[0]?.disabled)f.elements.walletId.value='bank';
 const w=wallet(f.elements.walletId.value);
 f.elements.valuationRate.disabled=!(l.pool&&f.elements.returnTo.value==='pool'&&w?.currency==='USDT');f.elements.valuationRate.required=!f.elements.valuationRate.disabled;
 f.elements.valuationRate.closest('label').hidden=f.elements.returnTo.value!=='pool';
 f.elements.returnTo.querySelector('[value="pool"]').disabled=!l.pool;if(!l.pool&&toPool)f.elements.returnTo.value='lender';
 f.elements.repaymentBOB.disabled=l.currency==='BOB'||(l.pool&&w?.currency==='USDT');f.elements.repaymentBOB.required=!f.elements.repaymentBOB.disabled;
 $('#repayment-accounted').hidden=!!l.pool;f.elements.alreadyIncluded.disabled=!!l.pool;if(l.pool)f.elements.alreadyIncluded.checked=false;
 $('#loan-help').textContent=l.pool?'En caja chica: '+money(poolAmount)+' USDT. En el negocio pendiente de reponer/devolver: '+money(inUse)+' USDT. '+(f.elements.returnTo.value==='pool'?'Reponer la caja mantiene la deuda con el prestamista. ':'Devolver al prestamista reduce la deuda. ')+(w?.currency==='BOB'?'Se descontarán los Bs que indiques y se registrarán los USDT devueltos en el mismo movimiento.':'Se descontarán USDT de la cuenta elegida.'):(w?.currency==='BOB'?'Devolución desde banco: se descuentan los Bs indicados y disminuye la deuda en USDT. No necesitas registrar otra transferencia.':'Se descuenta el principal de la billetera elegida. Si antes compraste USDT, registra esa conversión en Capital.')+' Si este préstamo ya fue devuelto y registrado, no vuelvas a introducirlo.';
}
function capitalLoans(){
 const rows=state.loans||[],q=binanceQuote,rate=Number(q?.rate||0),petty=wallet('loan-petty');
 const bob=(n,c)=>c==='BOB'?money(n)+' Bs':rate?money(n*rate)+' Bs':'Sin referencia Binance';
 return '<section class="panel gap"><div class="panel-top"><h2>Caja chica de préstamo</h2>'+button('loan_receive','＋ Cargar préstamo')+'</div><div class="row"><span>Saldo disponible en caja chica</span><b>'+money(petty?.balance||0)+' USDT<small>≈ '+bob(Number(petty?.balance||0),'USDT')+'</small></b></div><div class="actions">'+button('loan_draw','Prestar capital')+button('loan_refill','Reponer caja chica')+button('loan_repay','Devolver al prestamista')+button('binance-refresh','Actualizar referencia Bs')+'</div><p class="help">El dinero pasa de caja chica a Binance con Prestar capital. Devolver capital permite reponer la caja o pagar al prestamista desde Binance o Banca Móvil. Referencia Binance: '+(rate?money(rate)+' Bs/USDT':'pendiente')+(q?.stale?' · dato desactualizado':'')+'.</p>'+rows.map(l=>{
 const available=l.pool?Math.max(0,Number(l.principal)-Number(l.drawn)+Number(l.refilled)-Number(l.poolReturned)):0,pending=l.pool?Math.max(0,Number(l.drawn)-Number(l.refilled)-Number(l.paidOutside)):Math.max(0,Number(l.used)-Number(l.repaidUsed||0));
 const moves=state.operations.filter(o=>o.loanId===l.id).sort((a,b)=>b.date.localeCompare(a.date));
 return '<details><summary>'+esc(l.lender)+(l.pool?' · Fondo original '+money(l.principal)+' USDT · disponible '+money(available)+' USDT · por reponer '+money(pending)+' USDT':'')+' · debes '+money(l.outstanding)+' '+currency(l.currency)+' · ≈ '+bob(Number(l.outstanding),l.currency)+'</summary><div class="row"><span>Préstamo recibido</span><b>'+money(l.principal)+' '+currency(l.currency)+'</b></div><div class="row"><span>Devuelto al prestamista</span><b>'+money(Number(l.principal)-Number(l.outstanding))+' '+currency(l.currency)+'</b></div>'+(l.pool?'<div class="row"><span>Disponible de este préstamo en caja chica</span><b>'+money(available)+' USDT</b></div><div class="row"><span>Tomado por el negocio, pendiente de reponer o devolver</span><b>'+money(pending)+' USDT<small>≈ '+bob(pending,'USDT')+'</small></b></div>':'<p class="help">Préstamo anterior registrado directamente en una billetera. Puedes devolverlo desde banco o Binance sin cargarlo otra vez.</p>')+'<div class="actions">'+(Number(l.outstanding)>0?(l.pool?button('loan_draw','Prestar capital',l.id)+button('loan_refill','Reponer caja chica',l.id):'')+button('loan_repay','Devolver capital',l.id):'<span class="pill">Liquidado</span>')+'</div><h3 class="gap">Movimientos</h3>'+moves.map(o=>'<div class="row"><span>'+date(o.date)+' · '+esc(({loan_receive:'Préstamo recibido',loan_draw:'Salida hacia el negocio',loan_refill:'Reposición a caja chica',loan_repay:'Pago al prestamista',sale:'Venta',reversal:'Anulación'})[o.type]||o.type)+'<small>'+esc(o.note||o.product||'')+'</small></span><b>'+money(o.type==='sale'?o.cost:o.amount||0)+' '+currency(l.currency)+(o.valuationRate?'<small>'+money(o.valuationBOB)+' Bs · tasa '+money(o.valuationRate)+' Bs/USDT · '+(o.valuationSource==='actual_bob'?'pago real':'valoración de referencia')+'</small>':'')+(o.sourceAmount?'<small>Salida: '+money(o.sourceAmount)+' '+currency(o.sourceCurrency)+'</small>':'')+'</b></div>').join('')+'<p class="help">Detalle visible de las últimas 1000 operaciones; el respaldo conserva todos los movimientos.</p></details>';
 }).join('')+'</section>';
}
function financialSummary(){
 const f=summary.finance;
 return '<section class="panel gap"><div class="panel-top"><h2>Control financiero · todas tus ventas</h2>'+button('nav','Ver detalle','finance')+
  '</div><div id="overview-finance-budget">'+budgetHeadline()+budgetCards()+'</div><p class="help">'+f.totalSales+' ventas '+(f.baselineDate?'desde el inicio del control financiero':'acumuladas; incluye ventas anteriores')+
  '. El presupuesto no cambia al seleccionar el mes en Resumen.</p><div class="row"><span>Cobros</span><b>'+money(f.incomeBOB)+' Bs</b></div><div class="row"><span>Costo de lo vendido</span><b>'+money(f.costBOB)+' Bs</b></div><div class="row"><span>Costo de perfiles aún sin vender</span><b>'+money(f.inventoryBOB)+' Bs</b></div><div class="row"><span>Referencia prudente de sueldo confirmado</span><b>'+money(f.salaryAvailableBOB)+' Bs</b></div></section>';
}
