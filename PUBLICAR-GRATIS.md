# Publicar JACARE STORE sin contratar un plan de pago

## 1. Crear tus tres cuentas

Usa tu misma cuenta de Google si te resulta cómodo.

1. GitHub: https://github.com/signup → Continue with Google → elige cuenta → crea nombre de usuario y completa verificaciones. Conserva GitHub Free.
2. Render: https://dashboard.render.com/register → Google → completa el registro. El espacio de trabajo debe ser Hobby ($0). Eso es independiente del tipo de servidor, que también elegiremos Free.
3. Neon: https://console.neon.tech/signup → Continue with Google → conserva Free. Puedes llamar al proyecto `jacare-store`.

Si una pantalla ofrece un upgrade, no lo actives para este despliegue. Si exige un cobro o tarjeta para continuar, revisa la pantalla antes de avanzar; no aceptes un plan de pago suponiendo que será gratis.

## 2. Subir el código a un repositorio privado de GitHub

1. Extrae `JACARE-STORE-v4.zip` en una carpeta.
2. En GitHub crea un repositorio llamado `jacare-store` y selecciona **Private**.
3. Usa «uploading an existing file» o Add file → Upload files. Arrastra **el contenido** de la carpeta, no el ZIP ni una carpeta superior.
4. Deben quedar `package.json`, `pnpm-lock.yaml`, `render.yaml`, `src/` y `public/` en la raíz del repositorio. Incluye también la documentación y las pruebas.
5. Confirma con Commit changes. No subas `node_modules`, `.env`, claves ni backups. El archivo `.env.example` sí es un ejemplo seguro.

## 3. Crear la base de datos Neon

1. Dentro de Neon Free, crea el proyecto `jacare-store` si no lo hiciste antes.
2. Elige una región también disponible para Render; si ambos ofrecen una región cercana en EE. UU., usa esa para ambos. Conserva las opciones PostgreSQL predeterminadas.
3. Abre **Connect** y selecciona la conexión con pooling si se ofrece.
4. Copia la cadena PostgreSQL al campo privado `DATABASE_URL` de Render, en el siguiente paso. **Contiene una contraseña: no la publiques en GitHub ni en este chat.**
5. No necesitas ejecutar SQL a mano: el backend crea sus tablas al iniciar sin borrar registros existentes.

## 4. Crear el servicio gratuito en Render

1. Render → New → Web Service.
2. Conecta GitHub y autoriza acceso al repositorio privado `jacare-store`.
3. Selecciona el repositorio. Nombre: `jacare-store` o uno disponible. Runtime: Node. Root Directory: vacío si los archivos están en la raíz.
4. Build Command:

```text
npx --yes pnpm@11.25.0 install --frozen-lockfile --prod --ignore-scripts
```

5. Start Command:

```text
npm start
```

6. Selecciona **Instance Type: Free**, no Starter. Conserva un único servicio web. No crees una base PostgreSQL de Render: ya usaremos Neon.
7. Configura las variables privadas indicadas abajo. La URL exacta de tu servicio se verá en Render. Si todavía no la muestra, deja temporalmente `APP_ORIGIN=https://pendiente.invalid`, crea el servicio y después reemplázala por su dirección real sin barra final, por ejemplo `https://jacare-store-xxxx.onrender.com`.
8. Guarda y despliega. Al cambiar APP_ORIGIN usa Save, rebuild and deploy / Save and deploy si aparece.

| Variable | Valor |
| --- | --- |
| NODE_ENV | `production` |
| NODE_VERSION | `24.19.0` |
| DATABASE_URL | Cadena privada de conexión copiada de Neon |
| APP_ORIGIN | URL HTTPS exacta de Render, sin `/` al final |
| ADMIN_PASSWORD | Una contraseña exclusiva de al menos 16 caracteres para tu aplicación (usuario madre) |
| ADMIN_USER | Nombre de usuario de la madre (por defecto `admin`) |
| ADMIN_NAME | Nombre que se muestra para la madre (por defecto `Administrador`) |
| TRUST_PROXY | `true` en Render, para limitar los intentos de acceso por IP real |
| SESSION_SECRET | Usa «Generate» de Render si está disponible; si no, una cadena aleatoria de al menos 32 caracteres generada por tu gestor de contraseñas |
| GEMINI_API_KEY | Tu clave privada de Google, cuando decidas activar el chat |
| GEMINI_MODEL | `gemini-3.5-flash-lite`, o un modelo de texto disponible en tu proyecto con cuota gratuita |
| GEMINI_ENABLED | `false` inicialmente |
| AI_DAILY_LIMIT | `20` |

También se incluye `render.yaml` para la opción Blueprint. Usa **un solo método** de creación, no ambos. El procedimiento manual permite revisar explícitamente el plan gratuito y las variables antes de desplegar.

## 5. Verificar antes de registrar ventas reales

1. Abre la URL pública y entra con el usuario `admin` (o el que pusiste en ADMIN_USER) y ADMIN_PASSWORD. Esa contraseña es para JACARE STORE, no la de Google.
2. Crea un aporte pequeño de prueba y comprueba que aparece. Anúlalo desde Capital para dejar los saldos nuevamente en cero.
3. Cierra y vuelve a abrir la página. Comprueba que el historial se conserva.
4. Entra desde tu celular usando la misma URL y contraseña. Debes ver los mismos datos.
5. Exporta un backup JSON. Luego registra tus saldos iniciales reales, sin duplicar dinero ya recargado a proveedores.

## 6. Activar Gemini sin habilitar facturación de pago

1. En https://aistudio.google.com/ revisa la cuota y los modelos disponibles de tu proyecto. No conectes una cuenta de facturación de pago para este inicio gratuito.
2. En Render → Environment, guarda GEMINI_API_KEY y el modelo correspondiente. La clave nunca se escribe en `public/app.js`.
3. Cambia GEMINI_ENABLED a `true` y guarda/despliega.
4. Abre el botón violeta flotante y haz una consulta sin datos personales.
5. Si aparece cuota agotada, espera o desactiva el chat. No se cambia automáticamente a otro proveedor ni a un plan de pago.

Render puede tardar en despertar tras inactividad. No necesitas mantener tu PC, Ollama ni una consola abiertos cuando esté publicado.

## Si aparece un error

- «No se pudo iniciar»: revisa las variables en Render. La aplicación no imprime la contraseña ni la cadena privada en sus errores.
- «Origen no permitido»: APP_ORIGIN debe coincidir exactamente con la URL que usas, incluido `https://`, sin barra final.
- Saldo insuficiente: registra primero tu capital real o la recarga correspondiente; el sistema no crea fondos ficticios.
- Proveedor manual: continúa utilizando el catálogo editable. No afecta ventas ni capital.
- No responde después de estar cerrada: espera a que Render reactive el servicio y reintenta. No reconstruyas una venta distinta sin revisar antes el historial.

Documentación oficial: https://docs.github.com/en/account-and-profile/how-tos/account-management/creating-an-account-on-github · https://render.com/docs/your-first-deploy · https://render.com/docs/free · https://neon.com/docs/manage/accounts
