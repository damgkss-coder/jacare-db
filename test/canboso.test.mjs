import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanbosoClient,normalizeCanbosoProduct} from '../src/canboso.mjs';

test('normaliza campos conocidos de productos Canboso sin inventar duración ni garantía',()=>{
 const item=normalizeCanbosoProduct({_id:'abc123',product_name:'ChatGPT Plus',description:'Un mes',walletCurrency:'USDT',walletPricing:4,usdPricing:4,stats:{available:23},slotDurations:[1,3],requiresCustomerEmail:true});
 assert.equal(item.product,'ChatGPT Plus');assert.equal(item.price,'4');assert.equal(item.currency,'USD');
 assert.equal(item.stock,'23');assert.equal(item.unit,'pendiente');assert.equal(item.duration,null);
 assert.match(item.notes,/Canboso product_id: abc123/);assert.match(item.notes,/Requiere email/);
});
test('mantiene precio pendiente si la moneda y precio de billetera no son compatibles',()=>{
 const item=normalizeCanbosoProduct({product_name:'Servicio',walletCurrency:'VND',walletPricing:100000});
 assert.equal(item.price,null);assert.equal(item.priceLabel,'Precio/moneda por confirmar');assert.equal(item.stock,'');
});
test('consulta productos pasando key como parámetro y valida success',async()=>{
 let called;
 const client=createCanbosoClient({apiKey:'test-key',fetcher:async(url,opts)=>{called={url:String(url),opts};return new Response(JSON.stringify({success:true,products:[{product_id:'p1',product_name:'Producto',walletCurrency:'USD',pricing:5,stats:{available:2}}]}),{status:200,headers:{'content-type':'application/json'}});}});
 const rows=await client.products();
 assert.equal(new URL(called.url).searchParams.get('key'),'test-key');
 assert.equal(new URL(called.url).pathname,'/api/v2/telegram-buyer/products');
 assert.equal(called.opts.method,'GET');assert.equal(rows.length,1);assert.equal(rows[0].stock,'2');
});
test('rechaza respuestas fallidas y ausencia de API key',async()=>{
 assert.throws(()=>createCanbosoClient({apiKey:''}),/CANBOSO_API_KEY/);
 const client=createCanbosoClient({apiKey:'test',fetcher:async()=>new Response(JSON.stringify({success:false,message:'key invalid'}),{status:200})});
 await assert.rejects(client.products(),/key invalid/);
});

test('distingue catálogo vacío, filas no interpretadas y productos con datos',async()=>{
 const clientOf=products=>createCanbosoClient({apiKey:'fake-rows',fetcher:async()=>Response.json({success:true,products})});
 assert.deepEqual((await clientOf([]).catalog()).diagnostic,{httpStatus:200,received:0,inspected:0,mapped:0,outcome:'empty'});
 assert.deepEqual((await clientOf([null,{}]).catalog()).diagnostic,{httpStatus:200,received:2,inspected:2,mapped:0,outcome:'unmapped'});
 const r=await clientOf([null,{product_name:'Plan',product_id:'p1'}]).catalog();
 assert.deepEqual(r.diagnostic,{httpStatus:200,received:2,inspected:2,mapped:1,outcome:'mapped'});
 assert.equal(r.products[0].sourceId,'p1');
});
test('429 respeta Retry-After sin reintentos ni nuevas peticiones con la misma clave',async()=>{
 let calls=0;
 const fetcher=async()=>{calls++;return new Response('sin datos',{status:429,headers:{'Retry-After':'120'}});};
 const options={apiKey:'fake-cooldown-test',fetcher};
 const started=Date.now();
 await assert.rejects(createCanbosoClient(options).catalog(),e=>e.status===429&&e.retryAt>=started+119000);
 await assert.rejects(createCanbosoClient(options).balance(),e=>e.status===429);
 assert.equal(calls,1);
});

test('si el límite es por IP, no intenta con otra clave desde el mismo proceso',async()=>{
 let calls=0;
 const fetcher=async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':'60','X-RateLimit-Scope':'global_ip'}});};
 await assert.rejects(createCanbosoClient({apiKey:'fake-ip-a',fetcher}).catalog(),e=>e.status===429);
 await assert.rejects(createCanbosoClient({apiKey:'fake-ip-b',fetcher}).catalog(),e=>e.status===429);
 assert.equal(calls,1);
});
