# Ventas de revendedores en Jacaré Central

1. Como administrador, entra en **Ventas → Ventas de revendedores → Asignar cuenta**. También puedes abrir **Cuentas** y pulsar **Asignar a revendedor** en la ficha exacta. Elige un revendedor activo y fija su **Precio adquirido** en Bs. El costo de compra de la ficha, cuando lo haya, se guarda de forma privada para calcular tu margen.
2. El revendedor abre **Mis ventas → Cuentas asignadas**. Cuando cobra al cliente, registra el **Precio vendido** y la fecha. No puede cambiar el precio acordado con Central.
3. Cuando recibas ese importe acordado, abre el mismo registro en Central y pulsa **Confirmar pago**. El revendedor verá que fue confirmado.

Ejemplo: con costo Bs25, precio adquirido Bs27 y precio vendido Bs40, el margen bruto de Central es Bs2 y el del revendedor Bs13. El precio al público de Jacaré Shop es independiente. Si cambias el costo en la ficha después, no se altera el costo ya registrado en esa venta.

Confirmar aquí no ejecuta cobros ni mueve caja. Vincular la ficha no entrega credenciales ni cambia su titular. Los registros de Reventa anteriores siguen disponibles; no se copian a la caja ni al historial habitual. Para respaldar este historial, usa el respaldo completo de PostgreSQL, no el exportador JSON parcial.

## Prueba antes de publicar

En una instancia aislada, asigna una ficha de prueba con costo Bs25 y precio adquirido Bs27. Entra con otro rol, registra que el precio vendido fue Bs40 y confirma el pago desde administración. Ambos deben ver el estado confirmado; solo el administrador ve el costo de la ficha. Intenta asignar otra vez esa misma ficha y comprueba que no se duplica.
