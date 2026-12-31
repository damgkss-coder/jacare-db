# JACARE STORE · versión 4.8

Aplicación privada de ventas y capital: frontend HTML/CSS/JavaScript, backend Node.js y base PostgreSQL externa. Preparada para Render Free + Neon Free. Esta versión ya no se abre con doble clic en un HTML: necesita el backend publicado o ejecutado localmente.

## Estado de entrega

- Código completo y configuración de despliegue incluidos. **No está publicada todavía**: faltan crear las cuentas y configurar las variables privadas.
- Capital en BOB, USDT y créditos propios de cada proveedor; 177 opciones iniciales sin saldos ficticios.
- Ventas atómicas, bloqueo de saldo insuficiente, reintentos idempotentes y anulaciones auditables.
- Prepago para TecnoStream, Tío Streaming y Discount; pago directo USDT para Gudfy. Premium Latam requiere configurar su regla antes de vender.
- Comisiones orientativas por proveedor y valores reales por recarga. No se supone paridad de créditos con USD ni USDT.
- Cinco vistas con logo, tema oscuro, diseño adaptable y chat flotante.
- Lectura HTTP pública bajo demanda: Gudfy y Premium Latam devolvieron 12 tarjetas cada uno en la prueba del 19/10/2026. Se lee únicamente la URL configurada, no todas las páginas del sitio. Se conserva fecha, fuente y condiciones explícitas. Los precios «desde» requieren confirmar el precio unitario.
- TecnoStream y Tío Streaming: **requieren revisión manual; login integrado no implementado ni validado**. DiscountZAR requiere revisión manual porque su página no expuso productos utilizables en esta lectura. No hay navegador remoto ni simulación de sesiones conectadas. Cada fallo queda aislado del resto de la aplicación.
- Gemini está implementado mediante API, pero desactivado por defecto hasta configurar clave/modelo y confirmar cuota gratuita. **No se ha probado una llamada real con tu clave**.

## Usuarios (novedad 4.8)

- **Usuario madre**: se define en Render con `ADMIN_USER` (por defecto `admin`) y `ADMIN_PASSWORD`. Es el único que ve todo: capital, finanzas, respaldos, distribuidores, ajustes y la pestaña **Usuarios**. Si olvidas su contraseña, cámbiala en Render; no depende de la base de datos.
- **Vendedores** (usuario 1, 2, 3…): los crea la madre en Usuarios → ＋ Usuario (usuario, nombre y contraseña de 10+ caracteres). Entran con su usuario y contraseña, registran **solo ventas**, y ven únicamente sus ventas, sus clientes y sus cuentas. No ven capital, deudas, respaldos ni credenciales de otros. No pueden anular ventas.
- La pestaña **Usuarios** muestra por vendedor: ventas, ingresos, ganancia, última venta y último acceso (filtrable por mes). «Ver ventas» abre Ventas filtrada por ese vendedor. Una venta anulada se descuenta del vendedor que la hizo. Desactivar a un vendedor le quita el acceso de inmediato; no borra nada.
- El capital sigue siendo **uno solo**: las ventas de los vendedores usan los mismos saldos y créditos de proveedor. Lo anterior a esta versión se atribuye al administrador.
- Los usuarios viven en su propia tabla (`users`) y **no** entran en el respaldo JSON; tras restaurar en una base vacía hay que volver a crearlos.
- Los intentos de acceso se limitan por IP y usuario durante 15 minutos, con contadores persistentes en PostgreSQL (identificadores HMAC, no IP/usuario en texto plano); el límite mantiene su efecto al reiniciar. Detrás de Render se lee `X-Forwarded-For` solamente con `TRUST_PROXY=true` y proxy de confianza.
- **2FA de administrador (opcional hasta activarlo)**: Ajustes → Seguridad de acceso → Verificación en dos pasos. Requiere volver a introducir la contraseña actual, añadir en un autenticador una clave TOTP basada en tiempo, guardar los ocho códigos de recuperación y confirmar con un código. Cierra las sesiones administrativas anteriores; entra con el siguiente código. Un código TOTP aceptado y un código de recuperación usado no se reutilizan. Desactivar exige contraseña actual y segundo factor válido. La semilla queda cifrada y los códigos de recuperación se guardan como HMAC; nunca se muestran en el estado ni en la exportación JSON. La tabla `admin_security` se conserva en un respaldo completo de PostgreSQL, no en el JSON operativo. Conserva `SESSION_SECRET` en el almacén de secretos y los códigos de recuperación fuera del chat.
- En despliegues HTTPS se envía HSTS con un año de vigencia, limitado al host (sin preload ni subdominios).
- Un usuario puede escribir solo la contraseña (sin usuario) únicamente por compatibilidad con la API anterior; la pantalla de acceso pide ambos.

