# Reventa en Jacaré Central

1. En Central, abre **Reventa → Asignar / registrar** y elige un revendedor activo. Indica producto, fecha e importe acordado para Central. El costo del proveedor es privado y se puede completar al confirmar el pago.
2. Si la cuenta todavía no se ha vendido, deja el cobro al cliente en blanco. En **Mi reventa**, el revendedor verá la asignación y podrá registrar cobro y fecha. Si ya vendió una cuenta y no recibió una asignación, puede reportar la venta. No debe crear un segundo registro si la asignación ya figura.
3. Para cerrar la venta, en Central pulsa **Confirmar pago** solo cuando hayas recibido el dinero. El revendedor verá el mismo estado.

Por ejemplo, con costo Bs28, acuerdo Bs30 y cobro al cliente Bs40: Central tiene margen bruto Bs2 y el revendedor Bs10. El margen de Central no se puede calcular si falta el costo. El precio público de Jacaré Shop no interviene.

**Alcance:** registro y confirmación manual de pagos, sin cobro externo, saldo, movimiento de inventario, asignación de credenciales, ni incorporación al registro contable de Ventas o asesoría financiera. Usa un nombre de producto, no claves de cuentas. Las ventas históricas de otros módulos no se vuelven a copiar.

## Prueba antes de publicar

En una instancia aislada, entra como administrador, asigna un Spotify de prueba (30 Bs, costo 28 Bs), luego entra como revendedor, registra 40 Bs y verifica que no veas el costo de Central. Vuelve al administrador, confirma el pago y revisa que ambos usuarios vean el mismo estado. Prueba con un segundo revendedor para verificar que no pueda consultar la operación.
