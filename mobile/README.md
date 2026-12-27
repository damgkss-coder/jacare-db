# Jacaré Central móvil
- Web administrativa habitual: `/` (sin nueva interfaz).
- Entrada móvil/PWA: `/mobile`. Usa exactamente las mismas rutas /api, permisos y datos de Central: no necesita otra base de datos.
- Selector de tema: sistema, claro y oscuro. Se guarda solo la preferencia visual en localStorage. No hay service worker para cachear datos de clientes. Es necesaria conexión a internet.
- Android: vista web HTTPS restringida al servidor oficial, enlaces externos en el navegador, selector de archivos y guardado manual de descargas. La app requiere inicio de sesión normal y no incluye credenciales ni tokens.
- iOS: abrir la ruta móvil en Safari y agregar a la pantalla de inicio. No es un archivo IPA ni una publicación de App Store.
- Android preview: paquete separado `bo.jacare.central.preview` firmado con clave de prueba durante desarrollo. No es una firma definitiva. Antes de publicar una versión estable se debe crear y conservar la clave de firma en un entorno privado del propietario. No guardar claves de firma en GitHub.
- `android/build-preview.sh` compila con Android platform 35 y Build Tools 35. Proveer variables de entorno indicadas por el script; no guardar secretos en el repositorio.
- Las pruebas HTTP se ejecutan con `npm test`. El flujo móvil se comprobó con Chromium emulando 390 × 844, login de demo, persistencia de tema, cambio del esquema del dispositivo, 11 vistas y apertura del formulario de venta; no se guardaron datos reales.