## Importar precios (novedad 4.9)

Todo lo que entra queda **por confirmar** en «Observaciones» del distribuidor; nada se guarda como oferta hasta que lo revisas. Usa Gemini (cuenta para tu límite diario `AI_DAILY_LIMIT`) y puede equivocarse con un precio: revisa antes de guardar. Solo la cuenta madre importa; los vendedores ven el catálogo ya confirmado.

1. **Pegar o subir una lista**: Distribuidores → *Importar lista*.
2. **Canal público de Telegram**: en el distribuidor escribe el nombre del canal (solo si es público); en su ventana de conexión pulsa *Leer canal*. Lee los 40 mensajes recientes de la vista web pública; sin cuenta ni bot.
3. **Bot de Telegram propio** (para reenviarle los mensajes de otros bots): crea el bot con @BotFather y define en Render `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (24+ caracteres al azar) y `TELEGRAM_OWNER_ID` (tu número de usuario de Telegram, p. ej. con @userinfobot; solo tú puedes alimentarlo). Después, Ajustes → *Conectar el bot*. Reenvíale los mensajes del proveedor y aparecen en la **bandeja** de Distribuidores. Un bot no puede leer los chats de otros bots: por eso se reenvía.
4. **Extensión del navegador** (carpeta `extension/`): define `IMPORT_TOKEN` en Render (32+ caracteres al azar). En Brave abre `brave://extensions` → activa *Modo de desarrollador* → *Cargar descomprimida* → selecciona la carpeta `extension`. En la ventana de JACARE configura la dirección de tu app y el token. Para TecnoPlataformas, inicia sesión normalmente en `https://tecnoplataformas.com/home` y activa *Sincronizar TecnoPlataformas automáticamente* en la extensión. Mientras Brave esté abierto y la página del proveedor permanezca cargada, la extensión revisa el texto visible cada minuto y envía a la bandeja solo cuando detecta cambios. También puedes usar *Enviar esta página* para una captura manual. La extensión no guarda contraseñas de proveedores ni realiza compras. La sincronización no funciona con Brave cerrado, no recorre por sí sola enlaces/páginas que no abras y puede requerir volver a iniciar sesión si el proveedor caduca la sesión.

Límites: no se leen chats privados ni cuentas de Telegram, ni se inicia sesión en proveedores. La bandeja guarda los 30 elementos más recientes. Si cambias de modelo de Gemini, ajústalo en Ajustes.

## Restablecer saldos (novedad 4.8)

Ajustes → **Restablecer saldos** (solo la madre). Escribe `RESTABLECER`; el navegador descarga antes un respaldo completo. Después: todas las cuentas de capital quedan en 0, sin préstamos, inventario de cuentas completas ni punto de partida de asesoría, y los reportes empiezan en blanco. **Se conservan**: cartera de clientes, fichas de cuentas (con sus credenciales cifradas), catálogo, distribuidores, tasa y usuarios. Las operaciones no se borran: pasan a la tabla `operations_archive` en la misma transacción. Las ventas ya archivadas siguen apareciendo enlazadas en sus fichas de cuenta, pero dejan de contar en los reportes. Luego registra tus saldos reales en Capital → Establecer saldo.

## Cómo publicar

Sigue `PUBLICAR-GRATIS.md`. No subas `.env`, contraseñas, backups de clientes ni cadenas de conexión a GitHub. El ZIP solo contiene `.env.example` con campos vacíos y ejemplos.

## Primer uso: tu ejemplo de TecnoStream

1. En Capital → Aporte / saldo inicial, elige Binance y registra el saldo USDT que realmente tienes **antes** de una nueva recarga.
2. Capital → Transferir / recargar: origen Binance, destino TecnoStream, importe pagado `10`, créditos recibidos `9.09`.
3. Comisión adicional cobrada aparte: `0` si la diferencia ya está incluida en esos valores. No registres otra vez los 0,91 como un gasto separado.
4. El costo retenido de esos créditos será 10 USDT, y cada crédito costará aproximadamente `1.100110 USDT`.
5. Si una venta consume 1 crédito y cobras 26 Bs a una tasa de 13, se descontará 1 crédito, entrarán 26 Bs al banco y la ganancia será aproximadamente `0.899890 USDT`, antes de una eventual comisión del cobro.
6. Si la recarga ya ocurrió antes de comenzar a usar la aplicación, registra directamente el saldo actual restante de créditos y su costo de adquisición en Aporte / saldo inicial. **No registres a la vez el saldo previo de Binance y esa misma recarga como dos aportes.**

