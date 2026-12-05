# JACARE SHOP: primera vista de catálogo

`node src/shop-demo.mjs` abre una vista completamente local y temporal con dos productos ficticios en `http://127.0.0.1:3000/shop`. Si el puerto está ocupado, usa `PORT=3001 node src/shop-demo.mjs`. No utiliza una base de datos, claves de proveedores ni servicios externos.

## Límite de este incremento

- Rutas separadas en el mismo dominio: `/shop` y el catálogo de solo lectura `GET /api/shop/catalog`. El panel de administración sigue en `/`. Producción se mantiene **desactivada por defecto**: no cambiar `PUBLIC_SHOP_ENABLED` para esta revisión.
- Catálogo adaptable con búsqueda, categoría, modalidad y detalles; la selección es temporal y no modifica el servidor. Sin cuentas de clientes, pedidos, pagos, reservas, entrega ni compras automáticas.
- Solo acepta listados aprobados explícitamente mediante `shop.listings[].published === true`. No transforma ofertas de proveedores en productos para clientes y no incluye costes de adquisición, identificadores de proveedores ni datos de clientes.
- Un listado de stock propio solo se presenta disponible si tiene un lote enlazado y al menos un perfil no vendido ni reservado, vigente según la fecha en Bolivia. Un producto bajo pedido siempre requiere confirmar disponibilidad, incluso si el proveedor informó stock antes.
- Esta versión no incluye un editor de listados: la demo usa fixtures y no hay que cargar datos reales. Antes de abrir la tienda, falta un catálogo administrable, revisión de términos y flujo de pedidos con reserva transaccional, verificación del pago y aprobación de compras a proveedores.

## Prueba de un pedido completo (solo demo)

En la misma demo local, añade **Video Plus** a la selección, pulsa **Crear pedido de prueba** y luego **Confirmar pago simulado**. Debe aparecer un comprobante con prefijo DEMO, una venta ficticia y el agotamiento del único cupo disponible. Si el aviso se repite, no se registra otra venta. Si dos pedidos esperan el último cupo, solo el primero que confirma lo recibe. La modalidad bajo pedido no participa en esta prueba.

No se usa un proveedor de pagos, código de acceso real, base persistente, wallet, Telegram ni Render. Las rutas de simulación no se habilitan en el arranque de producción. La selección en la vista pública normal sigue siendo una lista sin cobros ni reservas.
