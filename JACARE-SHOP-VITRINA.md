# Vitrina sin precios
`PUBLIC_SHOP_SHOWCASE=true` en combinación con `PUBLIC_SHOP_PREVIEW=true`
y `PUBLIC_SHOP_ENABLED=false` habilita la vitrina de consulta en `/shop`.
No contiene carrito, precios, reserva, ventas, checkout, cobros ni WhatsApp.
No cambia el catálogo de venta o los datos de ningún proveedor. El endpoint
anónimo sirve únicamente nombres canónicos de servicios, categorías y
combinaciones normalizadas y deduplicadas de las ofertas guardadas de
proveedores activos. No publica las observaciones históricas, el stock o costos.
Las ofertas ambiguas o sin identificación editorial quedan en el panel interno.
Las fichas no acreditan venta autorizada, stock ni términos comerciales.

La lista de marcas y categorías se edita en `src/shop-showcase.mjs`. No se
publica el texto íntegro del proveedor. Garantía y renovación son estados
independientes; la falta de información nunca equivale a una negativa. La
fuente de plazos es el dato registrado o una duración inequívoca en la oferta.
Las portadas son SVG y tipografía del sitio, independientes de servicios de
imágenes externos. Para volver a la vista previa anterior, desactivar
`PUBLIC_SHOP_SHOWCASE` y desplegar.
