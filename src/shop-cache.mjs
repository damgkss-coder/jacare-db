// Una sola proyección pública en memoria. No cachear errores ni confirmaciones.
export function cachePublicCatalog(load,{ttl=0,now=Date.now}={}) {
  const window=Math.min(60_000,Math.max(0,Number(ttl)||0));
  if(!window)return load;
  let cached,pending;
  return async()=>{
    if(cached&&cached.until>now())return cached.value;
    if(!pending){
      // Mide desde el inicio para no añadir la latencia de la consulta al TTL.
      const until=now()+window;
      pending=Promise.resolve().then(load).then(value=>{
        cached={value,until};return value;
      }).finally(()=>{pending=null;});
    }
    return pending;
  };
}
