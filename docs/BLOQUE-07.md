# Bloque 07 — Memoria e índices

Estado: implementación en código, no hay base de datos FaroCheck conectada ni fuentes reales indexadas.

## Memoria propia
- Catálogo de fuentes con activo privado, título, URL y derechos de reutilización para fuentes globales, referencia de autorización, idioma, temas, fecha y huella SHA-256.
- Memoria global exclusivamente de activos fc-global-sources autorizados. El acceso público de una página no demuestra permiso para almacenar texto; el servicio de adquisición del bloque 09 deberá verificar y documentar derechos antes de marcar el activo disponible.
- Memoria institucional exclusivamente de activos fc-institution-memory y autorización de administrador verificado de la misma institución. No se aceptan archivos de revisión individual ni se comparten hashes privados entre cuentas. No incorpora documentos de clientes automáticamente.
- Índices PostgreSQL GIN sobre fragmentos (búsqueda textual) y temas, B-tree para ámbito/idioma y deduplicación exacta mediante SHA-256 del texto normalizado. El texto queda indexado en PostgreSQL; los bytes originales siguen en almacenamiento privado. La deduplicación no es detección de paráfrasis.
- Los duplicados activos del mismo ámbito reutilizan el documento canónico. En esta versión no se registran URL alternativas de un duplicado; la fuente canónica conserva su procedencia. Si caduca o pierde autorización, no se usa; reconciliar fuentes alternativas y ciclo de vida en bloque 09. No duplicar contenido para ahorrar espacio.

## Recuperación
El RPC de búsqueda solo se concede a service_role y exige un trabajo de revisión vigente, token de arrendamiento y membresía; verifica licencia institucional activa. Deriva la cuenta del trabajo, no del cliente. Devuelve exclusivamente candidatos globales o de la institución correspondiente, con texto original normalizado y posiciones. Consulta palabras mediante índice textual simple, ordena por relevancia y permite filtros por idioma y tema. El bibliotecario del bloque 08 elegirá consultas cortas, filtros y estrategias para mejorar recuperación. Los resultados son candidatos y no una coincidencia verificada por sí mismos. No se generan porcentajes ni informes aquí.

## Capacidad y privacidad
Límites técnicos provisionales: 250.000 caracteres Unicode por texto indexado, ventanas de hasta 1.200 caracteres con solapamiento de hasta 150, hasta 100 candidatos por consulta. Rechazar exceso, nunca truncar silenciosamente una revisión. La extracción documental y segmentación por palabras se completarán en 11–12. La búsqueda semántica y multilingüe con embeddings/pgvector se integrará en 13 tras seleccionar un modelo; no está activada en este bloque.
Los datos privados permanecen en esquema fc_private; sin acceso directo de clientes ni lectura directa de tablas por service_role. Las funciones privilegiadas solo se llaman desde backend de confianza. La desactivación borra fragmentos indexados; no borra automáticamente el objeto ni metadatos, y no garantiza eliminación de copias de seguridad. El ciclo de retención, auditoría, derechos, eliminación integral y cuotas de almacenamiento debe integrarse antes de producción. No adquirir nuevas fuentes si no existe permiso ni capacidad disponible.

## Verificación
Ejecutar npm run test:memory y npm test. Aplicar migraciones 001–005 en proyecto dedicado y ejecutar supabase/tests/005_memory_checks.sql. Probar con activos sintéticos autorizados: deduplicación concurrente global e institucional, separación entre dos instituciones y un usuario individual, rechazo de activos no autorizados/privados, trabajo vencido/token incorrecto, licencia vencida, revocación, búsqueda indexada y EXPLAIN ANALYZE con volumen creciente. Verificar integridad de texto extraído respecto al objeto y normalización de offsets, medir almacenamiento y latencia antes de producción. No se han ejecutado pruebas SQL ni consultas reales. Los datos y resultados de las pruebas JS son sintéticos.
