import {randomUUID} from 'node:crypto';
import {MemoryStore,today} from './store.mjs';
import {validDate} from './inventory.mjs';
import {publicShopCatalog} from './shop.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const receipt=({id,name,price,currency,status,delivery})=>({id,name,price,currency,status,
  ...(delivery?{delivery,registered:true}:{})});

const MAX_TTL_MS=10*60*1000;
const productKey=o=>o.demoSupplierSku;
const supplierFixture=(s,key)=>key&&Array.isArray(s.shop?.demoSupplier)?s.shop.demoSupplier.find(p=>p.id===key):null;
const validQty=n=>Number.isSafeInteger(n)&&n>0;
export function createDemoCheckout(store,{businessDate=today,now=Date.now}={}){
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
    project(catalog){
      const s=store.state;
      return {...catalog,listings:catalog.listings.map(p=>{
        const source=s.shop?.listings?.find(item=>item.id===p.id);
        const supplier=supplierFixture(s,source&&productKey(source));
        return supplier&&!validQty(supplier.stock)?{...p,availability:'unavailable'}:p;
      })};
    },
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
        const listing=s.shop?.listings?.find(x=>x.id===productId);
        const supplier=supplierFixture(s,listing&&productKey(listing));
        const fromSupplier=product?.mode==='on_request'&&supplier&&validQty(supplier.stock)&&Number.isInteger(supplier.costCents)&&supplier.costCents>0;
        if(!product||!fromSupplier&&(product.mode!=='stock'||product.availability!=='available'))
          throw Error('En la demo solo se aceptan productos ficticios con stock disponible.');
        const order={id:randomUUID(),requestId,productId,name:product.name,price:product.price,currency:product.currency,status:'pending_payment',
          ...(fromSupplier?{demoSupplierSku:supplier.id,quotedCostCents:supplier.costCents,expiresAt:now()+MAX_TTL_MS}:{})};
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
        if(order.demoSupplierSku){
          const supplier=supplierFixture(s,order.demoSupplierSku);
          if(now()>=order.expiresAt){order.status='quote_expired';return receipt(order);}
          // The demo never calls a payment provider. Recheck the synthetic supplier
          // before the simulated charge, and keep the original retail price.
          if(!supplier||!validQty(supplier.stock)){order.status='stock_unavailable';return receipt(order);}
          if(supplier.costCents!==order.quotedCostCents){order.status='cost_changed';return receipt(order);}
          if(supplier.hold){order.status='supplier_review';return receipt(order);}
          supplier.stock--;
          demo.supplierOrders??=[];
          demo.supplierOrders.push({orderId:order.id,requestId:order.requestId,sku:supplier.id});
        }else{
          const slot=available(s,order.productId,businessDate());
          if(!slot){order.status='stock_unavailable';return receipt(order);}
          // El registro y la asignación del último cupo se hacen en la misma operación de memoria.
          slot.saleId=order.id;
        }
        order.delivery='DEMO-'+order.id.slice(0,8).toUpperCase();
        order.status='delivered';
        demo.sales.push({orderId:order.id,productId:order.productId,price:order.price,currency:order.currency});
        return receipt(order);
      });
    }
  };
}
