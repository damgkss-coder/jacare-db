import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTecnoCard,recordBrowserBatch,validateBrowserBatch } from '../src/browser-collector.mjs';
import { publicConnections } from '../src/provider-connection.mjs';

const input=(title='Perfil Ejemplo',price='$ 1.65',badge='🟢 14 uds',delivery='Autoentrega')=>({
  title,text:[badge,delivery,'R.SI',title,'5.0','Vendedor de prueba',price,'COMPRAR'].join('\n')
});
const now=Date.parse('2026-12-14T00:00:00Z');
const batch=(rows,status='success',at=now)=>validateBrowserBatch({source:'tecno',checkedAt:new Date(at).toISOString(),status,rows},at);
test('Lector distingue cantidad real, a pedido y agotado; rechaza precio ambiguo',()=>{
  assert.deepEqual(parseTecnoCard(input()),{variant:'Perfil Ejemplo',seller:'Vendedor de prueba',price:'1.65',priceSymbol:'$',stock:14,availability:'available',delivery:'Autoentrega'});
  const request=parseTecnoCard(input('Otra', '$ 1.90','🟢 Ilimitado','A pedido'));
  assert.equal(request.stock,null);assert.equal(request.availability,'on_request');
  assert.equal(parseTecnoCard(input('Otra','$ 1.90','🔴 Agotado')).stock,0);
  assert.equal(parseTecnoCard(input('Otra','$ 1.90\n$ 5.00')),null);
});
test('El lote solo anota en proveedor exacto, conserva observaciones y no se expone a vendedores',()=>{
  const state={providers:[{id:'p',name:'Tecno Streaming'}],offers:[{price:20,stock:1}],shop:{},wallets:[]};
  const before=structuredClone(state);
  const parsed=parseTecnoCard(input());
  recordBrowserBatch(state,batch([parsed]));
  assert.equal(state.providers[0].browserCatalog.rows[0].stale,false);
  assert.equal(recordBrowserBatch(state,batch([parsed])).duplicate,true);
  recordBrowserBatch(state,batch([],'needs_access',now+1000));
  const report=state.providers[0].browserCatalog;
  assert.equal(report.rows[0].stale,true);
  assert.equal(report.rows[0].price,'1.65');
  assert.equal(report.rows[0].stock,14);
  assert.equal(publicConnections(state.providers,{}, {},false)[0].browserCatalog,undefined);
  assert.equal(publicConnections(state.providers,{}, {},true)[0].browserCatalog.rows.length,1);
  for(const k of ['offers','shop','wallets'])assert.deepEqual(state[k],before[k]);
  assert.throws(()=>recordBrowserBatch({providers:[{name:'Tecno Streaming'},{name:'tecnostreaming'}]},batch([parsed])),/único/);
  assert.throws(()=>batch([{...parsed,stock:0}]),/no válida/);
});
test('Dos fichas con el mismo nombre y vendedor no se fusionan',()=>{
  const r=parseTecnoCard(input());
  const result=batch([r,{...r,price:'2.00'}]);
  assert.equal(result.status,'read_error');
  assert.equal(result.rows.length,0);
});

test('Aflixa usa el precio web descontado, limita al bloque de la ficha y separa Bs',async()=>{
  const {parseAflixaCard}=await import('../src/browser-collector.mjs');
  const fixture={title:'Canva Pro por invitación',text:'Vendido por:\nVendedor de prueba\nPrecio:\n10,00Bs /1\nPrecio de descuento:\n3,00Bs /1\nCantidad:\n(664 disponible)\nComprar ahora'};
  const row=parseAflixaCard(fixture);
  assert.equal(row.price,'3.00');assert.equal(row.stock,664);assert.equal(row.priceSymbol,'Bs');
  assert.equal(parseAflixaCard({...fixture,text:fixture.text.replace('(664 disponible)','Consultar')}).stock,null);
  const cleaned=validateBrowserBatch({source:'aflixa',checkedAt:new Date(now).toISOString(),status:'partial',rows:[row]},now);
  assert.equal(cleaned.rows[0].priceSymbol,'Bs');
  assert.throws(()=>batch([row]),/no válida/);
});

test('Premium Latam registra stock exacto, separa a pedido y no adopta listados ajenos',async()=>{
  const {parsePremiumLatamCard}=await import('../src/browser-collector.mjs');
  const sample={title:'Streaming Ejemplo PEDIDO - ENTREGA AUTOMATICA',text:'Vendido por:\nPremium Latam\nPrecio:\n24,00Bs /1\nCantidad:\n(4 disponible)\nCompra ahora\nProductos más vendidos\n27,50Bs'};
  const row=parsePremiumLatamCard(sample);
  assert.deepEqual(row,{variant:sample.title,seller:'Premium Latam',price:'24.00',priceSymbol:'Bs',stock:4,availability:'on_request',delivery:'A pedido'});
  assert.equal(parsePremiumLatamCard({...sample,text:sample.text.replace('(4 disponible)','(0 disponible)')}).availability,'out_of_stock');
  assert.equal(parsePremiumLatamCard({...sample,text:sample.text.replace('Vendido por:\nPremium Latam','Vendido por:\nOtra tienda')}),null);
  const cleaned=validateBrowserBatch({source:'premiumlatam',checkedAt:new Date(now).toISOString(),status:'partial',rows:[row]},now);
  const state={providers:[{name:'Premium Latam'},{name:'Aflixa Marketplace'}],shop:{price:21}};
  recordBrowserBatch(state,cleaned);
  assert.equal(state.providers[0].browserCatalog.rows[0].price,'24.00');
  assert.equal(state.providers[1].browserCatalog,undefined);
  assert.equal(state.shop.price,21);
});

