# FaroCheck — arquitectura base (bloque 01)

Marca Faro; producto FaroCheck. Repositorio jeffer91/FaroCheck. Estrategia elegida: monolito modular inicialmente, con fronteras de servicio explícitas para poder separar procesos y escalar sin reescribir clientes. No se contratan recursos en este bloque.

## Estructura
- index.html y assets/: prototipo web existente, conservado en la raíz por compatibilidad con GitHub Pages. modules/web/ documenta su frontera.
- desktop/: cliente Electron preliminar existente. modules/desktop/ define sus responsabilidades.
- modules/core/: coordinador, fuentes, memoria, comparación y detección IA (implementaciones futuras).
- modules/translations/: catálogos y motor de traducción compartido (futuro).
- modules/control/: administración técnica, restringida a administradores autorizados (futuro).
- modules/business/: servicios de cuenta, licencias, pagos y administración comercial (futuro).
- modules/shared/: contratos de infraestructura y límites comunes.
- supabase/: migraciones de servidor; nunca publicar credenciales privadas.
- architecture/manifest.json: inventario, dependencias, exposición y roadmap canónico.
- scripts/: comprobación y compilación estática sin dependencias de terceros.

## Fronteras
Web y Desktop llaman servicios HTTPS autenticados. No acceden directamente a secretos, documentos de terceros ni funciones de reserva/finalización privilegiadas. Los paneles administrativos requieren autorización del servidor; ocultar una ruta no es una medida de seguridad. Control puede cambiar configuración autorizada de proveedores, no alterar saldos o pagos. Negocios gestiona transacciones y créditos sin poder leer documentos confidenciales por defecto. Core analiza; no acredita pagos. Traducciones conserva catálogos públicos revisados y mantiene datos privados aislados; no envía texto confidencial a servicios externos sin autorización y condiciones compatibles.

## Contratos
Versionar interfaces, estados, esquemas y adaptadores. Las llamadas de proveedor se realizan del lado servidor. Cada revisión tiene identificador idempotente, cuenta, usuario, estado y dos resultados verificables. Reserva temporal y finalización transaccional. Un solo crédito tras éxito; errores liberan la reserva. No emitir informes parciales ni inventar datos. Los resultados deben explicar limitaciones materiales sin sustituir análisis por avisos genéricos. Las APIs, bases de datos, modelos y almacenamiento se conectarán mediante adaptadores, no mediante dependencias directas de la interfaz.

## Datos y costos
Memoria global de fuentes autorizadas y memoria aislada por institución; nunca agregar documentos particulares automáticamente. Registrar procedencia y derechos de reutilización. Guardar claves privadas únicamente en secretos de servidor. Las cuotas gratuitas son finitas: priorizar revisiones de clientes sobre aprendizaje autónomo; detener o encolar sin gasto cuando se agoten. Ningún servicio de pago sin autorización. No usar bases de datos de otras apps.

## Publicación
El prototipo puede seguir funcionando desde la raíz en GitHub Pages. El comando npm run build:web crea dist/web usando una lista explícita de archivos públicos, compatible con subruta /FaroCheck/ y futuro dominio. Publicar ese directorio mediante un workflow de Pages en una etapa posterior. GitHub Pages no debe emplearse para explotación comercial SaaS; migrar a hosting autorizado antes de vender. El repositorio es público: no subir datos reales, secretos, archivos privados ni informes. No se ha cambiado la configuración de Pages ni publicado infraestructura nueva.

## Criterio para cerrar bloques
Registrar implementación, evidencia, pruebas, bloqueos y cambios en el manifiesto. No declarar operativos servicios sin credenciales ni pruebas. El bloque 01 se limita a arquitectura y comprobaciones estáticas; no valida funcionamiento de motores, OAuth, pagos, SQL o instalador. Ver docs/REQUERIMIENTOS.md y docs/PLAN.md.
