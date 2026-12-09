import {MemoryStore, today} from './store.mjs';
import {makeServer} from './server.mjs';
import {createDemoCheckout} from './shop-demo-checkout.mjs';
if(process.env.NODE_ENV==='production')throw Error('La demo no se ejecuta en producción.');
const store=new MemoryStore(),port=Number(process.env.PORT)||3000,origin='http://127.0.0.1:'+port;
store.state.shop={listings:[
  {id:'demo-video',name:'Video Plus',category:'Entretenimiento',variant:'Perfil · 30 días',
    description:'Producto ficticio para verificar el diseño del catálogo. No se vende.',price:'49.00',currency:'BOB',
    mode:'stock',published:true,inventoryIds:['demo-batch']},
  {id:'demo-edicion',name:'Estudio Creativo',category:'Herramientas',variant:'Cuenta individual · 1 mes',
    description:'Proveedor simulado. Prueba el flujo automático sin cobros ni pedidos externos.',price:'69.00',currency:'BOB',
    mode:'on_request',published:true,demoSupplierSku:'ficticio-creativo'}
]};
store.state.shop.demoSupplier=[{id:'ficticio-creativo',stock:1,costCents:3900}];
store.state.inventory=[{id:'demo-batch',purchasedAt:today(),expiresAt:today(),slots:[{saleId:null}]}];
makeServer(store,{origin,password:'jacare-demo-sin-datos',secret:'demo-solo-local-no-usar-en-produccion-0000',shopEnabled:true,demo:true,shopDemoCheckout:createDemoCheckout(store)})
  .listen(port,'127.0.0.1',()=>console.log('Catálogo ficticio local: '+origin+'/shop'));
