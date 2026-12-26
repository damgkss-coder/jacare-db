import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {MemoryStore} from '../src/store.mjs';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/gm,'');
const record={id:crypto.randomUUID(),resellerId:'s1',resellerName:'Patrick',product:'Spotify <b>demo</b>',date:'2026-12-16',wholesaleBs:27,retailBs:40,supplierCostBs:25,resellerMarginBs:13,adminMarginBs:4,centralSaleBs:29,providerId:'priv-q',providerName:'Solo Central <demo>',status:'reported'};
async function adminUi(fetchMock=async()=>({ok:true,json:async()=>({})})){
  const {document,window}=parseHTML(html);
  const state={...await new MemoryStore().read(),me:{id:'admin',name:'Piero',role:'admin'}};
  Object.defineProperty(window.HTMLElement.prototype,'elements',{configurable:true,get(){return this.tagName==='FORM'?{amount:this.querySelector('[name="amount"]')}:undefined;}});
  const dialog=document.querySelector('#modal');dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
  const context=vm.createContext({document,window,console,Intl,Date,URL,AbortSignal,crypto,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,sessionStorage:{getItem:()=>null},fetch:fetchMock,stateFixture:state,record:structuredClone(record)});
  vm.runInContext(source.replace("Promise.resolve().then(()=>otherAccountPage()?login():reload()).catch(err=>{login();if(!err.message.includes('Inicia sesión'))$('#login-error').textContent=err.message;});",''),context);
  vm.runInContext("state=stateFixture;page='sales';salesView='assigned';resellerData={sales:[record],resellers:[{id:'s1',displayName:'Patrick'}],providers:[{id:'priv-q',name:'Solo Central <demo>'},{id:'priv-r',name:'Opción Central'}]};render()",context);
  return {document,context};
}
test('Ventas registradas sin estados: origen solo en Central, márgenes separados y contacto en la lista',async()=>{
  const {document,context}=await adminUi(),content=()=>document.querySelector('#reseller-rows').textContent;
  assert.match(content(),/Distribuidor.*Solo Central <demo>/s);
  assert.match(content(),/25,00 Bs.*29,00 Bs.*4,00 Bs/s);
  assert.match(content(),/13,00 Bs/);
  assert.equal(document.querySelector('.wide b b'),null);
  assert.doesNotMatch(content(),/Pendiente de confirmar|Pago confirmado|Estado/);
  vm.runInContext('resellerCostForm(record.id)',context);
  assert.equal(document.querySelector('[name="supplierAmount"]').value,'25');
  assert.equal(document.querySelector('[name="centralSaleBs"]').value,'29');
  assert.equal(document.querySelector('[name="providerId"] option[selected]').value,'priv-q');
  vm.runInContext(`modal.close();$('#modal-body').innerHTML='';state.me={id:'s1',role:'seller',name:'Patrick'};
    record.clientName='Cliente listo';record.clientPhone='+59170000000';record.accountEmail='correo@example.test';record.hasPassword=true;
    resellerData.sales.push({...record,id:'asignacion-antigua',status:'assigned',product:'Asignación sin venta',retailBs:null});render()`,context);
  assert.doesNotMatch(content(),/Distribuidor|Solo Central|25,00 Bs|29,00 Bs|\b4,00 Bs|Estado|Asignación sin venta/);
  assert.match(content(),/Cobro.*Mi costo.*Ganancia del vendedor.*13,00 Bs/s);
  assert.match(content(),/Cliente listo.*Abrir WhatsApp.*correo@example.test/s);
  assert.ok(document.querySelector('[data-action="seller-manual"]'));
  assert.equal(document.querySelector('[data-action="reseller-cost"]'),null);
  assert.equal(document.querySelector('[data-action="sales-view"]'),null);
  assert.equal(document.querySelector('[data-action="reseller-confirm"]'),null);
  assert.ok(document.querySelector('a[href="https://wa.me/59170000000"]'));
});

