# JACARE STORE · actualización del panel privado
El panel conserva su aplicación, su base PostgreSQL y sus rutas existentes. Las estructuras nuevas viven junto a la oferta y el proveedor en el documento guardado; no requieren una migración SQL. Los respaldos anteriores siguen siendo compatibles. La tienda pública, si está cerrada, permanece cerrada. No se habilitan compras, cobros, ni cambios de saldos.

## Cómo trabajar con las ofertas
- **Distribuidores** contiene dos filtros nuevos: disponibilidad externa y enlaces por revisar. Cada oferta distingue importe guardado, última observación, hora de comprobación y stock externo.
- **Editar opción** permite guardar el enlace de origen y un enlace de compra distinto. «Abrir producto» prefiere la ficha más específica. El enlace general del proveedor queda como referencia si no hay ficha. Las importaciones no eliminan enlaces ya guardados ni los reemplazan con portadas; los cambios de dirección se confirman en **Editar**. No confundir que el enlace responda con que la oferta esté disponible.
- **Comprobar enlace** solo visita mediante una consulta HEAD dominios previamente aprobados, sin credenciales, parámetros, redirecciones ni redes privadas. Un 404/410 señala enlace no encontrado; 401/403, acceso restringido; redirecciones, páginas sin HEAD y fallos de red quedan en revisión. Si el dominio no está aprobado, la revisión es manual.
- **Actualizar catálogo API** solo consulta el proveedor ya vinculado y no crea pedidos. El último dato correcto se guarda aunque una consulta posterior falle. «Sin stock» necesita un cero explícito o un marcador estructurado inequívoco en una observación reciente. «Disponible» necesita una cantidad positiva o una señal explícita comprobada, no un botón que diga «Comprar». Al superar una hora el dato es antiguo. El inventario propio se mantiene separado.
- Los conectores nuevos pueden mapear campos opcionales de origen, compra y disponibilidad booleana si la documentación del proveedor los define. El mapa no debe apuntar a un endpoint que compre, reserve o modifique cuentas.

## Fuentes y límites
- **API oficial**: ruta preferida. Las conexiones reales existentes se pueden comprobar bajo demanda tras desplegar y aprobar el uso de sus credenciales existentes; las pruebas de esta rama no las usan. La API de DiscountZAR sigue pendiente de autorización y de una implementación de moneda NGN de extremo a extremo.
- **Web pública**: solo dominios aprobados y datos visibles/estructurados. Cuentas Bo y Aflixa se pueden intentar consultar en modo público cuando la web devuelva contenido estructurado; sin este contenido no se promete sincronización. Un enlace con su precio histórico no confirma el catálogo completo. Gudfy conserva por separado su referencia estadística; no se añade al stock.
- **Web privada o botón ambiguo**: usar la vista normal del proveedor, un CSV de exportación o una API autorizada. No guardar contraseñas, automatizar sesión ni interpretar un botón como stock. French Store, Bolivia Streams, Tienda Stream y el portal de Provstreaming/Tío Streaming quedan en esta categoría hasta verificar una fuente mejor.
- **Telegram**: solo canales autorizados ya integrados o mensajes recibidos por el bot. No se intenta eludir bloqueos de reenvío ni entrar a chats privados. Si no hay cantidad o enlace explícito, queda pendiente.

## Gemini y aceptación
El asistente sigue restringido al administrador. Conserva el hilo durante la sesión, se puede minimizar, indica actividad y ofrece reintento. No recibe credenciales, nombres ni teléfonos de clientes ni el detalle de transacciones. Usa un contexto acotado de catálogo y agregados. No ejecuta acciones. Las pruebas usan Gemini simulado.

Antes de publicar: revisar PR y ajustes de Render, probar en un entorno con datos ficticios, y obtener autorización separada para el respaldo privado, la integración y el despliegue. Mantener apagada la tienda pública. Validar flujos protegidos y probar los proveedores uno a uno, sin compras. No se completó un inventario ni un backfill de enlaces en producción en esta rama.

## Origen Telegram de una oferta
- Una publicación pública reenviada conserva su URL original cuando Telegram facilita nombre de canal e ID de publicación. Si el origen verificable es un bot público sin mensaje enlazable, se muestra solo su perfil.
- Al leer un canal público, el enlace se genera con el ID recibido de Telegram y solo se asocia si la cita de la oferta identifica una publicación sin ambigüedad. Una oferta sin cita puede revisarse, pero no recibe un enlace automático.
- Se distingue **Abrir publicación en Telegram**, **Abrir perfil en Telegram** y **Abrir producto en Telegram**. La tercera opción requiere un enlace específico documentado por el proveedor y guardado por el administrador. No se inventan parámetros ni se convierten botones internos en enlaces.
- La publicación no verifica el stock actual. No se abren enlaces automáticamente ni se envían compras. No hay migraciones ni modificación retroactiva de ofertas.

## Diagnóstico de Sunnycapcut en la API nativa de Canboso
- Una consulta distingue catálogo vacío, filas sin interpretar, rechazo de acceso, fallo de conexión y límite temporal. La API responde con números y códigos, no con el contenido original ni la clave.
- En una lectura válida se cuentan filas recibidas, filas hasta el límite local de 500, productos interpretados y observaciones con identificador guardadas. Una respuesta vacía no equivale a stock cero; no se reemplaza el catálogo previo.
- El conector nativo comparte una pausa por clave en el proceso de JACARE ante HTTP 429 y respeta Retry-After. No reintenta automáticamente. La documentación oficial está en https://canboso.com/api/swagger/.
- No vínculo ni reúno registros de otros distribuidores. No hay compras ni cambios de saldo.
