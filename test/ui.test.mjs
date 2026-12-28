import {comboCents,comboTotals} from '../public/combo-plan.js';
import {accountMessage,whatsappLink} from '../public/account-messages.js';
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
import {parseHTML} from 'linkedom';import {MemoryStore} from '../src/store.mjs';import {report} from '../src/analytics.mjs';
test('DOM simulado: cinco vistas, catálogo, formularios, login y escape de datos',async()=>{
  const {window,document}=parseHTML(fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8'));
  const store=new MemoryStore(),state=await store.read(),r=report(state,[]);
  // Completa el comportamiento de select nativo que no implementa LinkeDOM.
  Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return [...this.options].find(o=>o.hasAttribute('selected'))?.value??this.options[0]?.value??'';},set(v){for(const o of this.options){if(o.value===String(v))o.setAttribute('selected','');else o.removeAttribute('selected');}}});
  const dialog=document.querySelector('#modal');dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
  // LinkeDOM no implementa HTMLFormControlsCollection. El navegador sí.
  Object.defineProperty(window.HTMLElement.prototype,'elements',{get(){if(this.tagName!=='FORM')return undefined;return new Proxy({}, {get:(_,key)=>this.querySelector(`[name="${String(key)}"]`)});},configurable:true});
  const context=vm.createContext({document,window,accountMessage,whatsappLink,comboCents,comboTotals,console,Intl,Date,URL,AbortSignal,crypto:globalThis.crypto,FormData:globalThis.FormData,setTimeout,clearTimeout,setInterval:()=>0,sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},fetch:async url=>({ok:true,json:async()=>url.includes('/report')?r:state}),confirm:()=>false});
  vm.runInContext(fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/gm,'')+';globalThis.ready=reload();',context);
  await context.ready;
  for(const p of ['overview','sales','accounts','capital','finance','providers','users','settings']){
    vm.runInContext(`page='${p}';render();`,context);assert.equal(document.querySelectorAll('nav button').length,11);assert.ok(document.querySelector('h1'));
    if(p==='providers')assert.equal(document.querySelectorAll('tbody tr').length,177);
  }
  vm.runInContext(`financeBudget={budget:{salary:{availableBs:143.93}},salaryCashAvailableBs:0,withdrawals:[]};budgetForm('salary');`,context);
  const salaryForm=document.querySelector('#finance-budget-form');
  salaryForm.elements.budgetWallet.value='bank';salaryForm.elements.amountBs.value='14';
  vm.runInContext("budgetPreview(document.querySelector('#finance-budget-form'));",context);
  assert.match(salaryForm.textContent,/aunque el sueldo confirmado sea menor/);
  assert.match(salaryForm.querySelector('[data-budget-preview]').textContent,/129[,.]93/);
  dialog.close();
  vm.runInContext(`
    priceReview={nextReviewAt:'2026-12-14T22:11:00.000Z',latest:'2026-12-14T21:11:00.000Z',dispatchEnabled:false,providers:[
      {id:'demo',name:'Proveedor uno',status:'recent',rows:[{product:'<img src=x>',variant:'Plan',source:'API',price:'2.20',currency:'USDT',stock:0,availability:'out_of_stock',fresh:true,checkedAt:'2026-12-14T21:11:00Z',description:'<b>Condiciones</b>'}]},
      {id:'pending',name:'Proveedor dos',status:'no_source',rows:[]}
    ]};page='prices';render();syncReviewClock(Date.parse('2026-12-14T21:26:00Z'));renderPriceRows(Date.parse('2026-12-14T21:26:00Z'));
  `,context);
  assert.equal(document.querySelector('#catalog-countdown').textContent,'45:00');
  assert.match(document.querySelector('#catalog-actions').textContent,/Actualizar ahora en GitHub/);
  assert.match(document.querySelector('#catalog-results').textContent,/Agotado · 0 uds/);
  assert.equal(document.querySelector('#catalog-results img'),null);
  assert.ok(document.querySelector('#catalog-results details p').textContent.includes('<b>Condiciones</b>'));
  vm.runInContext(`priceProvider='pending';renderPriceRows();`,context);
  assert.match(document.querySelector('#catalog-results').textContent,/Sin fuente automática confirmada/);
  vm.runInContext(`priceProvider='';priceReview.dispatchEnabled=true;render();`,context);
  assert.ok(document.querySelector('[data-action="catalog-run"]'));
  vm.runInContext(`
    const originalOffers=state.offers;
    state.offers=[
      {...originalOffers[0],id:'group-test-a',product:'Netflix',variant:'Perfil',providerId:state.providers[0].id,links:{effectiveUrl:'https://t.me/DemoCanal/725',sourceUrl:'https://t.me/DemoCanal/725',telegram:{kind:'post',url:'https://t.me/DemoCanal/725'}}},
      {...originalOffers[0],id:'group-test-b',product:'NETFLIX ',variant:'Cuenta completa',providerId:state.providers[1].id},
      {...originalOffers[0],id:'group-test-c',product:'Otro servicio',variant:'Perfil',providerId:state.providers[0].id}
    ];
    page='providers';search='netflix';render();
  `,context);
  const groups=document.querySelectorAll('.offer-groups details');
  assert.equal(groups.length,1);
  assert.equal(groups[0].hasAttribute('open'),false);
  assert.match(groups[0].querySelector('summary').textContent,/Netflix.*2 proveedores · 2 opciones/);
  assert.equal(groups[0].querySelectorAll('tbody tr').length,2);
  assert.match(groups[0].textContent,/Perfil.*Cuenta completa|Cuenta completa.*Perfil/);
  assert.match(groups[0].textContent,/Sincronización API:/);
  const post=groups[0].querySelector('a[href="https://t.me/DemoCanal/725"]');
  assert.match(post.textContent,/Abrir publicación en Telegram/);
  assert.equal(post.getAttribute('rel'),'noopener noreferrer');
  groups[0].setAttribute('open','');
  groups[0].dispatchEvent(new window.Event('toggle',{bubbles:true}));
  vm.runInContext(`render();`,context);
  assert.equal(document.querySelector('.offer-groups details').hasAttribute('open'),true);
  vm.runInContext(`providerFilter=state.providers[1].id;render();`,context);
  assert.match(document.querySelector('.offer-groups summary').textContent,/1 proveedor · 1 opción/);
  vm.runInContext(`state.offers=originalOffers;openOfferGroups.clear();search='';providerFilter='';render();`,context);
  vm.runInContext(`Object.assign(state.providers[0],{apiConnection:{id:'api-1',kind:'generic',name:'API de prueba',status:'connected',checkedAt:'2026-12-05T00:00:00Z',lastSyncedAt:'2026-12-05T00:00:00Z',productCount:18}}); page='providers'; render();`,context);
  assert.match(document.querySelector('.provider-card').textContent,/Conexión con API establecida/);
  assert.match(document.querySelector('.provider-card').textContent,/18 productos detectados/);
  vm.runInContext(`connectionModal(state.providers[0].id);`,context);
  assert.ok(document.querySelector('#modal [data-action="sync-provider-api"]'));
  vm.runInContext(`
    const recentApiDate=new Date().toISOString();
    state.providers[0].apiConnection.scheduler={status:'success',lastSyncedAt:recentApiDate,productCount:3};
    state.providers[0].scan={source:'api',checkedAt:recentApiDate,candidates:[
      {product:'Plan agotado',price:'50000',currency:'VND',stock:'0'},
      {product:'Plan con stock',price:'2.20',currency:'USDT',stock:'3'},
      {product:'<img src=x onerror=alert(1)>',price:'',stock:''}
    ]};
    connectionModal(state.providers[0].id);
  `,context);
  const apiRows=document.querySelectorAll('.api-observations tbody tr');
  assert.equal(apiRows.length,3);
  assert.match(apiRows[0].textContent,/50000 VND.*Agotado · 0 uds\./s);
  assert.match(apiRows[1].textContent,/2\.20 USDT.*3 uds\./s);
  assert.match(apiRows[2].textContent,/Sin confirmar/);
  assert.equal(document.querySelector('.api-observations img'),null);
  vm.runInContext(`state.providers[0].apiConnection.scheduler.status='network';connectionModal(state.providers[0].id);`,context);
  assert.match(document.querySelector('.api-observations').textContent,/no confirma disponibilidad actual/);
  vm.runInContext(`delete state.providers[0].apiConnection.scheduler;delete state.providers[0].scan;`,context);

  vm.runInContext(`state.providers[0].apiConnection.status='error';state.providers[0].apiConnection.lastError='authentication';render();`,context);
  assert.match(document.querySelector('.provider-card').textContent,/Pendiente/);
  assert.match(document.querySelector('.provider-card').textContent,/18 productos detectados/);
  const errorCard=document.querySelector('.provider-card');
  assert.match(errorCard.querySelector('.provider-info p').textContent,/Revisá la clave API/);
  assert.ok(errorCard.querySelector('.provider-info summary').getAttribute('aria-label'));
  vm.runInContext(`
    modal.close();delete state.providers[0].apiConnection;
    state.providers[0].browserCatalog={status:'partial',checkedAt:new Date().toISOString(),rows:[{stale:false}]};
    providerConnectionFilter='bot';render();
  `,context);
  assert.equal(document.querySelectorAll('.provider-card').length,1);
  assert.match(document.querySelector('.provider-state--bot').textContent,/Revisión automatizada con bot/);
  assert.match(document.querySelector('.provider-info p').textContent,/parte del catálogo/);
  vm.runInContext(`
    state.providers[0].browserCatalog.checkedAt=new Date(Date.now()-3*3600000).toISOString();
    providerConnectionFilter='pending';render();
  `,context);
  assert.equal(document.querySelector('.provider-state--bot'),null);
  assert.match(document.querySelector('.provider-card .provider-info p').textContent,/no registró una lectura reciente/);
  vm.runInContext(`
    state.providers[0].browserCatalog.status='needs_access';render();
  `,context);
  assert.match(document.querySelector('.provider-card .provider-info p').textContent,/Falta acceso/);
  vm.runInContext(`delete state.providers[0].browserCatalog;providerConnectionFilter='';`,context);

  // Bandeja de importación: se ve para la madre (con el texto escapado) y nunca para un vendedor.
  vm.runInContext(`state.inbox=[{id:'i1',receivedAt:new Date().toISOString(),source:'telegram',title:'<img src=x onerror=alert(1)>',text:'<b>Netflix</b> 35',status:'nuevo',candidates:[]}];state.integrations={telegramBot:true,extension:false};page='providers';render();`,context);
  assert.ok(document.querySelector('[data-action="inbox-extract"]'));assert.ok(document.querySelector('[data-action="import-open"]'));assert.equal(document.querySelector('main img'),null);
  vm.runInContext(`importForm();`,context);assert.ok(document.querySelector('#import-form textarea'));vm.runInContext(`modal.close();page='settings';render();`,context);assert.ok(document.querySelector('[data-action="tg-setup"]'));
  // Vendedor: menú reducido, sin acciones de capital ni de anulación, y resumen propio.
  vm.runInContext(`state.me={id:'u1',name:'Ana',role:'seller'};summary={seller:true,mine:{sales:2,incomeUSDT:'10.000000',costUSDT:'7.000000',profitUSDT:'3.000000',profitBOB:'39.000000',lastSaleAt:null}};page='overview';render();`,context);
  assert.equal(document.querySelectorAll('nav button').length,6);assert.ok(!document.querySelector('nav').textContent.includes('Usuarios'));assert.ok(!document.querySelector('nav').textContent.includes('Capital'));
  assert.ok(document.querySelector('main').textContent.includes('Tus ventas'));assert.equal(document.querySelector('#ai-toggle').hidden,true);
  assert.deepEqual([...document.querySelectorAll('nav button')].map(n=>n.textContent),['Mi resumen','Mis ventas','Mis cuentas','Control financiero','Portal de servicios','Mis solicitudes de soporte']);
  assert.match(document.querySelector('.brand').textContent,/JACARE «Ana»/);
  vm.runInContext(`portalData={updatedAt:new Date().toISOString(),rows:[
    {product:'Netflix Perfil',type:'Perfil',price:null,status:'available',quantity:2},
    {product:'Disney <img src=x>',type:'Cuenta completa',price:null,status:'unknown',quantity:null}
  ]};page='portal';render();`,context);
  assert.deepEqual([...document.querySelectorAll('#portal-results th')].map(n=>n.textContent),['Producto','Precio','Stock']);
  assert.equal(document.querySelector('#portal-results img'),null);
  assert.match(document.querySelector('#portal-results').textContent,/Disponible · 2 uds/);
  assert.match(document.querySelector('#portal-results').textContent,/Por definir/);
  assert.ok(document.querySelector('[data-action="portal-refresh"]'));
  const previewBuy=document.querySelector('[data-action="portal-buy-preview"]');
  assert.ok(previewBuy);
  previewBuy.dispatchEvent(new window.Event('click',{bubbles:true}));
  assert.match(document.querySelector('#modal').textContent,/Compra de prueba/);
  assert.match(document.querySelector('#modal').textContent,/no cobra y no mueve saldo/);
  assert.equal(document.querySelector('#modal form'),null);
  vm.runInContext('modal.close()',context);

  const portalSearch=document.querySelector('#portal-query');
  portalSearch.value='disney';portalSearch.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(document.querySelectorAll('#portal-results tbody tr').length,1);
  assert.match(document.querySelector('#portal-results').textContent,/Disney/);
  const portalTypeSelect=document.querySelector('#portal-type');
  portalTypeSelect.value='Perfil';portalTypeSelect.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.match(document.querySelector('#portal-results').textContent,/No hay servicios/);
  vm.runInContext(`page='sales';render();`,context);assert.equal(document.querySelector('[data-action="inventory-new"]'),null);assert.equal(document.querySelector('[data-action="reverse"]'),null);assert.equal(document.querySelector('#sale-user'),null);
  vm.runInContext(`delete state.me;summary=${JSON.stringify(r)};page='overview';render();`,context);
  for(const call of ['saleForm()','moneyForm("transfer")','moneyForm("deposit")','financeForm("loan_receive")','financeForm("salary")','providerForm("tecno")','offerForm("seed-0")']){vm.runInContext(call,context);assert.equal(dialog.open,true);assert.ok(document.querySelector('#modal form'));assert.ok(document.querySelector('#modal button.primary'));}
  for(const call of ['balanceForm("bank")','clientForm()','clientsModal()','reviewProvider("tecno")']){vm.runInContext(call,context);assert.equal(dialog.open,true);}
  assert.equal(document.querySelector('#provider-frame').getAttribute('src'),'https://streamingtecno.com/');
  assert.equal(document.querySelector('#review-product-form [name="url"]').value,'https://streamingtecno.com/');
  assert.equal(document.querySelectorAll('#review-product-form [name="variant"] option').length,4);
  assert.throws(()=>vm.runInContext('reviewProvider("tecno", "javascript:alert(1)")',context),/HTTPS/);
  vm.runInContext('saleForm()',context);assert.ok(document.querySelector('[data-action="save-client-only"]'));
  state.wallets[0].name='<img src=x onerror=alert(1)>';
  vm.runInContext('page="capital";render();',context);assert.equal(document.querySelectorAll('main img').length,0);assert.ok(document.querySelector('.brand .central-mark img[src="/jacare-central.svg"]'));assert.ok(document.querySelector('main').textContent.includes('<img src=x'));
  vm.runInContext('reviewProvider("gudfy")',context);assert.ok(document.querySelector('#gudfy-catalog'));assert.equal(document.querySelector('#provider-frame'),null);
  vm.runInContext("saleForm();document.querySelector('#sale-form').elements.historyMode.value='history';salePreview()",context);
  assert.equal(document.querySelector('#sale-form [name="received"]').required,false);
  assert.equal(document.querySelector('#sale-form [name="destinationId"]').disabled,true);
  assert.match(document.querySelector('#sale-preview').textContent,/completar el precio después/);
  vm.runInContext("document.querySelector('#sale-form').elements.historyMode.value='new';salePreview()",context);
  assert.equal(document.querySelector('#sale-form [name="received"]').required,true);
  vm.runInContext('saleForm()',context);assert.equal(document.querySelector('#sale-form [name="fee"]'),null);assert.ok(document.querySelector('#sale-form [name="historyMode"]'));
  // Reproducción del caso de móvil: costo 35 Bs, cobro 45 Bs, tasa 13.
  vm.runInContext(`
    state.providers.push({id:'currency-test-unconfigured',name:'Sin configurar',paymentMode:'sin_configurar',walletId:''},
      {id:'currency-test-bob',name:'Prepago Bs',paymentMode:'prepago',walletId:'currency-test-bob-wallet'},
      {id:'currency-test-usdt',name:'Prepago USDT',paymentMode:'prepago',walletId:'currency-test-usdt-wallet'});
    state.wallets.push({id:'currency-test-bob-wallet',name:'Prepago Bs',currency:'BOB',balance:'100',providerId:'currency-test-bob'},
      {id:'currency-test-usdt-wallet',name:'Prepago USDT',currency:'USDT',balance:'100',providerId:'currency-test-usdt'});
    saleForm()
  `,context);
  const currencyForm=document.querySelector('#sale-form');
  const preview=()=>document.querySelector('#sale-preview').textContent;
  const setSaleProvider=(id)=>{currencyForm.elements.providerId.value=id;vm.runInContext('saleProviderChanged()',context);
    currencyForm.elements.cost.value='35';currencyForm.elements.received.value='45';currencyForm.elements.rate.value='13';
    currencyForm.elements.destinationId.value='bank';vm.runInContext('salePreview()',context);};
  setSaleProvider('currency-test-unconfigured');
  assert.match(preview(),/Configura la regla de pago/);
  assert.doesNotMatch(preview(),/455|410|ganancia/);
  assert.equal(currencyForm.querySelector('button.primary').disabled,true);
  assert.equal(currencyForm.elements.costCurrency.value,'');
  setSaleProvider('currency-test-bob');
  assert.equal(currencyForm.elements.costCurrency.value,'BOB');
  assert.equal(currencyForm.querySelector('button.primary').disabled,false);
  assert.match(preview(),/45,00 Bs − 35,00 Bs = 10,00 Bs de ganancia/);
  setSaleProvider('currency-test-usdt');
  assert.equal(currencyForm.elements.costCurrency.value,'USDT');
  assert.match(preview(),/455,00 Bs = -410,00 Bs/);
  vm.runInContext(`
    state.providers.push({id:'currency-test-cygnus',name:'Cygnus Streaming',paymentMode:'prepago',walletId:'currency-test-pen-wallet',chargePolicy:{key:'cygnus-stream',mode:'prepaid',currency:'PEN'}});
    state.wallets.push({id:'currency-test-pen-wallet',name:'Cygnus Streaming',currency:'PEN',balance:'34.000000',basisUSDT:'10.000000',providerId:'currency-test-cygnus'});
    saleProviderChanged()
  `,context);
  // Reopen the form so that options include Cygnus.
  vm.runInContext('saleForm()',context);
  const penForm=document.querySelector('#sale-form');
  penForm.elements.providerId.value='currency-test-cygnus';
  vm.runInContext('saleProviderChanged()',context);
  penForm.elements.cost.value='16';penForm.elements.received.value='80';penForm.elements.rate.value='13';penForm.elements.destinationId.value='bank';
  vm.runInContext('salePreview()',context);
  assert.equal(penForm.elements.costCurrency.value,'PEN');
  assert.match(preview(),/80,00 Bs − 61,18 Bs = 18,82 Bs/);
  assert.match(vm.runInContext("rechargeOverview('provider_recharge','USDT','PEN',10,34)",context),/3,40 soles por USDT/);
  assert.equal(vm.runInContext("canRechargeWallet(wallet('currency-test-pen-wallet'))",context),true);
  // Reopen original fixture and continue its historical-sale checks.
  vm.runInContext('saleForm()',context);
  const restoredCurrencyForm=document.querySelector('#sale-form');
  restoredCurrencyForm.elements.providerId.value='currency-test-unconfigured';vm.runInContext('saleProviderChanged()',context);
  restoredCurrencyForm.elements.cost.value='35';restoredCurrencyForm.elements.received.value='45';restoredCurrencyForm.elements.rate.value='13';restoredCurrencyForm.elements.destinationId.value='bank';
  restoredCurrencyForm.elements.historyMode.value='history';vm.runInContext('salePreview()',context);
  restoredCurrencyForm.elements.costCurrency.value='BOB';vm.runInContext('salePreview()',context);
  assert.equal(restoredCurrencyForm.elements.costCurrency.disabled,false);
  assert.equal(restoredCurrencyForm.querySelector('button.primary').disabled,false);
  assert.match(preview(),/45,00 Bs − 35,00 Bs = 10,00 Bs de ganancia/);
  assert.match(preview(),/Saldos actuales intactos/);
  vm.runInContext(`state.providers=state.providers.filter(p=>!p.id.startsWith('currency-test-'));state.wallets=state.wallets.filter(w=>!w.id.startsWith('currency-test-'));modal.close();`,context);
  // Un único punto de registro; cambiar modalidad conserva cliente, cobro y fecha.
  vm.runInContext("page='sales';render();saleForm()",context);
  assert.equal(document.querySelector('main [data-action="restore-providers"]'),null);
  assert.equal(document.querySelector('main [data-action="inventory-new"]'),null);
  let reg=document.querySelector('#sale-form');
  assert.deepEqual([...reg.elements.registrationKind.options].map(o=>o.value),['product','combo','complete']);
  assert.deepEqual([...reg.elements.serviceType.options].map(o=>o.value),['Individual','Perfil','Cuenta completa']);
  reg.elements.product.value='HBO Max';
  reg.elements.cost.value='35';
  reg.elements.received.value='45';
  reg.elements.serviceType.value='Cuenta completa';
  reg.elements.serviceType.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(document.querySelector('#sale-form'),reg);
  assert.equal(reg.elements.saleKind.value,'standalone');
  assert.equal(reg.elements.serviceType.value,'Cuenta completa');
  assert.equal(reg.elements.product.value,'HBO Max');
  assert.equal(reg.elements.cost.value,'35');
  assert.equal(reg.elements.received.value,'45');

  for(const [name,value] of Object.entries({historyMode:'history',saleDate:'2026-12-18',clientName:'Cliente prueba',country:'51',phone:'999000111',destinationId:'bank',received:'90'}))reg.elements[name].value=value;
  reg.elements.registrationKind.value='combo';
  reg.elements.registrationKind.dispatchEvent(new window.Event('change',{bubbles:true}));
  reg=document.querySelector('#combo-form');assert.ok(reg);
  assert.equal(document.querySelector('#sale-form'),null);
  assert.equal(reg.elements.historyMode.value,'history');
  assert.equal(reg.elements.saleDate.value,'2026-12-18');
  assert.equal(reg.elements.clientName.value,'Cliente prueba');
  assert.equal(reg.elements.country.value,'51');
  assert.equal(reg.elements.phone.value,'999000111');
  assert.equal(reg.elements.received.value,'90');
  const plan={id:'fixture-sale-plan',name:'Combo de prueba',duration:'30 dias',finalPrice:'85.00',items:[{name:'Cuenta Uno',accountType:'Perfil',duration:'30 dias',providerId:state.providers[0].id,cost:'20.00'},{name:'Cuenta Dos',accountType:'Cuenta completa',duration:'30 dias',providerId:state.providers[1].id,cost:'30.00'}]};
  context.fixtureSalePlan=plan;
  vm.runInContext(`const fixtureCombo=$('#combo-form'); comboSalePlans.set(fixtureCombo,[globalThis.fixtureSalePlan]); fixtureCombo.elements.saleTemplate.innerHTML=opt('','Elegir','')+opt(globalThis.fixtureSalePlan.id,globalThis.fixtureSalePlan.name,''); fixtureCombo.elements.saleTemplate.value=globalThis.fixtureSalePlan.id; fixtureCombo.elements.saleTemplate.disabled=false;`,context);
  reg.elements.saleTemplate.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(reg.elements.product.value,'Combo de prueba');
  assert.equal(reg.elements.received.value,'85.00');
  assert.equal(reg.elements.clientName.value,'Cliente prueba');
  assert.equal(reg.elements.saleDate.value,'2026-12-18');
  assert.equal(reg.querySelectorAll('[data-combo-line]').length,2);
  assert.equal(reg.elements.templateReviewed.checked,false);
  assert.equal(reg.elements.templateReviewed.hasAttribute('required'),true);
  assert.throws(()=>vm.runInContext("comboCommand($('#combo-form'),{})",context),/confirma los importes/);
  reg.elements.registrationKind.value='complete';
  reg.elements.registrationKind.dispatchEvent(new window.Event('change',{bubbles:true}));
  reg=document.querySelector('#sale-form');assert.ok(reg);
  assert.equal(reg.elements.registrationKind.value,'complete');
  assert.equal(reg.elements.serviceType.value,'Cuenta completa');
  assert.equal(reg.elements.saleKind.value,'standalone');
  assert.equal(reg.querySelector('#sale-inventory').hidden,true);
  assert.equal(reg.elements.clientName.value,'Cliente prueba');
  assert.equal(reg.elements.received.value,'85.00');
  reg.elements.registrationKind.value='product';
  reg.elements.registrationKind.dispatchEvent(new window.Event('change',{bubbles:true}));
  reg=document.querySelector('#sale-form');assert.equal(reg.elements.registrationKind.value,'product');
  assert.equal(reg.elements.serviceType.value,'Individual');
  assert.equal(reg.elements.clientName.value,'Cliente prueba');
  vm.runInContext('page="providers";render()',context);
  assert.ok(document.querySelector('main [data-action="restore-providers"]'));

  vm.runInContext('page="finance";render();',context);assert.ok(document.querySelector('main').textContent.includes('Capital prestado'));assert.ok(document.querySelector('[data-action="loan_receive"]'));
  vm.runInContext('saleForm()',context);assert.ok(document.querySelector('[name="costEvidence"]'));assert.ok(document.querySelector('[name="costBOB"]'));assert.ok(document.querySelector('[name="quantity"]'));assert.ok(document.querySelector('[name="paymentAt"]'));
  vm.runInContext('page="overview";render();',context);assert.ok(document.querySelector('main').textContent.includes('Capital total en BOB'));
  state.accounts=[{id:'fixture',code:'P-TEST',product:'Netflix',username:'test@example.test',client:{name:'Karla',phone:'+59170000000'},purchasedAt:'2026-10-01',expiresAt:'2026-11-01',cost:'1',currency:'USDT',costBOB:'13',rate:'13',accountType:'Perfil 5',hasPassword:true}];
  vm.runInContext('page="accounts";render();',context);assert.equal(document.querySelector('#secret-fixture').type,'password');assert.equal(document.querySelector('#secret-fixture').value,'');assert.ok(document.querySelector('.days-square'));assert.ok(document.querySelector('[data-action="account-whatsapp"]'));
  const accountGroup=document.querySelector('.account-group');
  assert.equal(accountGroup.hasAttribute('open'),false);
  accountGroup.setAttribute('open','');
  accountGroup.dispatchEvent(new window.Event('toggle',{bubbles:true}));
  vm.runInContext('render()',context);
  assert.equal(document.querySelector('.account-group').hasAttribute('open'),true);
  vm.runInContext(`
    const baseAccount=state.accounts[0];
    state.accounts.push(
      {...baseAccount,id:'prime',product:'Prime Video',accountType:'Perfil · 1 mes',saleId:'sale-test',comboItem:2,comboName:'Combo Cine en Casa'},
      {...baseAccount,id:'disney',product:'Disney+',saleId:'sale-test',comboItem:1,comboName:'Combo Cine en Casa'},
      {...baseAccount,id:'capcut',product:'CapCut Pro',accountType:'1 mes',client:{name:'Karla',phone:'+59175550100'}}
    );
    render();
  `,context);
  assert.equal(document.querySelectorAll('.account-group').length,2); // homonyms, different phones
  assert.match(document.querySelector('.account-group summary').textContent,/Karla.*3 cuentas · 1 combo/s);
  vm.runInContext(`accountSection='offers';render();`,context);
  assert.equal(document.querySelectorAll('.account-group').length,1);
  assert.match(document.querySelector('.combo-group').textContent,/Combo Cine en Casa/);
  assert.equal(document.querySelector('#secret-fixture'),null);
  assert.equal(document.querySelector('#secret-capcut'),null);
  assert.ok(document.querySelector('#secret-prime'));
  vm.runInContext(`accountSection='clients';accountSearch='capcut';render();`,context);
  assert.equal(document.querySelectorAll('.account-group[open]').length,1);
  assert.match(document.querySelector('.account-group').textContent,/CapCut Pro.*1 mes/s);
  vm.runInContext(`accountSearch='';render();`,context);
  vm.runInContext('accountForm("fixture")',context);assert.equal(document.querySelector('#account-form [name="password"]').value,'');assert.equal(document.querySelector('#account-form [name="pin"]').type,'password');
  vm.runInContext('whatsappMenu("fixture")',context);assert.equal(document.querySelectorAll('[data-action="wa-template"]').length,3);
  
  await store.operation({type:'inventory_purchase',providerId:'gudfy',product:'Gemini completa',currency:'BOB',cost:'52',totalSlots:6,reservedSlots:1,alreadyIncluded:true,purchasedAt:'2026-10-24',expiresAt:'2028-04-24',rate:'13'},'inventory');
  await store.operation({type:'loan_receive',toPetty:true,amount:'4',lender:'Prueba',rate:'13'},'pool');
  const loaded=await store.read();state.inventory=loaded.inventory;state.loans=loaded.loans;state.wallets=loaded.wallets;
  vm.runInContext('inventoryForm()',context);assert.equal(document.querySelector('[name="totalSlots"]').value,'6');assert.equal(document.querySelector('[name="reservedSlots"]').value,'1');assert.equal(document.querySelector('[name="walletId"]').disabled,true);
  document.querySelector('[name="cost"]').value='52';vm.runInContext('inventoryPreview()',context);assert.match(document.querySelector('#inventory-preview').textContent,/10[.,]40/);
  vm.runInContext('page="accounts";accountSection="inventory";render()',context);
  assert.ok(document.querySelector('[data-action="inventory-sell"]'));
  assert.match(document.querySelector('.inventory-panel h2').textContent,/Cuentas completas para redistribuir/);
  assert.equal(document.querySelector('.account-groups'),null);
  vm.runInContext('saleForm(state.inventory[0].id,2)',context);assert.equal(document.querySelector('[name="saleKind"]').value,'profile');assert.equal(document.querySelector('[name="slotNumber"]').value,'2');assert.equal(document.querySelector('[name="cost"]').disabled,true);assert.equal(document.querySelector('[name="inventoryId"]').disabled,false);assert.equal(document.querySelector('[name="loanId"]'),null);
  document.querySelector('[name="received"]').value='35';document.querySelector('[name="historyMode"]').value='history';vm.runInContext('salePreview()',context);assert.match(document.querySelector('#sale-preview').textContent,/24[.,]60/);assert.equal(document.querySelector('[name="saleDate"]').disabled,false);assert.match(document.querySelector('#sale-preview').textContent,/Saldos actuales intactos/);
  vm.runInContext('saleForm()',context);document.querySelector('[name="providerId"]').value='gudfy';vm.runInContext('saleProviderChanged()',context);assert.equal(document.querySelector('[name="product"]').required,true);assert.equal(document.querySelector('[name="offerId"]').required,undefined);
  vm.runInContext('financeForm("loan_repay",state.loans[0].id)',context);assert.equal(document.querySelector('[name="walletId"]').value,'bank');assert.equal(document.querySelector('[name="repaymentBOB"]').required,true);assert.equal(document.querySelector('[name="alreadyIncluded"]').disabled,true);
  document.querySelector('[name="walletId"]').value='binance';vm.runInContext('loanFormPreview()',context);assert.equal(document.querySelector('[name="repaymentBOB"]').disabled,true);
  vm.runInContext('page="overview";render()',context);assert.match(document.querySelector('main').textContent,/Control financiero · todas tus ventas/);
  vm.runInContext("comboPlans=[];page='comboGenerator';render()",context);
  const nav=[...document.querySelectorAll('nav button')].map(b=>b.dataset.id);
  assert.equal(nav[nav.indexOf('capital')+1],'comboGenerator');
  const comboForm=document.querySelector('#combo-plan-form');
  for(const [name,value] of Object.entries({name:'Combo ficticio','item-name-0':'Servicio Uno','item-cost-0':'40','item-sale-0':'55','item-name-1':'Servicio Dos','item-cost-1':'32,68','item-sale-1':'50'}))comboForm.elements[name].value=value;
  vm.runInContext('comboPlanAction("combo-plan-round","")',context);
  assert.equal(comboForm.elements.finalPrice.value,'90.00');
  assert.match(document.querySelector('#combo-plan-totals').textContent,/72[.,]68.*105[.,]00.*17[.,]32/s);
  vm.runInContext("comboPlanAction('combo-plan-add','')",context);
  assert.equal(document.querySelectorAll('.combo-plan-row').length,3);
  assert.equal(document.querySelector('#combo-plan-form').elements['item-cost-1'].value,'32,68');
  assert.equal(vm.runInContext("state.me={id:'demo',role:'seller',name:'Demo'};Object.hasOwn(navNames(),'comboGenerator')",context),false);
  vm.runInContext('login()',context);assert.equal(document.querySelector('input[name="password"]').type,'password');assert.equal(document.querySelector('#ai-toggle').hidden,true);
});
