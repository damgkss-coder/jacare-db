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