test('Mis ventas usa formulario manual, conserva vencimiento editable y la asesoría usa solo el margen del vendedor',async()=>{
  const {document,context}=await adminUi();
  vm.runInContext(`state.me={id:'s1',role:'seller',name:'Patrick'};record.manual=true;record.clientName='Cliente de prueba';record.clientPhone='+59170000000';record.accountEmail='correo@example.test';record.hasPassword=true;record.expiresAt='2027-01-15';render();sellerManualForm()`,context);
  const form=document.querySelector('#seller-manual-form');
  assert.ok(form);
  for(const name of ['date','savedClient','clientName','phone','product','serviceType','wholesaleBs','retailBs','durationDays','expiresAt','accountEmail','accountPassword'])
    assert.ok(form.querySelector(`[name="${name}"]`),name);
  for(const name of ['historyMode','providerId','destinationId','quantity','walletId','offerId'])
    assert.equal(form.querySelector(`[name="${name}"]`),null,name);
  assert.equal(form.querySelector('[name="accountPassword"]').type,'password');
  assert.ok(form.querySelector('[name="savedClient"]').textContent.includes('Cliente de prueba'));
  form.querySelector('[name="date"]').value='2026-12-16';
  form.querySelector('[name="durationDays"]').value='30';
  form.querySelector('[name="expiresAt"]').value='2027-01-10';
  vm.runInContext('updateExpiryHint()',context);
  assert.equal(form.querySelector('[data-action="seller-expiry-use"]').dataset.due,'2027-01-15');
  assert.equal(form.querySelector('[name="expiresAt"]').value,'2027-01-10','una fecha manual no se reemplaza');
  vm.runInContext("modal.close();resellerDetail(record.id)",context);
  assert.equal(document.querySelector('#reseller-secret-value').value,'');
  assert.equal(document.querySelector('a[href="https://wa.me/59170000000"]').textContent,'Abrir WhatsApp');
  assert.doesNotMatch(document.querySelector('#modal-body').textContent,/Mi costo privado/);
  vm.runInContext("modal.close();page='finance';render()",context);
  const finance=document.querySelector('#reseller-finance-totals').textContent;
  assert.match(finance,/Cobrado a clientes40,00 Bs/);
  assert.match(finance,/Costo de las ventas27,00 Bs/);
  assert.match(finance,/Ganancia bruta13,00 Bs/);
});

test('Sin proveedores ni billeteras, todos los accesos de un vendedor abren Mis ventas manual',async()=>{
  const {document,context}=await adminUi();
  vm.runInContext(`state.me={id:'s1',role:'seller',name:'Patrick'};state.providers=[];state.wallets=[];
    page='sales';render();saleForm()`,context);
  assert.ok(document.querySelector('#seller-manual-form [name="product"]'));
  assert.equal(document.querySelector('#sale-form'),null);
  assert.doesNotMatch(document.querySelector('main').textContent,/Cuentas asignadas|Añade primero un distribuidor/);
  vm.runInContext(`modal.close();page='accounts';saleForm('old-button-batch',1)`,context);
  assert.equal(document.querySelector('main h1').textContent,'Mis ventas');
  assert.ok(document.querySelector('#seller-manual-form [name="wholesaleBs"]'));
  for(const name of ['providerId','historyMode','destinationId','inventoryId'])
    assert.equal(document.querySelector('#seller-manual-form [name="'+name+'"]'),null);
});

test('El historial anterior usa la misma tabla que las ventas nuevas, con contacto sin proveedor',async()=>{
  const {document,context}=await adminUi();
  vm.runInContext(`state.me={id:'s1',role:'seller',name:'Patrick'};
    state.operations=[{id:'venta-antigua',type:'sale',product:'Netflix histórico',saleDate:'2026-12-12',expiresAt:'2027-01-12',
    client:{name:'Cliente histórico',phone:'+59171111111'},incomeBOB:'35.00',costBOB:'20.00',profitBOB:'15.00',providerName:'Fuente privada'}];
    state.accounts=[{id:'cuenta-anterior',saleId:'venta-antigua',ownerId:'s1',username:'servicio@example.test',hasPassword:true}];
    render();`,context);
  const rows=document.querySelectorAll('#reseller-rows tbody tr');
  assert.equal(rows.length,2);
  assert.match(rows[1].textContent,/Netflix histórico.*Cliente histórico.*35,00 Bs.*20,00 Bs.*15,00 Bs.*servicio@example.test/s);
  assert.doesNotMatch(rows[1].textContent,/Fuente privada/);
  vm.runInContext("resellerDetail('venta-antigua',true)",context);
  assert.equal(document.querySelector('[data-action="reseller-secret"]').dataset.id,'cuenta-anterior');
  assert.equal(document.querySelector('#reseller-secret-value').value,'');
});


