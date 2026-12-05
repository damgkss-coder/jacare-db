// Fichas ficticias, nunca se guardan en el catálogo ni afectan inventario.
const sample=[
  ['demo-video-perfil','Video Plus','Streaming','Perfil','30 días','29.00','stock','available'],
  ['demo-video-cuenta','Video Plus','Streaming','Cuenta completa','30 días','79.00','on_request','confirmation_required'],
  ['demo-audio','Audio Pro','Música','Cuenta individual','30 días','24.00','stock','available'],
  ['demo-creativo','Estudio Creativo','Diseño','Cuenta individual','30 días','49.00','on_request','confirmation_required'],
  ['demo-productividad','Oficina Digital','Productividad','Cuenta individual','30 días','39.00','stock','unavailable']
].map(([id,service,category,variant,durationText,price,mode,availability])=>({
  id,service,name:service+' · '+variant,category,variant,durationText,price,mode,availability,currency:'BOB',
  description:'Ejemplo ficticio para probar la tienda. No representa una oferta a la venta.'
}));

export function previewShopCatalog(publicCatalog) {
  const examples=publicCatalog.listings.length===0;
  return {mode:'preview',examples,listings:examples?sample:publicCatalog.listings};
}
