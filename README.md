# FaroCheck
Originalidad que genera confianza. Los 25 bloques del plan inicial están trabajados en código; el servicio comercial NO está operativo ni aprobado. Ver [auditoría y pendientes](docs/BLOQUE-25.md) y [puertas de lanzamiento](architecture/release-readiness.json).

## Demostración estática
Con Node.js 20 o superior, ejecutar `npm test` y `npm run build:web`. Publicar exclusivamente `dist/web` mediante GitHub Pages Actions (workflow manual pages-preview.yml). No publicar la raíz: expone código y migraciones que no pertenecen al paquete web. No usar GitHub Pages para operar el SaaS comercial; escoger alojamiento autorizado antes de vender. La URL publicada no está verificada; no ingresar datos reales en una demo. `assets/config.js` admite solo URL y clave publicable; nunca service_role. Las claves privadas permanecen en servidor.
## Arquitectura
Seis módulos: Web, Desktop, Core, Traducciones, Control y Negocios. Ver [arquitectura](docs/ARQUITECTURA.md), [requerimientos](docs/REQUERIMIENTOS.md), [plan maestro](docs/PLAN.md) y [manifiesto](architecture/manifest.json).
Una revisión incluye similitud e IA y un crédito solo al publicar ambos informes completos. Dos revisiones gratuitas por mes, sin acumulación. Licencias institucionales de 6/12 meses, saldo compartido. Precios comerciales pendientes. Las estimaciones no prueban autoría ni plagio.
## Integración
Crear proyecto Supabase exclusivo previa autorización de costo. Aplicar migraciones 001–018 en orden y probar aislamiento, concurrencia, créditos, pagos y almacenamiento. El proyecto no existe todavía. Integrar carga autorizada, worker, modelos validados, cobertura documental y staging privado. No usar finish_review para completar; la única ruta de éxito es fc_publish_report validada. Autenticación OAuth/MFA y pasarelas sin activar. Facturas SRI no implementadas. Desktop preparado para Windows x64, instalador no construido. Control y Negocios son privados, fuera del paquete web. `npm run check:release` falla mientras existan puertas pendientes; no sustituye controles de servidor. No generar cobros ni análisis comerciales antes de aprobación. 
[Runbook de recuperación](docs/RUNBOOK-RECUPERACION.md).
