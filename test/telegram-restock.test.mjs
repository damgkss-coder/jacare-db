import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {parseRestock} from '../src/telegram-restock.mjs';

const notice='Producto: Servicio de prueba Individual 1 mes\nPrecio: USD 4\nAgregamos 42 unidades en stock.\nDisponibles: 23\nVendidos: 19';
test('Extrae reposición, sin confundir unidades agregadas con disponibilidad o ventas',()=>{
  assert.deepEqual(parseRestock(notice),{product:'Servicio de prueba Individual 1 mes',price:'4',currency:'USD',unitsAdded:42});
  assert.equal(parseRestock(notice.replace('Agregamos 42 unidades en stock.','En stock: 42')),null);
  assert.equal(parseRestock(notice+'\nPrecio: USD 7'),null);
  assert.equal(parseRestock(notice.replace('USD 4','$ 4')),null);
  assert.equal(parseRestock(notice.replace('USD 4','USD 0')),null);
});

test('Webhook: autentica, valida canal, vincula de forma exacta y no publica stock',async t=>{
  const store=new MemoryStore();
  await store.change('fixture',null,s=>{
    s.providers.push({id:'pilot-fixture',name:'Fix (prueba)'});
    s.offers.push({id:'fixture1',providerId:'pilot-fixture',product:'Servicio de prueba',variant:'Individual',duration:1,unit:'meses',stock:23});
    s.offers.push({id:'fixture2',providerId:'pilot-fixture',product:'Servicio de prueba',variant:'Cuenta completa',duration:1,unit:'meses'});
  });
  const before=await store.read();
  const telegramSecret='test-secret-never-a-real-bot-token';
  const server=makeServer(store,{origin:'http://127.0.0.1',secret:'test-secret-not-for-any-live-account',password:'contrasena-local-de-prueba',telegramToken:'fixture',telegramSecret,telegramRestockChatId:'-100123456789',telegramRestockProviderId:'pilot-fixture'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port+'/api/telegram/webhook';
  const send=(event,secret=telegramSecret)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify(event)});
  const channel_post={chat:{id:-100123456789,type:'channel',username:'fix_fixture'},message_id:123,date:Math.floor(Date.now()/1000),text:notice,reply_markup:{inline_keyboard:[[{text:'Buy Now',url:'https://example.com/purchase'}]]}};
  assert.equal((await send({channel_post},'wrong')).status,401);
  assert.equal((await send({channel_post:{...channel_post,chat:{...channel_post.chat,id:-100123456780}}})).status,200);
  assert.equal((await send({channel_post:{...channel_post,date:channel_post.date-3*86400}})).status,200);
  assert.equal((await send({message:{...channel_post,from:{id:4}}})).status,200);
  assert.deepEqual((await store.read()).inbox,before.inbox);
  const responses=await Promise.all([send({channel_post}),send({channel_post})]);
  assert.deepEqual(responses.map(r=>r.status),[200,200]);
  const after=await store.read();
  assert.equal(after.inbox.length,1);
  assert.equal(after.inbox[0].restock.offerId,'fixture1');
  assert.equal(after.inbox[0].restock.unitsAdded,42);
  assert.equal(after.inbox[0].url,'https://t.me/fix_fixture/123');
  assert.doesNotMatch(JSON.stringify(after.inbox),/Buy Now|purchase/);
  assert.deepEqual(after.offers,before.offers);
  assert.deepEqual(after.wallets,before.wallets);
  assert.deepEqual(after.shop,before.shop);
  await store.change('fixture',null,s=>{s.inbox=[];s.offers.push({...s.offers.find(o=>o.id==='fixture1'),id:'ambiguous'});});
  await send({channel_post});
  assert.equal((await store.read()).inbox.length,0);
  await send({channel_post:{...channel_post,message_id:124}});
  assert.equal((await store.read()).inbox[0].restock.offerId,null);
});

test('Formato STOCK UPDATE: distingue reposición, stock anunciado y moneda sin confirmar',()=>{
  const text='📢 STOCK UPDATE\n💎Product: Licencia de prueba\n➕Added: 2\n📦 Current stock: 7\n💵Price: $5.00';
  assert.deepEqual(parseRestock(text),{product:'Licencia de prueba',price:'5.00',currency:null,unitsAdded:2,announcedStock:7});
  assert.equal(parseRestock(text.replace('$','USDT ')).currency,'USDT');
  assert.equal(parseRestock(text.replace('stock: 7','stock: 0')).announcedStock,0);
  assert.equal(parseRestock(text+'\nCurrent stock: 8'),null);
  assert.equal(parseRestock(text+'\nPrice: consultar'),null);
  assert.equal(parseRestock(text.replace('STOCK UPDATE','OFERTA')),null);
});
