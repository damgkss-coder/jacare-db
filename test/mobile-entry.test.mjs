import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';

test('Central móvil comparte el servidor, no altera el ingreso web y no almacena datos privados en caché', async t=>{
 const config={origin:'http://127.0.0.1',password:'mobile-fixture-password-001',secret:'mobile-fixture-secret-only-0000000000000',demo:true,aiEnabled:false};
 const server=makeServer(new MemoryStore(),config);
 server.listen(0,'127.0.0.1'); await once(server,'listening');
 t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port; config.origin=base;
 const normal=await (await fetch(base+'/')).text();
 assert.doesNotMatch(normal,/appearance\.js|central\.webmanifest|mobile\.css/);
 const response=await fetch(base+'/mobile');
 assert.equal(response.status,200); assert.equal(response.headers.get('cache-control'),'no-store');
 const mobile=await response.text();
 assert.match(mobile,/appearance\.js/);assert.match(mobile,/central\.webmanifest/);
 assert.match(mobile,/mobile\.css/);assert.match(mobile,/viewport-fit=cover/);
 const manifest=await (await fetch(base+'/central.webmanifest')).json();
 assert.equal(manifest.start_url,'/mobile');assert.equal(manifest.id,'/mobile');assert.equal(manifest.display,'standalone');
 for(const icon of manifest.icons){const r=await fetch(base+icon.src);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png')}
 const appearance=await (await fetch(base+'/appearance.js')).text();
 assert.match(appearance,/prefers-color-scheme: dark/);
 assert.match(appearance,/jacare\.appearance\.v1/);
 assert.doesNotMatch(appearance,/\/api\/|fetch\(|serviceWorker|sessionStorage/);
 const unauthorized=await fetch(base+'/api/state');assert.equal(unauthorized.status,401);
 assert.equal(unauthorized.headers.get('cache-control'),'no-store');
});
