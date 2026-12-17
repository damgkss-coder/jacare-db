import test from 'node:test';
import assert from 'node:assert/strict';
import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';

test('el panel se llama Jacare Central y la tienda conserva Jacare Shop', async t=>{
  const config={origin:'http://127.0.0.1',secret:'jacare-marca-prueba-una-clave-de-test',password:'contraseña-fixture',shopPreview:true,shopShowcase:true};
  const server=makeServer(new MemoryStore(),config);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  config.origin += ':'+server.address().port;
  const fetchText = async path=>{
    const response=await fetch(config.origin+path);
    assert.equal(response.status,200);
    return response.text();
  };
  const [panel,app,shop,logo]=await Promise.all(['/','/app.js','/shop','/jacare-central.svg'].map(fetchText));
  assert.match(panel,/rel="icon" href="\/jacare-central.svg"/);
  assert.match(logo,/<svg[\s\S]*Jacaré Central/);
  assert.doesNotMatch(shop,/jacare-central.svg/);
  assert.match(panel,/<title>Jacare Central · Panel administrativo<\/title>/);
  assert.match(app,/JACARÉ CENTRAL<small>PANEL ADMINISTRATIVO/);
  assert.match(shop,/<title>JACARE SHOP/);
  assert.doesNotMatch(shop,/Jacare Central/i);
});
