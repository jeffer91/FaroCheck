# Bloque 06 — FaroCheck Core: coordinador
Implementación inicial del coordinador y cola durable en código. No hay servicio desplegado ni análisis reales.

## Componentes
- modules/core/coordinator.mjs: trabajador de una tarea; invoca adaptadores de carga, búsqueda, similitud, IA y publicación en ese orden. Exige resultados validados y publicación confirmada; no genera números por sí mismo.
- modules/core/queue-adapter.mjs: conexión RPC con cliente de servidor de confianza.
- supabase/migrations/004_core_queue.sql: cola privada PostgreSQL, referencia a revisión/cuenta, idempotencia por revisión y solicitud de aprendizaje, prioridad de revisiones listas, claim con SKIP LOCKED, token de arrendamiento, máximo tres intentos, espera de reintento y recuperación de arrendamientos vencidos. Sin datos textuales ni secretos en cola.
- tests/core.test.mjs y supabase/tests/004_queue_checks.sql: pruebas unitarias con adaptadores simulados explícitamente y comprobaciones de estructura SQL.

## Reglas de integración
El servidor autentica, autoriza y reserva una revisión antes de encolarla. Una reserva de 30 minutos ya existe en 001; el arrendamiento de trabajo es de 5 minutos. Estos son parámetros técnicos provisionales, no tiempos de entrega prometidos. El trabajador debe reconciliar trabajos ya publicados sin cobrar de nuevo. El futuro publicador (bloque 15) debe verificar token vigente y autorización, hacer publicación de informes/resultados y cargo idempotentes, y confirmar éxito durable. La operación de cola por sí sola NO protege los efectos externos de un trabajador vencido; antes de producción implementar transacción de publicación con fencing, heartbeat/renovación o fragmentación acotada, límites de tiempo, manejo de archivos temporales y recuperación de huérfanos entre reserva y enqueue. No usar los adaptadores simulados para clientes.
El trabajador de aprendizaje solo acepta temas públicos, sin cuenta ni documento, y requiere adaptador de fuentes autorizadas. Programación periódica, cuotas transaccionales y reserva de capacidad para clientes corresponden a 09–10. Orden de cola no interrumpe un aprendizaje ya iniciado.
Los fallos transitorios explícitos (cuotas, dependencia no disponible) permiten reintento acotado. El fallo terminal de revisión libera reserva por finish_review(false). Los registros incluyen identificadores, estados y códigos predefinidos, no textos privados ni mensajes de proveedores. El código exige adaptadores reales para operar y no añade gastos. Validar la calidad y la procedencia de fuentes en los bloques 07–14.

## Verificación pendiente
Aplicar 001–004 a proyecto exclusivo; ejecutar comprobaciones SQL y pruebas concurrentes con dos workers, idempotencia, prioridad, expiración, último intento, pérdida de lease, liberación de crédito, reconciliación después de publicación y permisos anon/authenticated. Ejecutar npm test y prueba de integración de los adaptadores reales antes de cerrar. No se ha ejecutado la migración ni se ha desplegado un worker. Los bloques 02–05 conservan sus pendientes.
