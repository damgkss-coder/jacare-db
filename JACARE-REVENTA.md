# Mis ventas y Revendedores en Jacaré Central

**Vendedor:** abre **Mis ventas → Registrar venta** después de cobrar. Elige un cliente guardado o escribe nombre y WhatsApp; agrega fecha, producto, tipo de servicio, costo y cobro en bolivianos. La duración sugiere el vencimiento sin reemplazar una fecha que se haya escrito. El correo y contraseña que se pueden guardar son únicamente los de la cuenta del servicio entregado, no los del cliente.

En **Mis ventas** figuran las ventas registradas, incluido el historial del formulario anterior, con cobro, costo, margen, fecha, vencimiento y contacto cuando existen. No se muestra distribuidor, estados de pago, cuentas asignadas ni botones de confirmación. La contraseña no se incluye en el listado y solo la pueden mostrar el vendedor titular y administración. **Asesoría financiera** resume las ventas del nuevo formulario sin mostrar saldos.

**Administración:** abre **Ventas → Revendedores**. Con **Origen y precios**, selecciona el distribuidor real, registra tu costo interno y lo que le cobraste al vendedor. Su precio al cliente y el costo que declaró quedan visibles por separado; tus valores no cambian su registro. Si no ingresas tu precio, el margen que se muestra se calcula según el costo declarado. Una venta manual sin proveedor identificado aparece como «Sin registrar» hasta que administración lo añada. Los datos del distribuidor y el costo interno no se comparten con el vendedor ni con Shop.

El registro no mueve saldos, no cobra, no envía credenciales ni toca inventario. Los registros históricos y las asignaciones no vendidas se conservan en la base; estas últimas no figuran como ventas. El respaldo completo es el de PostgreSQL.

## Probar Central y un revendedor en el mismo navegador

Para iniciar con otro usuario sin cerrar Central, abre el [ingreso en una pestaña nueva](https://jacare-db.onrender.com/?otra-cuenta=1). Inicia sesión con el usuario de vendedor en esa pestaña. El rol se comprueba en el servidor; una pestaña antigua con una sesión distinta te pedirá volver a entrar antes de guardar. **Salir** cierra la sesión de la cuenta de esa pestaña sin cerrar la otra cuenta. Para entregar un equipo a otra persona, usa perfiles de navegador separados: las pestañas no reemplazan esa separación.

## Costo en moneda original y saldo del distribuidor

En **Origen y precios**, puedes guardar el costo en Bs, USD o USDT. En moneda extranjera, indica la tasa aplicada a esa compra y verifica el importe resultante en Bs antes de guardar. Se conserva la moneda, el importe, la tasa y el equivalente; cambiar después la tasa comercial no recalcula las ventas. Lo cobrado al revendedor sigue en Bs.

En una venta nueva, al guardar el origen y costo aparece el descuento en el saldo propio del distribuidor en Capital. Elige **Ya está descontado en Capital** si el movimiento ya se registró, o **No descontar por ahora** si no corresponde. Las ventas anteriores no se descuentan por defecto. Si la moneda del proveedor difiere de la billetera, informa el monto real que salió de esa billetera. Una compra contabilizada queda bloqueada contra descuentos duplicados; esto no hace pagos externos.
