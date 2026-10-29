import { MemoryStore } from './store.mjs';import { makeServer } from './server.mjs';
if(process.env.NODE_ENV==='production')throw Error('La demo no puede ejecutarse en producción.');
const port=Number(process.env.PORT)||3000;
makeServer(new MemoryStore(),{origin:`http://127.0.0.1:${port}`,password:'jacare-demo-sin-datos',secret:'demo-solo-local-no-usar-en-produccion-0000',demo:true,aiEnabled:false}).listen(port,'127.0.0.1',()=>console.log(`Demo temporal http://127.0.0.1:${port} · clave: jacare-demo-sin-datos · NO registrar datos reales.`));
