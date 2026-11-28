# Bloque 16 — FaroCheck Web
Portada renovada blanca/azul, responsive, acceso superior, navegación, ES/EN/PT, planes, instituciones, flujo previsto, FAQ y demo directa. Ejemplo de porcentajes ficticios marcado expresamente. No se habilita carga, análisis ni pagos. Precios y cupos pagos pendientes. Se conserva autenticación previa.
## GitHub Pages
Solo demostración estática durante desarrollo, no operar SaaS comercial allí. Configurar Settings > Pages > Source: GitHub Actions. El workflow manual pages-preview.yml publica únicamente dist/web, generado con npm run build:web y la allowlist, evitando servir archivos de backend y migraciones desde la raíz. Confirmar disponibilidad gratuita antes de ejecutarlo; no se ejecuta automáticamente. Ajustes y URL de publicación no verificados. Para venta usar hosting comercial autorizado. Nunca incluir claves privadas en config.js.
## Pruebas
Comprobaciones estáticas de IDs, anclas, referencias y catálogos, no pruebas de navegador. Ejecutar npm run test:web y npm run build:web. Verificar 320/375/768/1440 px, teclado, lector de pantalla, idioma, registro, acceso y demo en navegador. Sin servicio comercial activo.