El porcentaje configurado por proveedor es una referencia editable. El motor usa siempre lo que pagaste y los créditos recibidos, por lo que admite cambios de comisiones, promociones o una página nueva sin comisiones. Para Tío Streaming no se presupone ninguna comisión.

## Flujo de ventas

Ventas → Registrar venta. Selecciona distribuidor y opción. El sistema determina la salida según su regla. Completa cliente, teléfono, costo real, método de cobro, importe, comisión del cobro y vencimiento. Si el catálogo muestra USD y pagas USDT, confirma manualmente el importe real: no se copia una equivalencia inexistente.

Guardar crea una sola transacción PostgreSQL: consume costo, acredita cobro neto, registra tasa y ganancia. Si algo falla, no escribe parcialmente. Reintentar el mismo formulario conserva la clave para no duplicar. Si cambias el formulario, se considera una operación distinta: comprueba el historial antes de reconstruir una venta tras un error de conexión.

Anular crea un movimiento inverso sin borrar el original. Es una corrección contable, **no** ejecuta reembolsos reales. Requiere saldo suficiente y conserva la tasa original. La anulación se refleja en su fecha, por eso un período puede tener resultados negativos. Registra después la venta correcta si procede.

## Finanzas

- USDT = BOB / tasa; BOB = USDT × tasa.
- Créditos a costo promedio ponderado = costo retenido USDT / créditos disponibles.
- Ganancia de venta = ingreso convertido − costo consumido − comisión del cobro.
- Capital = dinero líquido valorado a tasa actual + costo de créditos no consumidos.
- Aportes/retiros afectan capital, no ganancias. Una recarga reclasifica capital; la comisión cobrada aparte sí es gasto.
- Transferencias entre monedas pueden generar diferencia cambiaria. Las ventas guardan su tasa histórica.
- Seis decimales internos con enteros; dos decimales visibles. El consumo final de créditos toma el costo restante para evitar residuos.

## Respaldos y versión anterior

Ajustes → Descargar JSON exporta estado e historial completo. Restaurar v4 solo acepta una base vacía y comprueba que los saldos coinciden con los movimientos. Mantén copias fuera de Neon.

Archivar backup v3 conserva el archivo anterior dentro de la nueva base y permite consultar sus cuentas. No reconstruye automáticamente saldos, porque la v3 no registraba el circuito de capital. El resumen v4 solo incluye operaciones nuevas; el histórico v3 permanece separado e incluido en los backups. Registra saldos iniciales reales al migrar. La v3 original no ha sido modificada.

El resumen y los reportes usan todo el historial v4. Las tablas interactivas de movimientos y renovaciones muestran las últimas 1000 operaciones; CSV y JSON incluyen todas. Exporta o amplía la paginación antes de depender de alertas sobre registros más antiguos.

## Gemini

Variables `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_ENABLED` y `AI_DAILY_LIMIT` en Render. Se envían consultas, totales calculados y hasta 25 opciones relacionadas. No se envían automáticamente nombres de clientes, teléfonos, notas o backups. No pegues datos sensibles en la consulta.

Máximo una llamada simultánea, 25 segundos de espera, límite diario persistido y respuestas acotadas. No hay reintentos automáticos ni herramientas de escritura. El límite del código no sustituye la configuración de facturación de Google: confirma Free Tier y disponibilidad del modelo antes de activar.

## Desarrollo y pruebas

Node.js 24.19 o compatible. `npx --yes pnpm@11.25.0 install --frozen-lockfile` instala dependencias. `npm test` ejecuta las pruebas. `npm run demo` abre una demo temporal en http://127.0.0.1:3000, contraseña `jacare-demo-sin-datos`; no uses datos reales. La demo nunca se selecciona en producción.

Producción instala solo `pg` y `linkedom` más sus dependencias. PGlite se usa únicamente en pruebas para ejecutar SQL PostgreSQL sin una cuenta Neon; no sustituye la base de producción. No se instala Ollama ni Chromium en Render.

Se verificaron SQL, rollback, reintentos, anulaciones, API local autenticada, bloqueo de origen externo, extractores y formularios con DOM simulado. Falta la comprobación visual en navegador, la conexión real a Neon, la llamada real a Gemini y la verificación desde Render. No se enviaron mensajes ni se hicieron compras.

## Límites del alojamiento gratuito

Render Free puede suspenderse por inactividad; el primer acceso puede tardar. No guarda archivos persistentes, por lo que todas las escrituras usan Neon. Los planes gratuitos tienen cuotas y pueden cambiar. No se prometen disponibilidad permanente ni conservación indefinida: mantén las cuentas activas y backups descargados.

