# FaroCheck — plan maestro de 25 bloques

Cada bloque requiere implementación, integración, comprobación, documentación y registro de bloqueos antes de declararse cerrado. Las dependencias son secuenciales como mínimo. El prototipo previo no acredita módulos posteriores.

| Bloque | Fase | Entregable | Criterio de aceptación |
|---|---|---|---|
| 01 | 1 | Arquitectura y organización modular | Mapa de módulos, contratos, hoja de ruta, preservación del prototipo y verificación estática. |
| 02 | 1 | Base de datos y almacenamiento | Proyecto exclusivo autorizado; migraciones, almacenamiento privado, prueba de conectividad y límites de costo. |
| 03 | 1 | Seguridad y roles | Aislamiento institucional, roles, permisos de servidor y pruebas de acceso denegado. |
| 04 | 1 | Autenticación | Correo verificado, recuperación, Google y Facebook con credenciales reales y pruebas. |
| 05 | 1 | FaroCheck Traducciones | Catálogos reutilizables, ES/EN/PT, preferencia de idioma, traducción privada y adaptadores. |
| 06 | 2 | Core: coordinador | Cola, estados, adaptadores, prioridades, reintentos e idempotencia. |
| 07 | 2 | Memoria e índices | Fuentes autorizadas, deduplicación, índices y aislamiento de repositorios institucionales. |
| 08 | 2 | Bibliotecario inteligente | Recuperación selectiva, clasificación por tema/idioma y evaluación de relevancia. |
| 09 | 2 | APIs y cuotas | Conectores directos autorizados, cuotas, control de costo, fallos y trazabilidad. |
| 10 | 2 | Aprendizaje autónomo | Ingesta programada, derechos de uso, presupuesto, prioridad de clientes y evaluación. |
| 11 | 3 | Procesamiento documental | PDF, DOCX y TXT; validación, extracción, normalización y límites. |
| 12 | 3 | Antiplagio textual | Coincidencias verificadas, fragmentos, fuentes y porcentaje sin duplicados. |
| 13 | 3 | Paráfrasis y multilingüe | Comparación semántica y entre idiomas con pruebas y evidencia original. |
| 14 | 3 | Detección IA | Modelo validado por idioma, métricas de error y estimaciones honestas. |
| 15 | 3 | Revisión e informes | Ambos resultados completos, PDF/Excel confidenciales, código de verificación, no cobrar fallos. |
| 16 | 4 | FaroCheck Web | Portada comercial, navegación, responsive, idiomas y paquete público desplegable. |
| 17 | 4 | Panel del cliente | Historial, informes, saldo visible, estados de revisión y perfil. |
| 18 | 4 | Planes individuales | Dos revisiones gratuitas mensuales, pago por uso, suscripción y reglas de consumo. |
| 19 | 4 | Licencias institucionales | Semestral/anual, cuentas múltiples, saldo compartido, recargas, consumo por docente. |
| 20 | 4 | Pagos y facturación | Pasarelas verificadas, webhooks idempotentes, reembolsos y normativa aplicable. |
| 21 | 5 | FaroCheck Desktop | Instalador Windows autorizado, autenticación segura, informes, saldo y actualizaciones. |
| 22 | 5 | FaroCheck Control | Fuentes, cuotas, almacenamiento, modelos, aprendizaje, costos y precisión. |
| 23 | 5 | FaroCheck Negocios | Usuarios, instituciones, planes, ingresos, pagos, facturación y estadísticas. |
| 24 | 5 | Diagnóstico y recuperación | Alertas, errores, reintentos, auditoría, copias de seguridad y recuperación. |
| 25 | 5 | Integración y preparación comercial | Pruebas funcionales, seguridad, calidad, carga, costos y hosting comercial autorizado. |

Estado operativo: consultar architecture/manifest.json. Los servicios externos y pruebas reales todavía no están habilitados.
