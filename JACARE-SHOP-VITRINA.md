# Vitrina de consulta
`PUBLIC_SHOP_SHOWCASE=true` en combinación con `PUBLIC_SHOP_PREVIEW=true`
y `PUBLIC_SHOP_ENABLED=false` habilita la vitrina de consulta en `/shop`.
No contiene carrito, reserva, ventas, checkout, cobros ni WhatsApp.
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

## Precios de la vitrina

Los precios de venta en bolivianos salen exclusivamente de `src/shop-sale-prices.mjs`.
No se calculan con los precios del distribuidor y no habilitan pedidos ni pagos.
Los servicios y las variantes sin un monto editorial conservan la opción «Consultar».
El catálogo combina los productos registrados e identificables con fichas editoriales
de los servicios encontrados fuera del registro automático. No se vuelcan nombres crudos.
Las dos fichas APK son referencias de aplicaciones de terceros, sin enlaces de descarga
y sin presentarlas como cuentas oficiales.
