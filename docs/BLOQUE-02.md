# Bloque 02 — base de datos y almacenamiento

Estado: preparación en repositorio; conexión y migraciones pendientes. No se creó ni modificó ningún proyecto remoto en este paso.

## Persistencia
- 001_core.sql: cuentas, membresías, licencias, créditos, revisiones, resultados y metadata institucional preliminar.
- 002_private_storage.sql: cuatro contenedores privados, registro de archivos, aislamiento de rutas por cuenta, relación revisión/cuenta, procedencia y derechos de reutilización para fuentes globales, ciclo de vida y controles de acceso.
- La tabla repository_documents de 001 es metadata previa. Los bytes y su ciclo de vida se gestionarán mediante file_assets; unificar la lógica del repositorio en bloque 07. No duplicar archivos.
- Límite técnico provisional por objeto: 20 MiB. No es el límite comercial de páginas, palabras o documentos; revisar antes del lanzamiento. Los PDF escaneados, texto extraído e índices tendrán su propio diseño en bloques posteriores.

## Conexiones
Web y Desktop utilizan la clave pública únicamente para autenticación y consultas autorizadas. Nunca exponer claves de servicio. El backend comprueba JWT, permisos y cuenta antes de firmar URLs de corta duración o descargar archivos. El servidor valida tamaño real, tipo, firma, nombre y contenido; no confiar en extensión. No cargar fuentes confidenciales a APIs externas sin autorización. Nunca emitir URLs permanentes públicas.

## Almacenamiento
fc-review-inputs: documentos de revisión.
fc-review-reports: PDF y Excel confidenciales.
fc-institution-memory: documentos autorizados de cada institución.
fc-global-sources: fuentes autorizadas para reutilización global, con registro de origen y derechos.
Todos privados, sin acceso directo general de anon/authenticated. La futura capa de servidor debe verificar también pertenencia y licencias para cada operación. El almacenamiento de objetos no es transaccional con PostgreSQL: usar estados, comprobación de existencia, eliminación compensatoria y limpieza periódica. Los campos de caducidad no borran archivos automáticamente. La política de conservación se definirá antes del lanzamiento.

## Activación y criterios de aceptación
1. Confirmar organización y disponibilidad real de proyecto exclusivo sin costo. No reutilizar proyectos de otras aplicaciones.
2. Crear FaroCheck solo si no hay cobros. Verificar estado ACTIVE_HEALTHY.
3. Aplicar las migraciones ordenadas y registrar su resultado. Ejecutar supabase/tests/002_storage_checks.sql.
4. Verificar carga/descarga privadas de un archivo de prueba, rechazo de accesos anon, aislamiento entre dos cuentas, saldos y conexiones. No usar documentos reales de clientes.
5. Configurar assets/config.js solo con URL y clave pública; secretos exclusivamente en entorno servidor. Mantener proveedores OAuth desactivados hasta bloque 04.
6. Verificar cuotas reales y alertas; nunca contratar recursos de pago sin autorización. Probar web y cliente mediante conexión real cuando corresponda.
7. Registrar evidencias y actualizar el estado del manifiesto. No cerrar bloque 02 hasta validar infraestructura.

El proyecto no existe en las conexiones revisadas. La organización disponible está en nivel gratuito con dos proyectos activos; se requiere decidir dónde crear FaroCheck y comprobar capacidad. No se tocarán los otros proyectos. Las migraciones y pruebas SQL aún no se han ejecutado.
