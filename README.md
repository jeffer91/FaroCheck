# FaroCheck

Originalidad que genera confianza. Primera etapa de desarrollo, no servicio comercial activo.

## Prototipo
Publicar la raíz como HTML estático desde la rama main (Settings > Pages > Deploy from a branch > main / root). La vista de demostración no solicita datos ni simula análisis reales. GitHub Pages es solo para prototipo; trasladar a alojamiento comercial autorizado antes de vender.

## Requerimientos acordados
- Portada comercial y acceso con nombre de usuario, correo, contraseña, Google y Facebook.
- Una revisión = un documento + similitud + estimación IA + un consumo. Los informes no prueban plagio ni autoría.
- Individual: 2 revisiones gratuitas por mes sin acumulación; compra por uso y suscripción mensual.
- Institucional: licencias semestrales/anuales; saldo compartido entre múltiples docentes, visible para cada usuario en web y Windows. Administrador consulta historial y consumo por usuario. Recargas adicionales.
- Informes confidenciales en PDF con fragmentos, fuentes, estimación de IA y código de verificación; repositorio privado institucional para comparación entre estudiantes.
- Precios, cupos, límite de palabras y vigencia de compras todavía no definidos.

## Activación técnica (pendiente)
1. Crear proyecto Supabase exclusivo para FaroCheck. Ejecutar la migración 001_core.sql y probar políticas RLS, concurrencia e idempotencia con múltiples usuarios. No usar otra base de datos.
2. Configurar URL y clave pública anon/publishable en assets/config.js. Nunca incluir clave service_role ni secretos. Habilitar confirmación de correo, URL de sitio y redirecciones autorizadas, configurar OAuth Google y Facebook en sus consolas; activar flags solo tras pruebas.
3. Implementar endpoint privado de análisis: verificar JWT y pertenencia; reservar con request_id único; validar documento/límites; integrar fuentes de similitud con acceso autorizado y detector IA validado; finalizar ambos resultados con finish_review. No confiar en puntuaciones del cliente. Manejar fallos y reintentos; reserva expira a 30 min. No cobrar análisis fallidos. Diseñar repositorio privado con consentimiento, retención, eliminación y protección de datos; no exponer archivos por URL pública. El esquema de metadata no implementa almacenamiento.
4. Integrar pagos mediante webhooks autenticados e idempotentes, provisión de licencias y créditos solo en servidor. Crear gestión institucional de altas/bajas de usuarios, detalle de consumo y recargas; no hay compra habilitada.
5. Generar PDF a partir de resultados persistidos, control de acceso y código verificable que no exponga documentos. Implementar descarga institucional autorizada.
6. Cliente Windows: carpeta desktop con shell Electron de desarrollo; instalar dependencias, probar y construir en Windows con npm install y npm run dist. OAuth requiere navegador del sistema y callback seguro; firma, distribución, actualización y autorización de licencia pendientes. No distribuir esta versión como producto.
7. Validar seguridad, privacidad, exactitud, costos y pruebas de carga antes de habilitar análisis real. No hay motores, informes ni instalador publicado todavía.

## Modelo de datos
La migración define cuentas, membresías, licencias, créditos, revisiones, resultados y metadata documental. El saldo se calcula del servidor, considera reservas activas y excluye créditos vencidos. Las cuentas personales se crean al consultar saldo; el mes gratuito usa America/Guayaquil. La reserva y finalización están restringidas al rol de servicio; se serializan por cuenta. No se guardan documentos ni contraseñas en localStorage. El panel refresca saldo al recuperar foco y cada 30 segundos.

## Arquitectura y plan maestro — bloque 01
- [Arquitectura](docs/ARQUITECTURA.md)
- [Requerimientos maestros](docs/REQUERIMIENTOS.md)
- [Plan de 25 bloques](docs/PLAN.md)
- [Manifiesto de módulos y dependencias](architecture/manifest.json)

Con Node.js 20 o posterior: `npm test` valida la estructura y `npm run build:web` prepara únicamente los archivos públicos en `dist/web`. La estructura anterior y el prototipo se conservan. No se han habilitado nuevos servicios ni gastos.
