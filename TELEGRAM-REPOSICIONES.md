# Piloto de reposiciones vía Telegram

- De fábrica está inactivo. Verificar primero un anuncio real y el formato; estas pruebas usan un aviso sintético, no prueban el canal de Fix.
- Registrar o identificar el proveedor en Distribuidores. El administrador del canal debe permitir el acceso del bot de Jacare. Confirmar el ID numérico del canal y el ID interno del proveedor. No usar el título o un texto reenviado para autorizar una fuente.
- Configurar `TELEGRAM_RESTOCK_CHAT_ID` y `TELEGRAM_RESTOCK_PROVIDER_ID` en el servidor, sin exponer credenciales. En Ajustes, reconectar el webhook existente para añadir el tipo de evento `channel_post`; los mensajes directos del dueño siguen habilitados. No instalar un segundo webhook para el mismo bot.
- Probar una publicación real y comprobar en Distribuidores → Bandeja de importación que aparezca una sola vez. Una variante solo se vincula si coincide de forma exacta e inequívoca con una oferta de ese proveedor. Si no hay coincidencia, no se elige por aproximación.
- «Añadidas» no significa «disponibles». No altera inventario, precio al cliente, compra, venta ni saldo. Ignora botones y no responde al canal. Para detenerlo, quitar las dos variables y reconectar el webhook.

- También reconoce avisos con encabezado `STOCK UPDATE` y campos separados `Product`, `Added`, `Current stock` y `Price`. La cantidad anunciada queda en la bandeja con su fecha; no actualiza inventario. Si el precio solo usa `$`, la moneda queda por confirmar.
