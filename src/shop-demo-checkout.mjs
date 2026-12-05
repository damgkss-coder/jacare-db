import {randomUUID} from 'node:crypto';
import {MemoryStore,today} from './store.mjs';
import {validDate} from './inventory.mjs';
import {publicShopCatalog} from './shop.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const receipt=({id,name,price,currency,status,delivery})=>({id,name,price,currency,status,
  ...(delivery?{delivery,registered:true}:{})});

export function createDemoCheckout(store,{businessDate=today}={}){
  if(!(store instanceof MemoryStore)||process.env.NODE_ENV==='production')
    throw Error('La prueba de pedidos exige una base temporal y no se ejecuta en producción.');
  const available=(state,id,date)=>{
    const entry=state.shop?.listings?.find(item=>item.id===id&&item.published===true&&item.mode==='stock');
    const batchIds=new Set(Array.isArray(entry?.inventoryIds)?entry.inventoryIds:[]);
    for(const batch of state.inventory||[]){
      if(!batchIds.has(batch?.id)||batch.cancelled||!validDate(batch.purchasedAt)||!validDate(batch.expiresAt)||
          date<batch.purchasedAt||date>batch.expiresAt||!Array.isArray(batch.slots))continue;
      const slot=batch.slots.find(x=>x&&!x.saleId&&!x.reserved);
      if(slot)return slot;
    }
    return null;
  };
  return {
    order({productId,requestId}={}){
      if(typeof productId!=='string'||!uuid.test(String(requestId)))throw Error('Solicitud de pedido ficticio inválida.');
      return store.change('shop-demo:order',null,s=>{
        const demo=s.shop.demo??={orders:[],sales:[]};
        const prior=demo.orders.find(x=>x.requestId===requestId);
        if(prior){
          if(prior.productId!==productId)throw Error('La solicitud ya pertenece a otro producto.');
          return receipt(prior);
        }
        if(demo.orders.length>=250)throw Error('Se alcanzó el límite temporal de la demo.');
        const date=businessDate();
        const product=publicShopCatalog({listings:s.shop.listings,inventory:s.inventory},date).listings.find(x=>x.id===productId);
        if(!product||product.mode!=='stock'||product.availability!=='available')
          throw Error('La demo solo acepta productos con stock propio disponible.');
        const order={id:randomUUID(),requestId,productId,name:product.name,price:product.price,currency:product.currency,status:'pending_payment'};
        demo.orders.push(order);return receipt(order);
      });
    },
    pay({orderId}={}){
      if(!uuid.test(String(orderId)))throw Error('Identificador de prueba inválido.');
      // Esta ruta es el simulador, no una pasarela ni un aviso válido de pago real.
      return store.change('shop-demo:pay',null,s=>{
        const demo=s.shop?.demo,order=demo?.orders.find(x=>x.id===orderId);
        if(!order)throw Error('Pedido de prueba no disponible.');
        if(order.status!=='pending_payment')return receipt(order);
        const slot=available(s,order.productId,businessDate());
        if(!slot){order.status='stock_unavailable';return receipt(order);}
        // El registro y la asignación del último cupo se hacen en la misma operación de memoria.
        slot.saleId=order.id;
        order.delivery='DEMO-'+order.id.slice(0,8).toUpperCase();
        order.status='delivered';
        demo.sales.push({orderId:order.id,productId:order.productId,price:order.price,currency:order.currency});
        return receipt(order);
      });
    }
  };
}
