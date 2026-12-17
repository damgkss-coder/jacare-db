import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';

const adminPassword='admin-ficticio-de-prueba-12345',sellerPassword='patrick-ficticio-de-prueba-12345';
async function boot(){
  const reserve=http.createServer();
  await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));
  const {port}=reserve.address(),origin='http://127.0.0.1:'+port;
  const store=new MemoryStore();
  const server=makeServer(store,{
    origin,password:adminPassword,secret:'sesion-ficticia-para-pruebas-con-32-caracteres',hqWorker:false,
  });
  await new Promise(resolve=>reserve.close(resolve));
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  function browser(){
    // Un navegador, una sola jar: cada pestaña envía todas las cookies del mismo origen.
    const jar=new Map();
    async function call(url,{session,actor,body,headers={}}={}){
      const response=await fetch(origin+'/api/'+url,{
        method:body===undefined?'GET':'POST',
        headers:{Origin:origin,'Content-Type':'application/json','X-Jacare-Request':'1',
          Cookie:[...jar].map(([key,value])=>key+'='+value).join('; '),
          ...(session!==undefined?{'X-Jacare-Session':session}:{}),
          ...(actor!==undefined?{'X-Jacare-Actor':actor}:{}),...headers},
        ...(body!==undefined?{body:JSON.stringify(body)}:{}),
      });
      const issued=response.headers.getSetCookie().map(cookie=>{
        const [pair,...attributes]=cookie.split(/;\s*/);
        const pos=pair.indexOf('='),name=pair.slice(0,pos),value=pair.slice(pos+1);
        if(attributes.includes('Max-Age=0'))jar.delete(name);
        else jar.set(name,value);
        return {name,attributes};
      });
      return {status:response.status,data:await response.json(),issued};
    }
    const login=(username,password,scoped=false)=>call('login',{body:{username,password},...(scoped?{session:'login'}:{})});
    return {call,login,names:()=>[...jar.keys()].sort()};
  }
  return {browser,close:()=>new Promise(resolve=>server.close(resolve))};
}
async function addSeller(browser,options){
  const create=await browser.call('users/save',{...options,body:{username:'patrick',name:'Patrick',password:sellerPassword}});
  assert.equal(create.status,200);return create.data.id;
}
const scopeName=id=>'jacare_session_'+id;

