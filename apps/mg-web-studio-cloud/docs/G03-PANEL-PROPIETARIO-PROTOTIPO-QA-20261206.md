# G03 · Panel de incidentes para propietario — prototipo QA offline
**Fecha:** 2026-12-06 · **Estado:** `OWNER_PANEL_OFFLINE_DEMO_PASS` (solo esta demostración) · **V67:** 0/32 aprobaciones formales · **Producción:** NO_GO.

## Alcance y disponibilidad
Se creó y entregó **en el chat** el ZIP `MGDS_G03_PANEL_PROPIETARIO_QA_2026-12-06.zip`, SHA-256 `c9b802f59006029e3664ba68c3817aaecfa992eee20e4198729be40ee5c5dc45`. El **ZIP fuente no se incorporó a este repositorio** ni se desplegó como sitio, de modo que la documentación no debe confundirse con una funcionalidad conectada de MG Web Studio. Contiene `index.html`, `model.js`, `app.js`, `model.test.cjs`, `test_browser_qa.py`, `README.md` y vistas de escritorio/móvil.

## Qué hace en demo
- Cuatro casos **ficticios** A1/A2, con contadores pendientes/en revisión/resueltos, filtros y fichas de incidentes.
- Flujo local `PENDIENTE_QA -> EN_REVISION_QA -> RESUELTO_QA`; permite reabrir. Solo motivos de cierre de catálogo, nunca texto libre identificativo.
- Control de versión por incidente que rechaza duplicados, transiciones inválidas y versiones obsoletas.
- Exportación voluntaria de JSON con eventos simulados y advertencias explícitas de NO_GO.
- Diseño responsive de MG Digital Solutions, responsable principal etiquetado `Propietario`, suplente NO DESIGNADO.

## Evidencia
- Modelo JS ejecutado con Node 22 `node --test model.test.cjs`: **18/18 PASS, 0 fallos**.
- Verificación de UI con Chromium headless: render escritorio/móvil, seleccionar incidencia, tomar en revisión, resolver, filtrar, exportar JSON, reset y **sin errores JS**.
- Navegación externa a `file://` / loopback bloqueada por el entorno de pruebas; el ensayo de navegador cargó HTML/JS locales en memoria mediante Playwright `set_content` + `add_script_tag`. NO demuestra instalación en hosting ni publicación web.

## Límites de seguridad que impiden activación
**No hay autenticación ni MFA, backend, DB, PostgreSQL, Supabase, almacenamiento local persistente o acceso de red**. Los cambios se pierden al refrescar; `Propietario` no es una identidad verificada; `RESUELTO_QA` no es acuse o solución real. Cero WhatsApp/correo enviados. Las pruebas estáticas comprueban que el código de interfaz no usa `fetch`, `WebSocket`, `XMLHttpRequest`, `localStorage` ni `sessionStorage`; este chequeo no es auditoría exhaustiva. El panel no recibe información personal de usuarios.

**Integración futura requiere** sesión autoritativa/MFA, autorización servidor para owner, lectura segura de incidentes reales y outbox, auditoría persistente, prueba de autorización cruzada y revisión independiente. Es incorrecto publicar el HTML y presentarlo como panel autenticado.

**Estado canónico:** OBS-04 PENDING, V67 0/32 formal, PR #7 DRAFT, producción NO_GO. Sin alteraciones en main, Supabase, Lovable o datos productivos.
