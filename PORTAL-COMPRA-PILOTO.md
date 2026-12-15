# Compra desde el Portal de servicios

Esta rama agrega una vista previa no transaccional y una prueba de decisiones del futuro bot. No instala un bot que compre, no registra pedidos ni cobros y no accede a saldos reales.

## Activación propuesta

1. El administrador fija el precio de venta, moneda, SKU exacto y proveedor habilitado, margen mínimo y tope por compra y por día.
2. Empezar con un proveedor con compra autorizada por API y un SKU; solamente saldo prepago. Recargas manuales. Si el saldo no alcanza, avisar y dejar el pedido en revisión.
3. Confirmar el cobro desde el banco o proveedor de pagos, con referencia, importe y moneda correctos. Nunca usar una captura como confirmación.
4. Consultar precio, disponibilidad y saldo del SKU antes de autorizar. Reservar el presupuesto bajo bloqueo transaccional y usar una clave de idempotencia por pedido en la compra externa.
5. Si el proveedor no confirma el resultado, detener los reintentos hasta reconciliar el pedido con el proveedor. Registrar pedido, referencia, costo, estado y cualquier diferencia. Entregar solo después de confirmación.

El simulador solo acepta pagos ficticios marcados como tales por los datos de prueba, valida comparaciones en la misma moneda y no tiene llamadas a proveedores. Para activar compras reales falta la fuente de pagos verificada, un método de compra documentado y autorizado por el proveedor, política de límites, reserva transaccional, conciliación y prueba de punta a punta. La vista del vendedor no muestra proveedores, costos mayoristas, credenciales ni saldos.