test('CuentasBo registra precio exacto de la combinación y no inventa unidades',async()=>{
  const {parseCuentasBoVariant}=await import('../src/browser-collector.mjs');
  const sample={title:'Spotify Ejemplo',labels:['1 Mes','1 Dispositivo'],price:29,inStock:true};
  const row=parseCuentasBoVariant(sample);
  assert.deepEqual(row,{variant:'Spotify Ejemplo · 1 Mes · 1 Dispositivo',seller:'Cuentas Bo',price:'29.00',priceSymbol:'Bs',stock:null,availability:'available',delivery:null});
  assert.equal(parseCuentasBoVariant({...sample,price:'29-339'}),null);
  assert.equal(parseCuentasBoVariant({...sample,inStock:false}).stock,0);
  assert.equal(parseCuentasBoVariant({...sample,inStock:undefined}),null);
  const record={source:'cuentasbo',checkedAt:new Date(now).toISOString(),status:'partial',rows:[row]};
  assert.equal(validateBrowserBatch(record,now).rows[0].stock,null);
  assert.throws(()=>validateBrowserBatch({...record,source:'premiumlatam'},now),/no válida/);
});

test('Kous conserva el precio en reales y distingue cantidades de carrito y agotados',async()=>{
  const {parseKousCard,validateBrowserBatch}=await import('../src/browser-collector.mjs');
  const row={title:'Servicio de prueba (perfil)',text:'Perfil\n15 em estoque\nPor apenas\nR$ 10,00\n1\nComprar',prices:['R$ 10,00']};
  const result=parseKousCard(row);
  assert.deepEqual(result,{variant:row.title,seller:'Kous Store',price:'10.00',priceSymbol:'R$',stock:15,availability:'available',delivery:null});
  assert.equal(parseKousCard({...row,text:'ESGOTADO\nEsgotado'}).stock,0);
  assert.equal(parseKousCard({...row,text:'ESGOTADO\n15 em estoque'}),null);
  assert.equal(parseKousCard({...row,text:'Por apenas\nR$ 10,00\n1\nComprar'}),null);
  assert.equal(parseKousCard({...row,prices:['R$ 10,00','R$ 5,00']}),null);
  const batch=validateBrowserBatch({source:'kous',checkedAt:new Date().toISOString(),status:'partial',rows:[result]});
  assert.equal(batch.rows[0].priceSymbol,'R$');
});

test('1Bolivias conserva disponibilidad anunciada sin simular cantidades',async()=>{
 const {parse1BoliviasPlan}=await import('../src/browser-collector.mjs');
 const row={platform:'ChatGPT en Bolivia',level:'Plus',displayPrice:'30 Bs',billing:'por mes',screens:'1 Pantalla',capacity:'Cupos disponibles',soldOut:false};
 assert.deepEqual(parse1BoliviasPlan(row),{variant:'ChatGPT Plus · 1 mes · 1 Pantalla',seller:'1Bolivias',price:'30.00',priceSymbol:'Bs',stock:null,availability:'available',delivery:null});
 assert.equal(parse1BoliviasPlan({...row,soldOut:true,capacity:'Cupos agotados'}).stock,0);
 assert.equal(parse1BoliviasPlan({...row,screens:'2 Pantallas'}),null);
 assert.equal(parse1BoliviasPlan({...row,billing:'por trimestre'}),null);
 assert.equal(parse1BoliviasPlan({...row,platform:'Gemini en Bolivia',level:'Pro',screens:'',capacity:'Enviamos el acceso a tu correo personal'}).availability,'unknown');
});
test('Lion compara variantes visibles solo con precios USD explícitos',async()=>{
 const {parseLionVariant,validateBrowserBatch}=await import('../src/browser-collector.mjs');
 const x={title:'Servicio',row:{id:1,available:true,is_visible:true,contact:false,stock:null,price_short:'$1.50 USD',price_number:1.5,option0:'1 pantalla',option1:'1 mes',option2:'STANDARD'}};
 const row=parseLionVariant(x); assert.equal(row.variant,'Servicio · 1 pantalla · 1 mes · STANDARD');
 assert.equal(row.stock,null);assert.equal(row.price,'1.50');assert.equal(row.availability,'available');
 for(const field of [{contact:true},{price_short:'$1.50 COP'},{price_number:0},{stock:0},{is_visible:false},{available:false,stock:3}])
  assert.equal(parseLionVariant({...x,row:{...x.row,...field}}),null);
 const r=validateBrowserBatch({source:'lion',status:'partial',checkedAt:new Date().toISOString(),rows:[row]});assert.equal(r.rows.length,1);
});
