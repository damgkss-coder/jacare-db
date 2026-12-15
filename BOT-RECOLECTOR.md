# Bot independiente: precio y disponibilidad

Los conectores API se solicitan a los minutos 11 y 41; el trabajo web se solicita a los 11, una vez por hora. GitHub puede retrasar u omitir una ejecución programada. No llama a ChatGPT y su única función es leer fichas, nunca comprar, alterar tarifas o consultar saldos. Los resultados se guardan como observaciones privadas en Distribuidores, separadas del inventario y del catálogo al público.

## Alta de una fuente

- Tecno es el primer adaptador implementado para navegador. Desactivado por defecto. Verificar que la fuente permite consultas del bot y que la sesión dedicada está disponible. No extraer, trasladar o reutilizar sesiones de un usuario fuera de un mecanismo aprobado. El bot se detiene ante una barrera de acceso o un formato que no reconoce; no intenta saltarlos.
- Activación luego de verificar el acceso: `WEB_BOT_TECNO_ENABLED=true` en Render y `JACARE_WEB_TECNO=true` en variables de GitHub. Si la modalidad autorizada requiere sesión, vincularla con el asistente local descrito más abajo. No usar chat ni guardar claves o estados en el repositorio. En una prueba sin permiso para publicar observaciones, ejecutar el bot sin `--submit`.
- Al comprobar una ejecución, verificar el conteo y después Distribuidores → Tecno → Bot recolector. El sistema no supone que un símbolo «$» identifica USDT, ni usa «Ilimitado» como unidades confirmadas. Si una oferta deja de aparecer, se conserva como histórica.
- Los demás proveedores requieren un adaptador para su página y su acceso autorizado; no heredan rutas, contraseñas ni permisos de Tecno. Los conectores API actuales no cambian; el sistema no considera una fuente activa solo por haberla registrado. No automatizar el panel de Sky sin autorización de Sky.

## Segunda fuente: Aflixa

Se agregaron cuatro fichas públicas concretas de Netflix, Spotify y Canva.
Nunca se presenta esa muestra como catálogo completo. Requiere habilitar `WEB_BOT_AFLIXA_ENABLED=true` en Render; para pausar también la consulta de GitHub configurar `JACARE_WEB_AFLIXA=false`. Las observaciones conservan Bs y prefieren el precio web de descuento sobre el tachado; no mezclan el precio de WhatsApp.

## Vincular la cuenta dedicada de Tecno

