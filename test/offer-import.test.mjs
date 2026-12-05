import test from 'node:test';
import assert from 'node:assert/strict';
import { importOffers } from '../src/offer-import.mjs';
import { normalizeCanbosoProduct,createCanbosoClient } from '../src/canboso.mjs';
import { createGenericApiClient,validateGenericConfig } from '../src/generic-api.mjs';
const fixture=(id,name=`Servicio ${id}`)=>normalizeCanbosoProduct({_id:id,product_name:name,usdPricing:2.5,stats:{available:0},description:'Perfil de prueba'});
const state=()=>({providers:[{id:'canboso'}],offers:[]});

test('el mapeo guardado de una API conserva claves JSON anidadas, moneda y stock cero',async()=>{
  const config=validateGenericConfig({name:'TOD de prueba',baseUrl:'https://canboso.com',productPath:'/api/products',authMode:'header',authName:'X-API-Key',productsPath:'data.products',mapId:'productId',mapName:'title',mapDescription:'description',mapPrice:'price.amount',mapStock:'availability.available',mapCurrency:'price.currency',currencyMode:'field'});
  const client=createGenericApiClient({settings:config,apiKey:'fixture-key',resolver:async()=>[{address:'93.184.216.34',family:4}],
    fetcher:async()=>new Response(JSON.stringify({data:{products:[null,{productId:'external-01',title:'Producto de prueba',description:'Perfil',price:{amount:2.5,currency:'USDT'},availability:{available:0}}]}}))});
  const [product]=await client.products();
  assert.equal(product.sourceId,'external-01');assert.equal(product.description,'Perfil');
  assert.equal(product.price,'2.5');assert.equal(product.currency,'USDT');assert.equal(product.stock,'0');
});

test('API Canboso omite una fila defectuosa sin descartar las válidas',async()=>{
  const client=createCanbosoClient({apiKey:'fixture-key',fetcher:async()=>new Response(JSON.stringify({products:[null,{id:'a1',name:'Netflix',stats:{available:0}},17]}))});
  const [product,...other]=await client.products();
  assert.equal(other.length,0);assert.equal(product.stock,'0');assert.equal(product.price,null);
  assert.equal(product.sourceId,'a1');
});

test('lotes de más de 60 conservan filas válidas, reportan inválidas y preservan el origen',()=>{
  const s=state(), rows=Array.from({length:130},(_,i)=>fixture(String(i)));
  rows[4]={...rows[4],price:'negativo'};
  rows[11]=null;
  const result=importOffers(s,'canboso',rows);
  assert.equal(result.created,128);assert.equal(result.updated,0);
  assert.deepEqual(result.rejected.map(r=>r.index),[4,11]);assert.equal(s.offers.length,128);
  const original=s.offers.find(x=>x.sourceId==='12');
  assert.equal(original.description,'Perfil de prueba');assert.equal(original.stock,0);
  assert.equal(original.price,'2.500000');assert.equal(original.history.length,1);
  const updated=importOffers(s,'canboso',[{...fixture('12','Nombre actualizado'),variant:'Otra presentación',stock:'7'}]);
  assert.equal(updated.updated,1);assert.equal(s.offers.length,128);
  assert.equal(s.offers.find(x=>x.id===original.id).product,'Nombre actualizado');
  assert.deepEqual(original.history.map(h=>h.stock),[0,7]);
  assert.throws(()=>importOffers(s,'canboso',[{...fixture('12'),currency:'MONEDA_FALSA'}]),/No se guardó ninguna/);
  assert.equal(original.product,'Nombre actualizado');
});

test('actualiza una oferta histórica con el identificador que ya figuraba en su variante',()=>{
  const s=state();
  importOffers(s,'canboso',[{...fixture('abc','Antiguo'),sourceId:undefined}]);
  const old=s.offers[0].id;
  assert.equal(importOffers(s,'canboso',[fixture('abc','Renombrado')]).updated,1);
  assert.equal(s.offers[0].id,old);assert.equal(s.offers[0].sourceId,'abc');
  const additional=importOffers(s,'canboso',[{...fixture('xyz','Renombrado'),variant:s.offers[0].variant}]);
  assert.equal(additional.created,1,'dos IDs distintos no se deben mezclar');
});