test('Costo privado convierte USD 2,20 a Bs28,60 con la tasa aplicada',async()=>{
  const {context,document}=await adminUi();
  vm.runInContext("record.supplierAmount=2.2;record.supplierCurrency='USD';record.supplierRate=13;record.supplierCostBs=28.6;resellerCostForm(record.id)",context);
  assert.equal(document.querySelector('[name="supplierAmount"]').value,'2.2');
  assert.equal(document.querySelector('[name="supplierCurrency"] option[selected]').value,'USD');
  assert.equal(document.querySelector('[name="supplierRate"]').value,'13');
  assert.match(document.querySelector('#supplier-cost-preview').textContent,/28,60 Bs/);
  assert.equal(vm.runInContext("supplierCostEquivalent('2,20','USD','13')",context),28.6);
  assert.equal(vm.runInContext("supplierCostEquivalent('2.20','USD','')",context),null);
  assert.equal(vm.runInContext("supplierCostEquivalent('2.205','BOB','')",context),2.21);
  assert.doesNotMatch(document.querySelector('#modal-body').textContent,/descontar ahora/i);
});

test('Al guardar, una compra nueva propone descuento y pide importe real si las monedas no coinciden',async()=>{
  const {context,document}=await adminUi();
  vm.runInContext(`record.supplierSettlementSuggested=true;record.supplierCurrency='USD';record.supplierAmount=2.2;record.supplierRate=13;
    resellerData.providers[0].walletCurrency='USDT';resellerCostForm(record.id)`,context);
  assert.equal(document.querySelector('[name="settlementChoice"] option[selected]').value,'debit');
  assert.equal(document.querySelector('[name="walletAmount"]').required,true);
  assert.match(document.querySelector('#supplier-settlement-preview').textContent,/importe real en USDT/);
  document.querySelector('[name="walletAmount"]').value='2,20';
  vm.runInContext('updateSupplierSettlement()',context);
  assert.match(document.querySelector('#supplier-settlement-preview').textContent,/2,2 USDT.*una sola vez/);
  assert.equal(document.querySelector('[data-action="reseller-provider-balance"]'),null);
  assert.equal(document.querySelector('[data-action="another-account"]'),null);
});

test('Ventas anteriores no descuentan por defecto y una compra contabilizada bloquea editar su origen',async()=>{
  const {context,document}=await adminUi();
  vm.runInContext('resellerCostForm(record.id)',context);
  assert.equal(document.querySelector('[name="settlementChoice"] option[selected]').value,'');
  assert.match(document.querySelector('#supplier-settlement-preview').textContent,/No se modificará/);
  vm.runInContext("record.supplierSettlementSuggested=true;record.createdAt='2026-12-17T01:00:00Z';record.date='2026-12-15';resellerCostForm(record.id)",context);
  assert.equal(document.querySelector('[name="settlementChoice"] option[selected]').value,'');
  vm.runInContext(`record.supplierSettlement={mode:'debit',amount:2.2,currency:'USDT'};resellerCostForm(record.id)`,context);
  assert.equal(document.querySelector('[name="providerId"]'),null);
  assert.equal(document.querySelector('[name="supplierAmount"]'),null);
  assert.equal(document.querySelector('[name="settlementChoice"]'),null);
  assert.ok(document.querySelector('[name="centralSaleBs"]'));
  assert.match(document.querySelector('#modal').textContent,/No se volverá a descontar/);
});

test('Cuentas separa las fichas propias y los revendedores, con vencimiento visible sin desplegar',async()=>{
 const {context,document}=await adminUi();
 vm.runInContext("record.manual=true;record.resellerName='Hámet';record.clientName='Cliente demo';record.serviceType='Perfil';record.accountEmail='servicio@example.test';record.expiresAt='2020-01-01';record.renewability='no';state.accounts=[{id:'propia',product:'Ficha propia',ownerId:'admin',client:{name:'Cliente propio'},expiresAt:'2020-01-02',cost:'3',currency:'BOB',purchasedAt:'2019-12-01'}];page='accounts';render()",context);
 const own=document.querySelector('.account-group');
 assert.equal(own.hasAttribute('open'),false);
 assert.match(own.querySelector('summary').textContent,/Cliente propio.*Vencida/s);
 assert.ok(own.querySelector('summary .days-square.expired'));
 assert.match(own.querySelector('summary .days-square small').textContent,/Vencida/);
 assert.doesNotMatch(document.querySelector('main').textContent,/servicio@example.test/);
 document.querySelector('#account-scope-resellers').click();
 const reseller=document.querySelector('#reseller-accounts-rows details');
 assert.equal(reseller.hasAttribute('open'),false);
 assert.match(reseller.querySelector('summary').textContent,/Hámet.*Vencida/s);
 assert.ok(reseller.querySelector('summary .days-square.expired'));
 assert.ok(reseller.querySelector('tbody .days-square.expired'));
 vm.runInContext('resellerDetail(record.id)',context);
 assert.ok(document.querySelector('#modal .expiry-date-badge .days-square.expired'));
 vm.runInContext('modal.close()',context);
 assert.match(reseller.textContent,/No renovable/);
 assert.ok(reseller.querySelector('[data-action="reseller-account-archive"]'));
 for(const [id,value] of Object.entries({seller:'hamet',query:'servicio@example.test',provider:'solo central',type:'perfil'})){
  const input=document.querySelector('#reseller-account-'+id);input.value=value;input.dispatchEvent(new document.defaultView.Event('input',{bubbles:true}));
 }
 assert.ok(document.querySelector('#reseller-accounts-rows details'));
 const input=document.querySelector('#reseller-account-query');input.value='sin coincidencias';input.dispatchEvent(new document.defaultView.Event('input',{bubbles:true}));
 assert.equal(document.querySelector('#reseller-accounts-rows details'),null);
 vm.runInContext("state.me={id:'s1',role:'seller',name:'Hámet'};render()",context);
 assert.equal(document.querySelector('#account-scope-resellers'),null);
 assert.doesNotMatch(document.querySelector('main').textContent,/Solo Central|servicio@example.test/);
});

