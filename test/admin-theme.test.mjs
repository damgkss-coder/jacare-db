import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {parseHTML} from 'linkedom';
import {MemoryStore} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';

test('la entrada administrativa sirve el tema adaptable de marca sin cambiar la tienda pública', async t => {
  const server=makeServer(new MemoryStore(),{origin:'http://localhost',password:'solo-prueba-de-tema',secret:'solo-prueba-local-sin-produccion-0000',demo:true,aiEnabled:false});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;

  const html=await fetch(base);
  assert.equal(html.status,200);
  const {document}=parseHTML(await html.text());
  assert.ok(document.querySelector('#app'));
  assert.ok(document.querySelector('link[rel="stylesheet"][href="/style.css"]'));
  const css=await fetch(base+'/style.css');
  assert.equal(css.status,200);
  assert.match(css.headers.get('content-type'),/^text\/css/);
  const source=await css.text();
  for(const [variable,hex] of [['base','04080b'],['green','1bfa8f'],['violet','8a25d9'],['lilac','cda2ff']]){
    assert.match(source,new RegExp('--logo-'+variable+':\\s*#'+hex+';','i'));
  }
  assert.match(source,/@media\s*\(min-width:\s*1120px\)/);
  assert.match(source,/@media\s*\(max-width:\s*650px\)/);
  assert.match(source,/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(source,/:focus-visible/);
  assert.match(source,/@media\s+print/);
  assert.equal((await fetch(base+'/shop')).status,404);
});
