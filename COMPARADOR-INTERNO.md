# Comparador interno de Tecno y SkyStreaming

Inicia sesión como administrador y entra en **Distribuidores → Comparar Tecno y Sky**. La vista de comparación se guarda por separado del catálogo comercial y no está disponible en la tienda pública ni a vendedores.

Desde “Importar o actualizar observaciones”, selecciona un JSON privado con esta estructura. Este ejemplo es sintético; no es un precio ni una ficha real:

```json
{"version":1,"offers":[{"supplier":"tecno","sourceId":"sku-ejemplo","product":"Servicio Ejemplo","variant":"Individual con correo asignado","matchKey":"individual-correo-asignado-renovable","duration":1,"unit":"meses","price":2.2,"currency":"USD","description":"Resumen documentado de cómo funciona.","guarantee":"No indicada","availability":"Observado en el listado","seller":"Nombre del vendedor","url":"https://tecnoplataformas.com/producto/ejemplo","observedAt":"2026-12-12","category":"Música"}]}
```

- Usa un `sourceId` estable por oferta y proveedor; archivar, sincronizar o comprar no son parte de esta herramienta.
- `unit`: `dias`, `meses`, `unico` o `pendiente`. `supplier`: `tecno` o `sky`. `price`: mayor que 0 o `null`. Monedas: USD, USDT, BOB, PEN y CREDIT. USD/USDT muestran una referencia Bs ×13, PEN/CREDIT se quedan en la moneda original. No se añade margen, comisiones ni reclasificación de moneda.
- `matchKey` es opcional, y debe asignarse solo cuando la modalidad esté documentada como equivalente. Plazos 30 días y un mes se agrupan si el producto y la modalidad confirmada coinciden. Las variantes diferentes de un mismo producto y plazo se pueden leer en columnas contiguas bajo «equivalencia no confirmada», sin ganador ni diferencia implícita. Correo asignado y activación en cuenta propia nunca se marcan equivalentes.
- `delivery`, `renewal` y `conditions` son campos textuales opcionales. Usa `observedAt` en formato AAAA-MM-DD, del día de la consulta original (o `null` si el registro previo no tiene una fecha documentada), y un enlace del proveedor sin credenciales.
- Las importaciones agregan o actualizan las ofertas, sin borrar filas que no llegaron en un lote. Rechazan IDs repetidos y omiten observaciones más antiguas que la guardada. Sin sincronización automática, llenado inferido ni stock en vivo. No guardar claves, contraseñas ni información de clientes.