test('Usuarios muestra una venta, ingreso y ganancia en Bs; Ver ventas abre solo las del vendedor',async()=>{
  const {document,context}=await adminUi();
  vm.runInContext(`page='users';usersData={month:'2026-12',
    admin:{id:'admin',name:'Piero',username:'admin',stats:{sales:0,incomeBOB:0,profitBOB:0}},
    users:[{id:'s1',name:'Patrick',username:'patrick',stats:{sales:1,resellerSales:1,incomeBOB:40,profitBOB:13,lastSaleAt:'2026-12-16'}}]};
    window.scrollTo=()=>{};render()`,context);
  const row=[...document.querySelectorAll('tbody tr')].find(r=>r.textContent.includes('Patrick'));
  assert.deepEqual([...row.querySelectorAll('td.money')].map(n=>n.textContent),['1','40,00 Bs','13,00 Bs']);
  row.querySelector('[data-action="user-sales"]').dispatchEvent(new document.defaultView.Event('click',{bubbles:true}));
  assert.equal(vm.runInContext('salesView',context),'assigned');
  vm.runInContext(`resellerData={sales:[record,{...record,resellerId:'other',product:'Venta ajena'},
    {...record,date:'2026-11-16',product:'Venta otro mes'}]};renderResellerRows()`,context);
  assert.match(document.querySelector('#reseller-rows').textContent,/Spotify/);
  assert.doesNotMatch(document.querySelector('#reseller-rows').textContent,/Venta ajena|Venta otro mes/);
});


test('Contabilizar muestra margen de Jacaré y exige confirmar el cobro, sin contabilizar al abrir',async()=>{
  const reads=[];
  let payload={status:'unreconciled',canRecognize:true,expectedCentralSaleCents:2900,expectedSupplierCostCents:2500,candidates:[]};
  const {document,context}=await adminUi(async(url,args={})=>{
    if(String(url).includes('/resellers/reconcile'))reads.push({url,method:args.method||'GET'});
    return {ok:true,json:async()=>String(url).includes('/resellers/reconcile')?payload:{}};
  });
  await vm.runInContext('resellerReconcileForm(record.id)',context);
  const form=()=>document.querySelector('#reseller-reconcile-form');
  assert.equal(form().dataset.mode,'recognize');
  assert.match(form().textContent,/29,00 Bs.*25,00 Bs.*\+4,00 Bs/s);
  assert.equal(form().querySelector('[name="confirmReceived"]').hasAttribute('required'),true);
  assert.equal(form().querySelector('[name="confirmNotPreviouslyRecorded"]').hasAttribute('required'),true);
  assert.equal(reads[0].method,'GET');
  payload={...payload,canRecognize:false,candidates:[{id:'ya-contabilizada',date:'2026-12-16',product:'Spotify',centralSaleCents:2900,supplierCostCents:2500}]};
  await vm.runInContext('resellerReconcileForm(record.id)',context);
  assert.equal(form().dataset.mode,'link');
  assert.ok(form().querySelector('[name="centralOperationId"] option[value="ya-contabilizada"]'));
  assert.equal(form().querySelector('[name="confirmNotPreviouslyRecorded"]'),null);
  assert.deepEqual(reads.map(x=>x.method),['GET','GET']);
});

