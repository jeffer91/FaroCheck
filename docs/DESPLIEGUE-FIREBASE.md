# Despliegue en Firebase (plan Spark)

Proyecto conectado: `ideas-b820b` (app web `1:259175070156:web:21caedb8165a74af2e0569`). La configuración pública está en `assets/config.js`; es pública por diseño y la protegen las reglas de Firestore. Nunca subir claves de cuentas de servicio al repositorio.

## Qué funciona en Spark
- Registro con correo y contraseña, verificación de correo, inicio de sesión, recuperación de contraseña y acceso con Google.
- Creación automática de la cuenta personal (`accounts/{uid}`), panel con saldo informativo (2 revisiones gratuitas por mes), historial e idiomas.
- Hosting en Firebase con dominio propio y HTTPS gratuito.

## Qué NO funciona todavía
Subir y analizar documentos, informes PDF/Excel, verificación de informes, licencias institucionales, invitaciones y pagos. Todo esto requiere un servidor de confianza (Cloud Functions + Storage, solo en Blaze, u otro backend autorizado). Las reglas impiden que el navegador escriba créditos, revisiones, licencias o roles.

## Pasos en la consola de Firebase (una sola vez)
1. **Authentication → Método de acceso**: habilitar *Correo electrónico/contraseña* y *Google*.
2. **Authentication → Configuración → Dominios autorizados**: añadir tu dominio (por ejemplo `farocheck.com` y `www.farocheck.com`).
3. **Firestore Database → Crear base de datos** en modo producción (región recomendada: `southamerica-east1`).
4. **Reglas**: ejecutar el workflow *FaroCheck deploy (Firebase Hosting)* manualmente con `deploy_rules` activado, o pegar `firebase/firestore.rules` en la consola. ⚠️ Esto reemplaza las reglas de TODO el proyecto `ideas-b820b`; si otra app usa ese Firestore, dejará de tener acceso. En ese caso conviene crear un proyecto exclusivo para FaroCheck y cambiar `assets/config.js` y `.firebaserc`.
5. **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada**. Copiar el contenido completo del JSON en GitHub → Settings → Secrets and variables → Actions → *New repository secret* con el nombre `FIREBASE_SERVICE_ACCOUNT`. Borrar el archivo descargado después.
6. Hacer push a `main` (o ejecutar el workflow manualmente): se prueba, se construye `dist/web` y se publica en `https://ideas-b820b.web.app`.

## Dominio propio
**Hosting → Agregar dominio personalizado** → escribir el dominio → copiar los registros DNS (TXT de verificación y A) en el panel del proveedor donde compraste el dominio. El certificado HTTPS se emite solo (puede tardar hasta 24 h). Luego añadir el dominio a *Dominios autorizados* (paso 2).

## Comandos locales
- `npm ci` instala dependencias de desarrollo.
- `npm test` pruebas unitarias; `npm run test:rules` pruebas de reglas en el emulador (requiere Java).
- `npm run build:sdk` regenera `assets/backend.js` desde `web-src/backend.mjs` tras cambiarlo.
- `npm run build:web` genera `dist/web`; `npm run deploy` publica con `firebase login` local.
