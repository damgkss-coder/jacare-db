import test from 'node:test';
import assert from 'node:assert/strict';
import {createGenericApiClient,normalizeGenericProduct,validateGenericConfig,validatePublicApiUrl} from '../src/generic-api.mjs';

const settings={
 name:'Proveedor Demo',baseUrl:'https://canboso.com',productPath:'/v2/products',balancePath:'/v2/balance',
 authMode:'query',authName:'api_key',productsPath:'data.items',
 mapId:'sku',mapName:'title',mapDescription:'details.description',mapPrice:'cost.amount',
 mapStock:'inventory.available',currencyMode:'field',mapCurrency:'cost.currency'
};
const resolver=async()=>[{address:'93.184.216.34',family:4}];

test('valida configuración REST y rutas relativas',()=>{
 const config=validateGenericConfig(settings);
 assert.equal(config.name,'Proveedor Demo');assert.equal(config.mapping.stock,'inventory.available');
 assert.throws(()=>validateGenericConfig({...settings,productPath:'https://evil.test/products'}),/ruta relativa/);
});
test('normaliza campos JSON anidados y deja moneda o stock dudosos pendientes',()=>{
 const row=normalizeGenericProduct({sku:'sku-1',title:'Servicio',details:{description:'Un mes'},cost:{amount:2,currency:'USDT'},inventory:{available:7}},validateGenericConfig(settings).mapping,'Demo');
 assert.equal(row.product,'Servicio');assert.equal(row.price,'2');assert.equal(row.currency,'USDT');assert.equal(row.stock,'7');assert.match(row.notes,/sku-1/);
 const unknown=normalizeGenericProduct({title:'Servicio',cost:{amount:4,currency:'EUR'}},validateGenericConfig(settings).mapping,'Demo');
 assert.equal(unknown.price,null);assert.equal(unknown.stock,'');
});
test('cliente REST consulta catálogo y saldo en mismo dominio, pasando la API key según método configurado',async()=>{
 const calls=[];
 const client=createGenericApiClient({settings,apiKey:'demo-secret-key',resolver,fetcher:async(url,options)=>{
  calls.push({url:String(url),options});
  if(new URL(url).pathname==='/v2/products')return new Response(JSON.stringify({success:true,data:{items:[{sku:'1',title:'Producto',cost:{amount:3,currency:'USD'},inventory:{available:9}}]}}),{status:200});
  return new Response(JSON.stringify({success:true,balance:55}),{status:200});
 }});
 const products=await client.products(),balance=await client.balance();
 assert.equal(products[0].stock,'9');assert.equal(balance.balance,55);
 assert.equal(new URL(calls[0].url).searchParams.get('api_key'),'demo-secret-key');
 assert.equal(new URL(calls[1].url).pathname,'/v2/balance');
});
test('bloquea dominios locales, IPs y redirecciones no autorizadas',async()=>{
 await assert.rejects(validatePublicApiUrl('https://localhost'),/dominio público/);
 await assert.rejects(validatePublicApiUrl('https://127.0.0.1'),/dominio público/);
 const client=createGenericApiClient({settings,apiKey:'key',resolver,fetcher:async()=>new Response('',{status:302})});
 await assert.rejects(client.products(),/JSON válido/);
});