test('Editar venta precarga todos los datos visibles, protege secretos y distingue registros históricos',async()=>{
  const {document,context}=await adminUi();
  vm.runInContext(`state.me={id:'s1',role:'seller',name:'Patrick'};Object.assign(record,{manual:true,clientName:'Cliente de prueba',clientPhone:'+59170000000',accountEmail:'correo@example.test',hasPassword:true,expiresAt:'2027-01-15',durationDays:30,serviceType:'Perfil individual antiguo',renewability:'yes',editVersion:4});render()`,context);
  const editButton=document.querySelector('#reseller-rows [data-action="seller-edit"]');
  assert.ok(editButton);editButton.dispatchEvent(new document.defaultView.Event('click',{bubbles:true}));
  const form=document.querySelector('#seller-manual-form');
  assert.equal(form.dataset.edit,'1');assert.equal(form.dataset.version,'4');assert.equal(form.dataset.id,record.id);
  assert.equal(form.querySelector('[name="clientName"]').value,'Cliente de prueba');
  assert.equal(form.querySelector('[name="phone"]').value,'+59170000000');
  assert.equal(form.querySelector('[name="product"]').value,record.product);
  assert.equal(form.querySelector('[name="serviceType"] option[selected]').value,'Perfil individual antiguo');
  assert.equal(form.querySelector('[name="renewability"] option[selected]').value,'yes');
  assert.equal(form.querySelector('[name="wholesaleBs"]').value,'27');
  assert.equal(form.querySelector('[name="retailBs"]').value,'40');
  assert.equal(form.querySelector('[name="date"]').value,'2026-12-16');
  assert.equal(form.querySelector('[name="expiresAt"]').value,'2027-01-15');
  assert.equal(form.querySelector('[name="durationDays"]').value,'30');
  assert.equal(form.querySelector('[name="accountEmail"]').value,'correo@example.test');
  assert.equal(form.querySelector('[name="accountPassword"]').value,'');
  assert.ok(form.querySelector('[name="clearPassword"]'));assert.equal(form.querySelector('[name="providerId"]'),null);
  vm.runInContext("modal.close();resellerDetail(record.id)",context);
  assert.ok(document.querySelector('#modal [data-action="seller-edit"]'));
  vm.runInContext("modal.close();record.manual=false;render()",context);
  assert.equal(document.querySelector('#reseller-rows [data-action="seller-edit"]'),null);
  vm.runInContext("record.manual=true;record.sellerReviewRequired=true;state.me={id:'admin',role:'admin',name:'Piero'};render();resellerDetail(record.id)",context);
  assert.match(document.querySelector('#reseller-rows').textContent,/Corrección del revendedor/);
  assert.ok(document.querySelector('#modal [data-action="reseller-edit-reviewed"]'));
});

test('Guardar los precios permite contabilizar automáticamente tras confirmar cobro, sin duplicar',async()=>{
  const calls=[];
  let preview={status:'unreconciled',canRecognize:true,expectedCentralSaleCents:2900,expectedSupplierCostCents:2500,candidates:[]};
  const {document,context}=await adminUi(async(url,options={})=>{
    if(String(url).includes('/resellers/reconcile')){
      calls.push({method:options.method||'GET',body:options.body?JSON.parse(options.body):null});
      return {ok:true,json:async()=>options.method==='POST'?{status:'recognized'}:preview};
    }
    return {ok:true,json:async()=>({})};
  });
  vm.runInContext('resellerCostForm(record.id)',context);
  const field=document.querySelector('[name="recognizeReceived"]');
  assert.ok(field);
  assert.equal(field.hasAttribute('checked'),false);
  assert.equal(calls.length,0);
  const result=await vm.runInContext('recognizeResellerAfterReceipt(record.id)',context);
  assert.equal(result.status,'recognized');
  assert.deepEqual(calls.map(x=>x.method),['GET','POST']);
  assert.equal(calls[1].body.confirmReceived,true);
  assert.equal(calls[1].body.confirmNotPreviouslyRecorded,true);
  assert.equal(calls[1].body.expectedCentralSaleCents,2900);
  assert.equal(calls[1].body.expectedSupplierCostCents,2500);
  preview={...preview,status:'recognized'};
  const again=await vm.runInContext('recognizeResellerAfterReceipt(record.id)',context);
  assert.equal(again.status,'already');
  assert.equal(calls.filter(x=>x.method==='POST').length,1);
  preview={...preview,status:'unreconciled',canRecognize:false,candidates:[{id:'posible-duplicado'}],blockedReason:'Vincula la venta existente.'};
  const blocked=await vm.runInContext('recognizeResellerAfterReceipt(record.id)',context);
  assert.equal(blocked.status,'review');
  assert.equal(calls.filter(x=>x.method==='POST').length,1);
});
