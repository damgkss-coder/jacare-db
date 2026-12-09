# De vitrina a venta automatizada

## Qué replica el flujo

La [API comercial de StreamZone](https://streamzone.app/developers) separa la lectura de catálogo de la compra mayorista. El catálogo devuelve opciones, precio y disponibilidad; la compra descuenta de la billetera y entrega el acceso. Sus avisos de precio o stock sirven para refrescar el catálogo. No confirman el pago del cliente de Jacare.

En Jacare ya están la vitrina con precios y la consulta de solo lectura de StreamZone. El webhook recibió el ping de conexión. Eso no prueba que una compra pueda ejecutarse ni que exista una pasarela que confirme dinero entrante.

| Paso | Implementación para Jacare |
| --- | --- |
| Producto | Publicar solo fichas autorizadas y vincular cada modalidad a un lote propio o a un SKU específico. El costo mayorista y las credenciales se quedan en el servidor. |
| Pedido | Fijar importe, moneda y fecha de vencimiento de la cotización en el servidor. Reservar inventario propio de forma transaccional; para stock externo, verificar fit, precio y disponibilidad sin presentar una reserva del proveedor como garantizada. |
| Pago | Generar un QR único por pedido cuando la pasarela admita verificación de servidor. Verificar la autenticidad del aviso o consultar el estado en la API bancaria. Comparar importe, moneda, referencia y estado; una captura no confirma abono. |
| Compra | Solo después de pago verificado, volver a consultar el SKU. Si supera el costo máximo aprobado o no hay stock, pasar a revisión. Usar una clave de idempotencia por pedido. Ante un tiempo de espera, reconciliar el pedido con el proveedor antes de reintentar; no comprar otra variante. |
| Entrega | Entregar tras confirmar la compra o asignar un cupo propio. Registrar el resultado una sola vez y ofrecer acceso seguro al comprador. No poner credenciales en registros, notificaciones ni JSON público. |
| Excepciones | Mantener separado «pago confirmado» de «entrega confirmada». Si el proveedor falla después del abono, derivar a revisión con opción de resolución o devolución, sin cobrar de nuevo ni informar una entrega inexistente. |

## Prueba aislada

`PORT=3000 node src/shop-demo.mjs` arranca el sitio local en `http://127.0.0.1:3000/shop`. Añadir **Estudio Creativo**, crear el pedido y confirmar el **pago simulado**. El proveedor ficticio asigna el único cupo, entrega un código DEMO y la ficha cambia a no disponible. Repetir la confirmación no genera otra venta.

La interfaz de pruebas está pensada para quien compra para su uso: un plan, duración, total en bolivianos y tres pasos visibles (elegir, pagar, recibir). No muestra costos, margen, operadores, wallet mayorista ni registro de revendedor. El canal y los datos mínimos para entregar se definirán al activar el piloto; la demo no recopila datos personales. Un portal para distribuidores queda para otra etapa.

Las pruebas también comprueban el último cupo con pedidos concurrentes, costo cambiado, proveedor pendiente y cotización vencida. Solo se usa memoria temporal. No se utiliza la clave de StreamZone, no se consulta o reserva inventario real, no se envían mensajes y no se llama a ningún banco. Las rutas simuladas permanecen fuera de producción.

## Puerta de salida a operación real

Primero habilitar una pasarela con entorno de pruebas y confirmación verificable por pedido. Después probar un único producto autorizado, con control de stock y límite de costo, conciliación y revisión manual si algo falla. Mantener compras, notificaciones y checkout real cerrados hasta verificar el ciclo completo y contar con autorización de producción y límites de gasto. La clave que se compartió por chat debe rotarse antes de usarla para operaciones de compra.