test('Central y Patrick conservan sus propias sesiones simultáneas en un navegador',async()=>{
  const app=await boot();
  try{
    const browser=app.browser();
    const root=await browser.login('admin',adminPassword,true);
    assert.equal(root.status,200);assert.equal(root.data.user.id,'admin');
    assert.deepEqual(root.issued.map(x=>x.name),[scopeName('admin')]);
    assert.ok(root.issued[0].attributes.includes('HttpOnly'));
    assert.ok(root.issued[0].attributes.includes('SameSite=Strict'));
    assert.ok(root.issued[0].attributes.includes('Path=/'));
    const id=await addSeller(browser,{session:'admin',actor:'admin'});
    const seller=await browser.login('patrick',sellerPassword,true);
    assert.equal(seller.status,200);assert.equal(seller.data.user.id,id);
    assert.deepEqual(seller.issued.map(x=>x.name),[scopeName(id)]);
    assert.deepEqual(browser.names(),[scopeName(id),scopeName('admin')].sort());
    const [central,patrick]=await Promise.all([
      browser.call('state',{session:'admin',actor:'admin'}),
      browser.call('state',{session:id,actor:id}),
    ]);
    assert.equal(central.status,200);assert.equal(central.data.me.role,'admin');
    assert.equal(patrick.status,200);assert.equal(patrick.data.me.role,'seller');
    assert.equal((await browser.call('state')).status,401,'una cookie vinculada no habilita un selector ausente');
    assert.equal((await browser.call('state',{session:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'})).status,401);
    assert.equal((await browser.call('users',{session:id})).status,403);
    assert.equal((await browser.call('hq',{session:id})).status,403);
    assert.equal((await browser.call('state',{session:id,actor:'admin'})).status,409);
    const denied=await browser.call('users/active',{session:id,actor:'admin',body:{id,active:false}});
    assert.equal(denied.status,409);assert.equal(denied.data.code,'session_changed');
    assert.equal((await browser.call('users/active',{session:'admin',body:{id,active:false},
      headers:{Origin:'https://otro.example'}})).status,403);
    assert.equal((await browser.call('state',{session:id,actor:id})).status,200);
    const logout=await browser.call('logout',{session:id,actor:id,body:{}});
    assert.equal(logout.status,200);assert.deepEqual(logout.issued.map(x=>x.name),[scopeName(id)]);
    assert.deepEqual(browser.names(),[scopeName('admin')]);
    assert.equal((await browser.call('state',{session:id})).status,401);
    assert.equal((await browser.call('state',{session:'admin'})).status,200);
  }finally{await app.close();}
});

test('Legacy sigue compatible; HQ solo vuelve a su sesión admin anterior, no a la del vendedor',async()=>{
  const app=await boot();
  try{
    const browser=app.browser();
    const original=await browser.login('admin',adminPassword);
    assert.equal(original.status,200);assert.deepEqual(original.issued.map(x=>x.name),['jacare_session']);
    const id=await addSeller(browser,{});
    assert.equal((await browser.call('hq')).status,200);
    assert.equal((await browser.call('hq',{session:'admin',actor:'admin'})).status,200);
    assert.equal((await browser.call('state',{session:'admin'})).status,401,'solo HQ permite el administrador legacy');
    assert.equal((await browser.call('hq',{session:id})).status,401,'un selector de otra cuenta jamás cae a legacy');
    assert.equal((await browser.login('patrick',sellerPassword,true)).status,200);
    assert.deepEqual(browser.names(),['jacare_session',scopeName(id)].sort());
    assert.equal((await browser.call('state',{actor:id})).status,409,'una pestaña legacy detecta otro actor');
    assert.equal((await browser.call('hq',{session:'admin'})).status,200);
    assert.equal((await browser.login('patrick',sellerPassword)).status,200);
    assert.equal((await browser.call('hq',{session:'admin'})).status,401);
    assert.equal((await browser.call('hq')).status,403);
    assert.equal((await browser.login('admin',adminPassword,true)).status,200);
    assert.equal((await browser.call('hq',{session:'admin',actor:'admin'})).status,200);
    const logout=await browser.call('logout',{actor:id,body:{}});
    assert.equal(logout.status,200);
    assert.deepEqual(logout.issued.map(x=>x.name),['jacare_session']);
    assert.equal((await browser.call('state')).status,401);
    assert.equal((await browser.call('state',{session:id})).status,200);
    assert.equal((await browser.call('state',{session:'admin'})).status,200);
  }finally{await app.close();}
});

test('Cerrar una cuenta independiente quita la sesión legacy solo cuando es de la misma cuenta',async()=>{
  const app=await boot();
  try{
    const browser=app.browser();
    await browser.login('admin',adminPassword);
    const id=await addSeller(browser,{});
    await browser.login('patrick',sellerPassword,true);
    await browser.login('admin',adminPassword,true);
    const logout=await browser.call('logout',{session:'admin',actor:'admin',body:{}});
    assert.equal(logout.status,200);
    assert.deepEqual(logout.issued.map(x=>x.name).sort(),['jacare_session',scopeName('admin')].sort());
    assert.equal((await browser.call('hq',{session:'admin'})).status,401,'HQ no revive una sesión cerrada');
    assert.equal((await browser.call('state',{session:id})).status,200);
    await browser.login('patrick',sellerPassword);
    await browser.login('admin',adminPassword,true);
    const otherLogout=await browser.call('logout',{session:'admin',actor:'admin',body:{}});
    assert.deepEqual(otherLogout.issued.map(x=>x.name),[scopeName('admin')]);
    assert.equal((await browser.call('state')).data.me.id,id,'la sesión legacy del vendedor sigue activa');
  }finally{await app.close();}
});
