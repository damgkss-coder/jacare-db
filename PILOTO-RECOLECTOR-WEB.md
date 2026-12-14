# Piloto aislado de recolección web

Este cambio prueba la recepción de fichas, la lectura de variantes y la conservación de la última observación. El formato de las fichas es controlado: se recrean tarjetas desde un archivo histórico privado. **No valida los selectores originales del portal de Tecno, ni confirma stock ni costos vigentes.**

- Pruebas autónomas con datos ficticios: `node --test test/web-catalog-pilot.test.mjs`.
- Prueba privada: `node scripts/check-web-catalog-pilot.mjs ARCHIVO.json PROVEEDOR ID1 ID2 ID3 ID4 ID5`. El archivo debe ser el JSON privado con `offers`; no lo subas a Git ni a los logs de Actions. La salida solo muestra conteos y no hace peticiones de red.
- Los IDs de archivo se usan solo para identificar estas muestras. No se deben reutilizar como identificadores externos de un proveedor real. No se cambian ofertas, stock, precios, operaciones ni credenciales: todo ocurre en MemoryStore.
- Para conectar Tecno: confirmar primero un feed/exportación autorizados o permiso de lectura automatizada. Implementar después el adaptador del formato real, comprobar cinco fichas vigentes e integrarlo por separado en el ciclo OIDC existente. No agregar acceso directo a la base desde GitHub Actions, API paralela ni cambios a la tienda para este piloto.