Fuentes oficiales: https://render.com/docs/free · https://neon.com/docs/manage/accounts · https://ai.google.dev/gemini-api/docs/billing · https://ai.google.dev/gemini-api/docs/models

## Centro de integraciones API (configuración desde JACARE)

En Ajustes → Centro de integraciones puedes registrar proveedores con una API REST sin editar el código para cada alta. El formulario solicita:
- Nombre y dominio base HTTPS público.
- Método de autenticación: clave en parámetro de consulta, encabezado personalizado o Bearer.
- Endpoints GET de catálogo y, opcionalmente, de saldo.
- Ruta JSON donde viene la lista (admite rutas anidadas como `data.items`).
- Rutas de campos JSON para ID, nombre, descripción, precio, stock y moneda.
- Clave API, que se cifra en servidor con AES-256-GCM y `SESSION_SECRET`.

El formulario viene precargado con los datos conocidos de Canboso. Para otros proveedores debes reemplazar cada ruta y método con los datos de su documentación. Después pulsa Guardar conexión cifrada, Probar y, finalmente, sincronizar con un distribuidor existente de JACARE. El resultado entra como observación por confirmar.

**Límites:** esta plantilla genérica solo admite APIs REST con respuestas JSON y consultas GET para catálogo/saldo. No soporta todavía OAuth, firmas HMAC, tokens que caducan/renuevan, paginación, filtros especiales, GraphQL, SOAP ni APIs que exigen parámetros POST. Si el proveedor usa uno de esos mecanismos, necesita un adaptador específico. No pegues una clave en el campo si no conoces su método de autenticación.

## API directa de Canboso (integración inicial de solo lectura)

La integración inicial consulta el catálogo y el saldo de Canboso Buyer API desde el backend, sin exponer la clave al navegador y sin ejecutar compras.

1. Si compartiste una clave en un chat o captura, revócala y genera una nueva. La variable `CANBOSO_API_KEY` en Render queda como alternativa, pero no es necesaria si guardas la clave desde el panel.
2. En JACARE → Ajustes → Centro de integraciones pega la clave nueva y pulsa **Guardar clave de forma segura**. El backend la cifra con AES-256-GCM usando `SESSION_SECRET` antes de guardarla en PostgreSQL; el navegador nunca recibe la clave guardada.
3. Pulsa **Probar conexión y saldo**. Esta acción consulta productos y saldo, sin ejecutar compras.
4. En Distribuidores crea un proveedor llamado **Canboso** si todavía no existe. Después selecciónalo en Centro de integraciones y pulsa **Sincronizar catálogo**.
5. Los resultados aparecen en Distribuidores → Observaciones por confirmar. Usa Importar varias opciones para revisar y guardar los productos.

La integración consulta `GET /api/v2/telegram-buyer/products?key=...` y `GET /api/v2/telegram-buyer/balance?key=...`. La respuesta de productos se normaliza usando los campos conocidos de la API (`_id`, `product_name`, `description`, `walletCurrency`, `walletPricing`, `usdPricing` y `stats.available`). Los precios en monedas no compatibles quedan pendientes; no se convierten por suposición. El saldo solo se consulta para verificar la cuenta y no modifica las billeteras contables de JACARE.

**Alcance actual:** solo lectura. El endpoint de compra no está conectado y no se envían compras ni se descuenta saldo de Canboso. Stock externo queda como observación de proveedor y nunca se transforma en inventario propio automáticamente. La credencial se cifra con `SESSION_SECRET`; si cambias esa variable, las claves guardadas dejarán de poder descifrarse. Conserva la misma variable al desplegar nuevas versiones. La respuesta real y todos los campos opcionales deben confirmarse con la cuenta del usuario antes de ampliar el conector.

## Importación masiva de ofertas (actualización)

En Distribuidores, abre el proveedor que tiene ofertas pendientes y utiliza **Importar varias opciones**. La pantalla permite seleccionar o deseleccionar filas, corregir nombre, modalidad, precio, moneda y duración, y guardar el lote en una sola operación.

- Solo se guardan las filas seleccionadas.
- Los campos no informados (garantía, stock, perfiles y dispositivos) permanecen pendientes/vacíos; no se inventan datos.
- Si ya existe una opción activa del mismo proveedor con el mismo producto y modalidad, se actualiza esa opción y se conserva el historial de precios en lugar de crear un duplicado.
- La importación es una anotación de precio observado, no confirma stock propio ni ejecuta compras.
- El endpoint exige sesión de administrador y revisión de versión para evitar escrituras con datos desactualizados.
