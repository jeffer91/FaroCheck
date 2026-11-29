# Despliegue en Firebase (plan Spark, acceso público)

FaroCheck usa el proyecto compartido **Ideas** (`ideas-b820b`), solo en la colección **`farocheck`**. No hay autenticación: el sitio es público y nadie necesita cuenta. La configuración pública está en `assets/config.js`; nunca subir claves de cuentas de servicio al repositorio.

## Qué hace la web
- Página pública con servicios, planes, preguntas frecuentes e idiomas (es/en/pt).
- **Verificación pública de informes**: lee `farocheck/{código}` en Firestore.
- Panel de demostración con datos ficticios.

## Qué NO hace todavía
Subir y analizar documentos, generar informes, pagos. Requiere un servidor (Cloud Functions + Storage en Blaze, u otro backend).

## 1. Reglas de Firestore (sin romper Ideas)
En la consola: **Firestore Database → Reglas**. NO reemplaces todo. Pega este bloque dentro de `match /databases/{database}/documents { ... }`, junto a las reglas que Ideas ya tiene, y publica:

```
match /farocheck/{document=**} {
  allow read: if true;
  allow write: if false;
}
```

Lectura pública para todos; escritura solo desde la consola o un servidor de confianza. El despliegue automático publica solo Hosting y nunca toca las reglas de Ideas.

## 2. Formato de un informe
Documento en la colección `farocheck`, con el código de verificación (UUID en minúsculas) como ID:

| Campo | Tipo | Ejemplo |
|---|---|---|
| `type` | string | `report` |
| `title` | string | `Tesis de grado` |
| `issuedAt` | timestamp | 24/11/2026 |
| `similarityPercent` | number | `18` |
| `aiPercent` | number | `32` |
| `revoked` | boolean | `false` |

## 3. Publicación automática
**Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada**. Copia el contenido del JSON en GitHub → Settings → Secrets and variables → Actions → *New repository secret* con el nombre `FIREBASE_SERVICE_ACCOUNT`, y borra el archivo descargado. Cada push a `main` prueba, construye y publica en `https://ideas-b820b.web.app`.

Nota: Firebase Hosting es un sitio por proyecto por defecto. Si Ideas ya publica otra web en Hosting, crea un sitio adicional (**Hosting → Agregar otro sitio**, p. ej. `farocheck`) y añade `"site": "farocheck"` dentro de `hosting` en `firebase.json`; así no se reemplaza la web de Ideas.

## 4. Dominio propio
**Hosting → Agregar dominio personalizado** → escribe el dominio → copia los registros DNS (TXT y A) en el panel del proveedor donde lo compraste. El certificado HTTPS se emite solo (hasta 24 h).

## Comandos locales
- `npm ci` instala dependencias; `npm test` pruebas; `npm run test:rules` reglas en el emulador (requiere Java).
- `npm run build:sdk` regenera `assets/backend.js` desde `web-src/backend.mjs`.
- `npm run build:web` genera `dist/web`; `npm run deploy` publica con `firebase login` local.
