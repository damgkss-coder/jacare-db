import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {createHQBridge} from '../src/hq-local-bridge.mjs';
import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';

const token=randomBytes(32).toString('base64url');
const tokenHash=createHash('sha256').update(token).digest('hex');
test('puente: autentica, entrega una sola vez, rechaza replays y deja de estar disponible',async()=>{
 let now=4_000;
 const b=createHQBridge({tokenHash,now:()=>now});
 assert.equal(b.authorized('Bearer '+token),true);
 assert.equal(b.authorized('Bearer '+tokenHash),false);
 assert.equal(b.ready(),false);
 assert.deepEqual(b.handle({action:'poll',healthy:true}),{status:200,body:{task:null}});
 assert.equal(b.handle({action:'poll',healthy:true}).status,429);
 const promised=b.ask('analiza estas cifras ficticias');
 now+=12000;
 const {task}=b.handle({action:'poll',healthy:true}).body;
 assert.equal(task.context,'analiza estas cifras ficticias');
 now+=12000;
 assert.equal(b.handle({action:'poll',healthy:true}).body.task,null);
 const result={action:'result',id:task.id,lease:task.lease,ok:true,text:'Resultado simulado'};
 assert.equal(b.handle({...result,lease:'z'.repeat(32)}).status,409);
 assert.equal(b.handle({...result,lease:'ñ'.repeat(32)}).status,409);
 assert.equal(b.handle({...result,extra:'no'}).status,400);
 assert.equal(b.handle(result).status,200);
 assert.equal(await promised,'Resultado simulado');
 assert.equal(b.handle(result).status,409);
 now+=55000;
 assert.equal(b.ready(),false);
 await assert.rejects(b.ask('otro'),/no disponible/);
});

async function http(config,fn){
 const origin='http://127.0.0.1',password='hq-pruebas-sin-salida';
 const server=makeServer(new MemoryStore(),{origin,password,secret:'x'.repeat(40),hqWorker:false,...config});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const base='http://127.0.0.1:'+server.address().port;
  const admin={'origin':origin,'x-jacare-request':'1','content-type':'application/json'};
  const post=(path,body,headers={})=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
  const login=await post('/api/login',{username:'admin',password},admin);
  admin.cookie=login.headers.get('set-cookie').split(';')[0];
  const get=(path,headers=admin)=>fetch(base+path,{headers});
  await fn({post,get,admin});
 }finally{await new Promise(r=>server.close(r));}
}
test('HTTP: puente apagado por defecto y separado de las sesiones de navegador',async()=>{
 const path='/api/internal/hq-local',poll={action:'poll',healthy:true};
 await http({},async({post})=>{assert.equal((await post(path,poll)).status,404);});
 await http({hqBridgeTokenHash:tokenHash},async({post,get,admin})=>{
  assert.equal((await post(path,poll)).status,401);
  assert.equal((await post(path,poll,admin)).status,403);
  assert.equal((await post(path,poll,{authorization:'Bearer '+token})).status,200);
  assert.equal((await get('/api/hq',{})).status,401);
  assert.equal((await (await get('/api/hq')).json()).localBridgeReady,true);
 });
});

test('Telegram simulado: solo dueño en chat privado puede decidir y no se aplica dos veces',async()=>{
 const sent=[],owner='90001',secret='telegram-ficticio-secreto-2026';
 await http({telegramToken:'ficticio',telegramSecret:secret,telegramOwnerId:owner,hqTelegramFetch:async(url,request)=>{
  sent.push({type:url.split('/').at(-1),details:JSON.parse(request.body)});
  return new Response(JSON.stringify({ok:true}),{status:200});
 }},async({post,get,admin})=>{
  const created=await post('/api/hq',{action:'create',title:'Prueba de aprobación sin efectos comerciales',agent:'Atlas',mode:'rules',approval:true},admin);
  assert.equal(created.status,200);const {id}=await created.json();
  const cb=(uid,chatType,key='a')=>({callback_query:{id:'fake-callback',from:{id:uid},message:{message_id:1,chat:{type:chatType,id:uid}},data:'hq:'+key+':'+id}});
  const hook=(body,key=secret)=>post('/api/telegram/webhook',body,{'x-telegram-bot-api-secret-token':key});
  const state=async()=>(await (await get('/api/hq')).json()).jobs.find(j=>j.id===id);
  assert.equal((await hook(cb(owner,'private'),'wrong')).status,401);
  assert.equal((await hook(cb('90002','private'))).status,200);
  assert.equal((await hook(cb(owner,'group'))).status,200);
  assert.equal((await state()).status,'wait');assert.equal(sent.length,0);
  assert.equal((await hook(cb(owner,'private'))).status,200);
  const applied=(await state()).decision;
  assert.deepEqual([applied.via,applied.value],['telegram','approve']);
  assert.equal((await hook(cb(owner,'private','d'))).status,200);
  assert.deepEqual((await state()).decision,applied);
  assert.ok(sent.some(x=>x.type==='answerCallbackQuery'));
 });
});
