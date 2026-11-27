# Bloque 08 — Bibliotecario inteligente

Estado: lógica de recuperación local implementada, pendiente de integración con la base de datos e índices reales.

## Flujo
1. Detecta idioma español, inglés o portugués mediante palabras funcionales; si no hay evidencia suficiente devuelve und (indeterminado). Acepta indicación de idioma del extractor de confianza.
2. Clasifica hasta tres temas de diez disciplinas por vocabulario. Las etiquetas y las puntuaciones son heurísticas, no un modelo entrenado ni una probabilidad calibrada.
3. Construye consultas textuales cortas a partir de distintas regiones del documento, combinando pares de palabras, términos distintivos y términos frecuentes. Usa filtros temáticos/idioma como complemento, no como barrera para todas las consultas.
4. Consulta únicamente el adaptador privado de memoria del bloque 07, con contexto del trabajo autorizado. Nunca transmite palabras del documento a una API externa. El RPC aplica aislamiento por institución y token de trabajo vigente.
5. Ordena candidatos por coincidencias de términos, número de consultas que recuperaron el fragmento y relevancia del índice; elimina duplicados por documento y ordinal, conserva texto original y coordenadas. Devuelve candidatos, clasificación y diagnósticos internos.
6. Devuelve un error reintentable si falla la base, sin convertir fallos en ausencia de coincidencias.

## Parámetros provisionales
24 consultas por revisión local, 20 candidatos por consulta, 100 candidatos finales; límites configurables con máximos de 60, 50 y 200. Muestreo acotado, no búsqueda exhaustiva. El motor antiplagio del bloque 12 verificará y medirá coincidencias sobre los candidatos; no se emiten porcentajes aquí. El bloque 09 agregará adquisición autorizada y cuotas, el 13 recuperación semántica/multilingüe. Los nombres propios, textos mixtos, taxonomía y falsos negativos deberán evaluarse con corpus reales ES/EN/PT.

## Integración con el coordinador
createLibrarian({memory:createMemoryAdapter(rpc)}).retrieveSources es compatible con el contrato actual del coordinador. verified significa respuesta de candidatos estructuralmente validada desde memoria confiable, no coincidencia demostrada. diagnostics.externalCoverage y semanticCoverage son false: esta implementación no es suficiente para publicar un informe comercial. El integrador deberá combinar mecanismos de búsqueda y verificación, conservar alcance, y rechazar publicación si no se cumplen criterios de aceptación. No inventar fuentes o porcentajes ni cobrar un análisis fallido.
Se registra únicamente ID de trabajo, cantidad de consultas/candidatos y método, sin textos ni datos personales. Las métricas históricas de utilidad y aprendizaje de estrategias se integrarán en bloques 10 y 22. No se activa ningún proveedor de pago.

## Pruebas
npm run test:librarian incluye detección de idioma, clasificación, límites, cobertura de regiones, ranking, duplicados, autorización, telemetría y fallos. Ejecutar npm test y pruebas con SQL real tras crear el proyecto exclusivo. Medir recall@k con coincidencias conocidas, precisión de clasificación por idioma, latencia, uso de índices EXPLAIN ANALYZE y aislamiento entre dos instituciones. Los casos sintéticos no demuestran precisión comercial. No se han realizado consultas a una base de datos ni se ha desplegado el bibliotecario.
