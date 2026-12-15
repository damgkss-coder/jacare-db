# JACARÉ HQ v0.4 — laptop Windows provisional

Paquete del repositorio existente. No utiliza claves comerciales, Docker no es requisito y no inicia otro servidor Jacaré. Instala solo después de leer el diagnóstico. Los comandos se ejecutan desde esta carpeta en PowerShell.

## Verificación y puesta en marcha

| Paso | Comando o comprobación |
| --- | --- |
| Diagnóstico sin cambios | ` .\HQ-Laptop.ps1 -Action Audit ` muestra CPU, RAM, GPU y discos, e inventaría Ollama, n8n, Python, Node.js, Docker y Git sin claves, nombres de usuario ni rutas. |
| Instalación | ` .\HQ-Laptop.ps1 -Action Install `: Git, Python 3.12 y Ollama se buscan y solo se instalan si faltan. Usa WinGet con IDs exactos. Instala un Node 24 dedicado con checksum, n8n 2.x en una carpeta privada y Faster-Whisper en un entorno Python independiente. No reemplaza Node 26 ni la instancia de n8n que ya uses. Si WinGet pide interacción, revisa el editor y el aviso en Windows. |
| Ollama | En su propia ventana: ` .\HQ-Laptop.ps1 -Action Ollama `. Si Ollama ya está abierto en localhost, se comprueba y se deja intacto. Si falta descargar el modelo, con Ollama abierto repite Install. |
| n8n | En su propia ventana: ` .\HQ-Laptop.ps1 -Action N8n `, luego abre `http://localhost:5678` y configura el dueño local. Crear un flujo manual de prueba, detener con Ctrl+C, reiniciar y verificar que siga allí. No usar credenciales reales para la primera prueba. |
| Voz | ` .\HQ-Laptop.ps1 -Action Whisper -Audio 'C:\ruta\prueba.wav' `. Elige un audio corto propio, sin datos sensibles. Procesa el archivo localmente; no lo sube a HQ. El modelo se descarga en Install y la transcripción corre sin red. |
| Prueba individual | ` .\HQ-Laptop.ps1 -Action Smoke -Audio 'C:\ruta\prueba.wav' ` valida una inferencia Ollama, salud HTTP de n8n y una transcripción no vacía. Para Whisper, además escucha el audio y compara el texto. |
| Detención | Ctrl+C en cada consola iniciada para HQ. Si Ollama ya estaba en la bandeja antes del arranque, ciérralo manualmente desde su icono solo cuando no lo necesite otra app. No se crean servicios globales ni tareas de inicio automático. |

Los modelos elegidos son **Qwen2.5 1.5B, 3B o 7B** según RAM y disco, y **Faster-Whisper tiny/base** en CPU INT8. La selección es deliberadamente conservadora y se verifica con una inferencia. Llama 3.2 3B queda como alternativa; DeepSeek-R1 1.5B/7B para comparar, no para descargar por defecto ni cargar a la vez. El tamaño de descarga no equivale al consumo real de RAM.

n8n persiste SQLite, configuración y su clave de cifrado debajo de `%LOCALAPPDATA%\JacareHQ\n8n-data`. Está limitado a loopback, sin túnel ni API pública, y con nodos de shell, SSH y archivos bloqueados para este piloto. La interfaz HTTP local no se debe publicar ni reenviar. Ollama solo usa 127.0.0.1:11434; el arranque de HQ abandona cualquier puerto ocupado fuera de loopback.

## Conexión privada con Central

1. El puente viene apagado si Render no tiene `HQ_BRIDGE_TOKEN_SHA256`. No abrir puertos de Windows, proxy inverso ni túnel.
2. Una vez integrada la rama, usar ` .\HQ-Laptop.ps1 -Action Pair `. Windows genera un token exclusivo, lo cifra con DPAPI de ese usuario y muestra únicamente su hash. Configura ese hash en Render mediante su panel privado; nunca publiques el token.
3. Con Ollama en loopback, abre ` .\HQ-Laptop.ps1 -Action Bridge `. El proceso inicia HTTPS saliente hacia Central; no escucha conexiones. Debe decir que Central acepta el enlace. En /hq, selecciona Ollama y una prueba de análisis sin datos reales.
4. El puente solo contiene texto saneado de análisis, sin acceso a archivos, comandos, transacciones ni credenciales comerciales. Solo un trabajo en tránsito; si el servicio reinicia o vence, el trabajo falla o cae a reglas en modo automático. No usarlo como garantía de servicio permanente ni para operaciones financieras.

## Telegram y migración

Desde /hq con rol administrador, verifica que Telegram esté configurado. Usa una tarea inocua con **Requerir mi autorización**, selecciona **Reglas**, y responde desde el chat privado del dueño. Confirma que figura la decisión. No pulses «Conectar Telegram» sobre una integración existente sin revisar antes el webhook actual: ese botón registra el webhook. No interviene en ventas ni provee claves a la laptop.

En la PC dedicada, cierra n8n y copia de forma privada **la carpeta completa n8n-data**, incluidos configuración, base y claves locales; verifica persistencia y propietario en la otra PC antes de retirar la laptop. Reinstala los runtimes y descarga solo los modelos aprobados. No copies el archivo DPAPI: genera un par nuevo y reemplaza el hash en Render para revocar el anterior. Mantén centralizadas la base de producción y la bandeja Telegram; no lances una segunda instancia de Central.

Fuentes: [Ollama Windows](https://docs.ollama.com/windows), [Qwen2.5](https://ollama.com/library/qwen2.5), [n8n con npm](https://docs.n8n.io/hosting/installation/npm/), [Node.js checksum](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt), [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper), [WinGet](https://learn.microsoft.com/en-us/windows/package-manager/winget/install).