Solo para una cuenta dedicada cuyo proveedor permite la lectura automatizada. No uses la cuenta principal ni desactives la verificación en dos pasos. Desde [Environments](https://github.com/damgkss-coder/jacare-db/settings/environments), creá el entorno `jacare-browser-readonly`. En Deployment branches and tags, seleccioná Selected branches and tags y agregá una sola regla Branch: `main`. No configures el secreto a nivel de todo el repositorio.

Con Node.js y GitHub CLI instalados y autenticados como administrador del repositorio, abrí una terminal en una copia revisada de esta rama:

```sh
cd scripts/browser-bot
npm ci --ignore-scripts --no-audit --no-fund
npx playwright install chromium
node link-tecno.mjs
```

La herramienta abre un navegador nuevo. Iniciá sesión ahí y volvé a la terminal al ver el catálogo. La herramienta comprueba la sesión en el recolector antes de guardarla. Si el sitio guarda la sesión solo en la pestaña, la prueba usa únicamente los datos de la pestaña nueva y dedicada en el dominio de Tecno. Nunca lee otra sesión del navegador ni guarda nada si la prueba falla. Envía la sesión directamente al secreto del entorno mediante GitHub CLI, sin escribirla a un archivo ni mostrarla. No activa producción, no compra ni envía observaciones. Si venciera, repetí el inicio de sesión; también podés revocar la sesión en Tecno y eliminar el secreto.

## Cobertura y alta por proveedor

- **Sin inicio de sesión**: Aflixa, Premium Latam y Cuentas Bo tienen una muestra acotada de fichas públicas. Cuentas Bo lee la combinación de duración y dispositivos; su bandera de disponibilidad no informa unidades. Se habilita en Render con `WEB_BOT_CUENTASBO_ENABLED=true`; en GitHub se pausa con `JACARE_WEB_CUENTASBO=false`. Se registra costo y disponibilidad visibles, no un catálogo completo. Premium Latam se habilita con `WEB_BOT_PREMIUMLATAM_ENABLED=true`; se pausa también la consulta configurando `JACARE_WEB_PREMIUMLATAM=false`. Solo se leen las fichas públicas verificadas de esta muestra; si el proveedor restringe este uso o devuelve una barrera de acceso, pausar la fuente.
- **Requiere cuenta dedicada**: Tecno. Validar permiso, sesión y lectura antes de admitir cualquier otro panel privado, incluido Provstreaming/Vendraly. Una sola sesión nunca se comparte entre proveedores.
- **Requiere una lectura distinta**: Bolivia Streams renderiza un catálogo dinámico; no importar texto de plantilla ni disponibilidad sin una ficha identificada. French Store, Tienda Stream, Seguidor Latino y ZonaPlay24 siguen pendientes de validar en la interfaz original.
- **No automatizar con la cuenta actual**: SkyStreaming requiere autorización expresa del proveedor para automatización. Nada de cambiar nombres o vías de acceso para evitar controles.
- **Conectores ya separados del navegador**: Optimus Prime Shop, TOD GIFTS, Mega Stream RD, Luffy Store, StreamZone y Zoom Store (requiere recuperar autenticación). No reemplazar su conexión por una sesión web.
- **Otras fuentes existentes**: Tío Streaming (comprobar relación con el panel Provstreaming), DiscountZAR, Gudfy (solo para comparar), Red Stone, liontechstore, 1Bolivias, Todo Gifs, Mega Stream, Loffy Store, dodi Store y Sunnycapcut Global permanecen sin una lectura autónoma validada. No unir nombres parecidos ni dar por confirmado un precio histórico. Las altas fuera de ese inventario, como Canboso, deben verificarse por separado.

La cobertura se verifica fuente por fuente: lector listo, prueba real, habilitación y ejecución registrada son estados distintos. Una prueba o el nombre de un proveedor nunca equivalen a estar activo.

## Tecno diario en Windows sin trasladar la sesión

Este modo es independiente de GitHub Actions. Usa un navegador nuevo que abre el usuario para el bot, no su perfil de Chrome habitual. El bot no extrae ni sube la sesión, no compra y no escribe en Jacare Central.

Con las dependencias ya instaladas, desde `scripts/browser-bot`:

```powershell
node tecno-daily.mjs
```

La primera lectura comienza al iniciar sesión y confirmar. Luego vuelve al catálogo **en la misma pestaña, una vez cada 24 horas**. Con `--hourly` pasa a **una vez por hora**, solo si el proveedor permite esa frecuencia. Si se pierde la sesión o el sitio rechaza el acceso, se detiene e indica el motivo en la terminal. No repite intentos ni reemplaza el último informe. Los informes quedan en `%LOCALAPPDATA%\JacareBot\Tecno`, fuera del repositorio. Con `--once` se lee una sola vez y se cierra, para comprobar que lee sin dejar un proceso activo.

La PC debe quedar encendida y sin suspensión, con PowerShell y la pestaña abiertos. Cerrar el equipo o Chromium detiene el bot; este piloto no simula lecturas ni se reactiva solo al volver a encender. Los precios `$` se guardan como se muestran, sin asumir USD o USDT.

### Catálogo de precios en Central

- El flujo `catalog-sync.yml` consulta APIs verificadas y lectores web habilitados a los **11 minutos de cada hora**. GitHub Actions puede iniciar más tarde; la cuenta regresiva muestra el horario previsto, no una confirmación de ejecución. Las lecturas y sus fechas se conservan por proveedor.
- En Central, **Catálogo de precios** muestra costos en moneda de origen, unidades cuando existen, los datos de entrega, duración o condiciones comunicados por el proveedor y la fecha del dato. Una lectura anterior no confirma stock actual. No cambia la tienda pública, el inventario propio ni el precio de venta.
- Para pedir una revisión sin configurar credenciales adicionales, abre **Actualizar ahora en GitHub → Run workflow**, elige `main` y confirma. Usa la misma automatización que el cron.
- Para activar **Actualizar ahora** dentro de Central, añade `CATALOG_GITHUB_DISPATCH_TOKEN` como secreto **solo en Render**. Usa un token de acceso granular limitado a `damgkss-coder/jacare-db` con **Actions: Read and write**, sin permisos de escritura sobre Contents. No pegues el token en conversaciones, scripts ni Git. El botón solo solicita el flujo fijo; encolar no equivale a completar. Espera al menos 5 minutos entre solicitudes.
- Proveedores sin API aprobada ni lector web habilitado requieren un catálogo autorizado por el proveedor. No se eluden inicios de sesión, CAPTCHA ni bloqueos del sitio.

### Tecno en un PC dedicado, sin exportar cookies ni claves de Google

Solo con una cuenta autorizada por Tecno para lecturas automatizadas. En Central, abre **Catálogo de precios → Vincular lector local de Tecno**. En un checkout actualizado, instala Chromium y ejecuta desde `scripts/browser-bot`:

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npx.cmd playwright install chromium
node tecno-daily.mjs --hourly --central
```

1. Pega el código de Central de forma privada en la terminal. El programa lo conserva en memoria y solo lo envía a la ruta fija de recepción de Tecno.
2. Inicia sesión tú mismo en la ventana dedicada y pulsa Enter al ver el catálogo. No exportes cookies ni pongas tu contraseña en el script.
3. El lector vuelve a consultar cada hora y envía únicamente precio, stock y modalidad de entrega cuando la ficha la informa. Verifica el acuse en Central. Deja el equipo despierto y la ventana abierta; si Tecno vuelve a pedir acceso o rechaza la consulta, el lector se detiene sin borrar el último informe.
4. El código vence en 30 días y se puede revocar o rotar en Central. Cierra la ventana para detener el lector. El cron de GitHub no controla este lector local y el botón general no abre el navegador de tu PC.

SkyStreaming no se automatiza con credenciales personales. Usa una cuenta o un catálogo de solo lectura que Sky autorice para automatización, con la frecuencia que indique el proveedor.

### Tienda Stream: lector local de solo catálogo

En Central, abrí **Catálogo de precios → Vincular lector local de Tienda Stream**.
En Windows, con Chromium de Playwright instalado, ejecutá desde `scripts/browser-bot`:

```powershell
node tiendastream-hourly.mjs
```

Copiá el código de Tienda Stream cuando el programa lo pida (no lo pegues en el chat ni en la consola). Iniciá sesión vos mismo en el navegador dedicado. El lector toma el precio vigente en USD de cada ficha, marca «Agotado» solo si lo indica la tienda y deja el resto sin confirmar. No accede a la billetera ni realiza compras. Dejando el equipo despierto y el programa abierto, lee al iniciar y cada hora. Si se cierra la sesión o el sitio niega el acceso, se detiene sin intentar eludirlo. `--once` hace una sola lectura. El código es revocable y no sirve para Tecno.
