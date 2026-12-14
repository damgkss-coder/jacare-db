# Bot independiente: precio y disponibilidad

El trabajo `browser-bot` corre en los mismos horarios de GitHub Actions que los conectores actuales (minutos 7 y 37). No llama a ChatGPT y su única función es leer fichas, nunca comprar, alterar tarifas o consultar saldos. Los resultados se guardan como observaciones privadas en Distribuidores, separadas del inventario y del catálogo al público.

## Alta de una fuente

- Tecno es el primer adaptador implementado para navegador. Desactivado por defecto. Verificar que la fuente permite consultas del bot y que la sesión dedicada está disponible. No extraer, trasladar o reutilizar sesiones de un usuario fuera de un mecanismo aprobado. El bot se detiene ante una barrera de acceso o un formato que no reconoce; no intenta saltarlos.
- Activación luego de verificar el acceso: `WEB_BOT_TECNO_ENABLED=true` en Render y `JACARE_WEB_TECNO=true` en variables de GitHub. Si la modalidad autorizada requiere sesión, configurar su estado exclusivamente como secreto `TECNO_BROWSER_STATE`. No usar chat ni guardar claves o estados en el repositorio. En una prueba sin permiso para publicar observaciones, ejecutar el bot sin `--submit`.
- Al comprobar una ejecución, verificar el conteo y después Distribuidores → Tecno → Bot recolector. El sistema no supone que un símbolo «$» identifica USDT, ni usa «Ilimitado» como unidades confirmadas. Si una oferta deja de aparecer, se conserva como histórica.
- Los demás proveedores requieren un adaptador para su página y su acceso autorizado; no heredan rutas, contraseñas ni permisos de Tecno. Los conectores API actuales no cambian; el sistema no considera una fuente activa solo por haberla registrado. No automatizar el panel de Sky sin autorización de Sky.

## Segunda fuente: Aflixa

Se agregaron cuatro fichas públicas concretas de Netflix, Spotify y Canva.
Nunca se presenta esa muestra como catálogo completo. Requiere habilitar `WEB_BOT_AFLIXA_ENABLED=true` en Render y `JACARE_WEB_AFLIXA=true` en GitHub después de validar el acceso. Las observaciones conservan Bs y prefieren el precio web de descuento sobre el tachado; no mezclan el precio de WhatsApp.
