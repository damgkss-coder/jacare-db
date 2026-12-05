# JACARE SHOP: catálogo real y control de proveedores

## Qué integra este cambio

- La ruta pública `/shop` usa la identidad cyberpunk aprobada y lee `GET /api/shop/catalog` del mismo backend de JACARE STORE. En esta versión se puede consultar y armar una selección local, pero no se crean pedidos reales ni se habilitan pagos.
- **Distribuidores → Catálogo de JACARE SHOP** permite guardar fichas en borrador, vincular un lote propio o una oferta de proveedor, asignar un precio de venta distinto del costo y marcar cada ficha para publicación. Si la tienda sigue desactivada, ninguna ficha queda pública.
- Se pueden seleccionar las integraciones API ya guardadas para sincronizar un distribuidor concreto. Luego, **Preparar borradores desde API** conserva identificadores y crea fichas no publicadas sin inventar variantes, garantías o precio de venta. Las ofertas ya importadas también sirven de origen. Confirma la identidad del proveedor antes de vincular nombres parecidos.
- El inventario propio solo cuenta unidades vigentes, no reservadas y no vendidas. Una observación del proveedor no se suma al inventario: si es positiva sigue siendo «Bajo pedido · por confirmar»; si es reciente y marca cero, aparece no disponible. La marca se basa en la última sincronización registrada, no en una consulta continua a la API.
- Ni claves, ni costos, ni notas de adquisición, ni datos de clientes pasan a la respuesta pública. Se conserva el esquema de PostgreSQL; los respaldos antiguos sin catálogo siguen siendo válidos. No se tocan saldos ni las reglas de pago.

## Antes de abrir el catálogo público

1. Revisar los PRs en su orden de dependencia. Probar en una instancia con base de pruebas distinta a producción y confirmar el SHA activo y el auto-deploy del servicio Render real.
2. Dentro de Distribuidores, asociar cada una de las siete APIs ya configuradas a su proveedor real. Si el nombre es parecido o el proveedor no existe, verificar y crear la ficha correcta primero. Los proveedores sin API verificable pueden seguir con revisión manual; no tienen stock automatizado.
3. Sincronizar primero un piloto y generar borradores. Revisar derechos de reventa, modalidades, vigencia, garantía y precio final. La referencia de cambio protegida permite calcular el precio fuera de esta vista pública, pero no se publica costo ni se infiere margen.
4. Acordar una primera selección de fichas con precio final. Solo con autorización para el cambio de producción, desplegar la versión revisada y habilitar `PUBLIC_SHOP_ENABLED=true` en el servicio Render existente. Verificar el catálogo como visitante y comprobar que el panel siga requiriendo inicio de sesión.
5. Para retirar temporalmente la tienda sin borrar fichas, deshabilitar `PUBLIC_SHOP_ENABLED` tras la aprobación correspondiente. Nunca conectar el botón de pago simulado con dinero o stock reales.

## Vista pública para probar

`PUBLIC_SHOP_PREVIEW=true` abre `/shop` en modo de prueba sin cambiar
`PUBLIC_SHOP_ENABLED`. Muestra el catálogo apto para publicación; si no hay
fichas publicadas, muestra ejemplos rotulados como ficticios. Nunca convierte
borradores en fichas públicas. La vista solicita no indexación. Checkout,
referencia y seguimiento son simulados y temporales en la pestaña: no piden
datos personales, no escriben en PostgreSQL ni llaman a bancos o proveedores.
Para cerrarla, desactivar `PUBLIC_SHOP_PREVIEW` y aplicar la configuración.
