// Referencia pública de compra P2P. No usa claves ni ejecuta órdenes.
export const BINANCE_URL='https://www.binance.com/bapi/c2c/v1/public/c2c/agent/quote-price?fiat=BOB&asset=USDT&tradeType=BUY';
export function parseQuote(body){
 const d=body?.data,n=Number(d?.price);
 if(body?.success!==true||d?.asset!=='USDT'||d?.fiat!=='BOB'||!Number.isFinite(n)||n<=0||n>100000)throw Error('Cotización Binance no válida.');
 return n.toFixed(6);
}
export function createQuoteService(fetcher=fetch){
 let latest=null,next=0,pending=null,error='';
 return async function quote(){
  if(Date.now()>=next&&!pending){
   next=Date.now()+60000;
   pending=(async()=>{try{
    const r=await fetcher(BINANCE_URL,{signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw Error('Binance no disponible.');
    latest={rate:parseQuote(await r.json()),checkedAt:new Date().toISOString()};
    error='';
   }catch{error='No se pudo actualizar desde Binance. No se usa otra fuente.';}finally{pending=null;}})();
  }
  if(pending)await pending;
  return {...latest,source:'Binance P2P',side:'BUY',url:'https://p2p.binance.com/en/trade/all-payments/USDT?fiat=BOB',stale:!!error||!latest,error};
 };
}
