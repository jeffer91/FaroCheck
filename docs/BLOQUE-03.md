# Bloque 03 — Seguridad, roles y permisos

Estado: código preparado, validación de base de datos pendiente. Requiere proyecto FaroCheck exclusivo y migraciones 001, 002, 003 aplicadas. No se han creado usuarios, otorgado roles reales ni modificado otros proyectos.

## Roles y límites
- Individual: consulta su cuenta, saldo, sus revisiones y resultados propios.
- Docente/revisor institucional: consulta saldo de su institución y resultados propios. No puede acceder a informes ajenos.
- Administrador institucional: consulta membresías y metadata del consumo de su institución. No obtiene acceso automático al contenido confidencial de informes ajenos.
- FaroCheck Control: control_admin, configuración técnica y diagnóstico; no acredita pagos.
- FaroCheck Negocios: business_admin, gestión comercial y financiera; no administra el motor ni recibe acceso automático a documentos privados.
- Seguridad: security_admin, auditoría y gestión de roles mediante servicio autorizado (propuesta técnica; no hay interfaz ni endpoint todavía).
- Roles internos requieren correo confirmado y segundo factor (aal2). Se conceden por servidor autorizado, jamás por metadata del usuario, ruta visible, o dato del navegador.
- Las funciones privilegiadas de crédito y finalización siguen limitadas al servidor. Se refuerzan relaciones entre cuentas para evitar referencias cruzadas.

## Documentos
El almacenamiento sigue privado. La función fc_can_download_report comprueba pertenencia, titularidad, estado completo y caducidad del informe. No concede acceso al corpus ni devuelve rutas. El endpoint de descarga todavía no existe: deberá verificar JWT real, consultar esta función con contexto del usuario, validar el archivo y firmar acceso de corta duración. Las URLs firmadas son credenciales temporales: reducir TTL, no registrar y no compartir. La revocación no cancela necesariamente URLs ya firmadas.
Las funciones de análisis deberán comprobar membresía, autorización de repositorio, licencia vigente y cuotas en servidor. El almacenamiento de secretos y archivos nunca ocurre en GitHub público.

## Auditoría
Tabla privada para eventos mínimos de seguridad, sin texto documental ni datos de tarjetas. El rol de servicio tiene solo lectura e inserción de eventos. El propietario de la base conserva capacidad administrativa: no constituye registro inmutable frente a un administrador de base. Integración automática, retención, alertas y copias de seguridad corresponden al bloque 24.

## Pruebas
npm run test:security ejecuta pruebas de reglas puras, no sustituye las políticas SQL. supabase/tests/003_security_checks.sql comprueba permisos y restricciones estructurales.
Antes de cerrar el bloque: crear usuarios de prueba verificados de dos instituciones, cuentas individuales y roles internos; verificar con JWT reales que (a) los docentes ven saldo común pero no documentos ajenos, (b) usuarios externos no ven cuentas, licencias ni revisiones, (c) reportes vencidos y no completados se deniegan, (d) usuario anon y autenticado no modifican créditos ni descargan objetos directamente, (e) rol Control no accede a Negocios y viceversa, (f) MFA requerido y revocación efectiva, (g) FK impide referencias entre instituciones, (h) las operaciones normales siguen funcionando. No usar archivos reales.
El código no activa MFA ni reemplaza verificación de JWT y controles de endpoints futuros. No se ha ejecutado SQL en un servidor. El bloque permanece pendiente de integración y pruebas.
