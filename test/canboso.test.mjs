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
