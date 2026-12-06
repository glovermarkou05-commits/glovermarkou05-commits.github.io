# G03 — Adaptador de gestión de incidentes del propietario con MFA (QA)
**Fecha:** 2026-12-06 · **Estado:** `PRIVATE_V98_PG17_QA_PASS` · **Producción:** NO_GO · **V67 formal:** 0/32.

## Qué se construyó
Tres recursos, **exclusivos de QA** y separados de la aplicación productiva:
- `qa/g03-owner-panel-mfa-disposable-only.sql`: tablas privadas `owner_workflow` y `owner_audit`, rol de base de datos sintético limitado (`mg_g03_qa_panel_owner`). Cambios válidos por versión. Motivos de resolución de catálogo. No se concede DELETE, DDL ni privilegios de superusuario.
- `qa/g03-owner-panel-private-mfa-adapter.cjs`: métodos privados `list({signal,status})` y `change({windowIndex,signal,version,action,resolutionCode})`. Exige V98 `readTrustedAssurance` obtenido de proveedores de backend confiables. El identificador del propietario se configura solo del lado servidor; no lo acepta desde el navegador. Utiliza un token proporcionado por callback servidor y **nunca lo registra en las tablas de incidentes**.
- `tests/g03-owner-panel-v98-pg17-qa.test.cjs`: **21 pruebas**, incluyendo identidad, AAL2, sesión vigente, segundo chequeo antes de COMMIT, rollback, control de versiones, reabrir, transacción con COMMIT incierto, permisos y concurrencia.

Workflow `.github/workflows/mg-g03-owner-mfa-pg17-qa.yml`.
**Evidencia:** [GitHub Actions #47701390951](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47701390951) terminó `completed/success`, **21 PASS / 0 FAIL**, contra PostgreSQL 17.11 **real y desechable**. El rol y los cuatro incidentes son sintéticos; el contenedor se elimina al terminar.

## Límites de la prueba: no confundir con integración productiva
1. **La verificación MFA fue simulada mediante proveedores inyectados de V98.** No se obtuvo una sesión Supabase real, ni se probó TOTP real, `getUser` real, firma JWT ni revocación linealizable. No extrapolar esta prueba a V135.
2. **La interfaz HTML del ZIP anterior sigue siendo DEMO OFFLINE**; todavía no llama a este adaptador, que tampoco escucha HTTP ni expone una ruta pública. Una web estática no equivale a backend autenticado.
3. Las operaciones son `PENDIENTE_QA -> EN_REVISION_QA -> RESUELTO_QA -> PENDIENTE_QA`. Es una auditoría de prueba, **no un acuse humano real**. Nunca se enviaron alertas, correos, WhatsApp ni datos comerciales.
4. Dos comprobaciones MFA antes y al final de una transacción reducen riesgo de caducidad, pero no hacen atómica una revocación remota de Auth con COMMIT PostgreSQL; ante COMMIT de resultado desconocido se deniega y no se reintenta automáticamente.
5. La tabla de auditoría es una **tabla SQL con privilegios restringidos**, no un journal criptográficamente inmutable ni prueba independiente. La base y las contraseñas son ficticias de CI.
6. No se alteraron módulos protegidos V63–V66 ni V98/V135 originales. Nada está montado en producción, GitHub Pages, Supabase, Lovable, Meta o Resend.

## Controles antes de conectar la pantalla de verdad
- Integrar el verificador Supabase real en un servicio backend privado, con autorización **específica de propietario** y MFA vigente. El sujeto del propietario debe proceder de un secreto/registro administrado de forma segura, nunca un campo editable del cliente.
- Crear migraciones y roles específicos en un proyecto QA autorizado y revisado, sin reutilizar roles demo ni colocar claves en el navegador. Requerirá autorización diferenciada para acceso/migraciones del backend.
- Diseñar endpoint detrás de HTTPS/proxy confiable y sesión/cookie segura, CSRF, límites de tasa, auditoría y control de filtración entre organizaciones. Ejecutar pruebas de denegación con actores reales QA, revocación y concurrencia.
- Adaptar `index.html/model.js/app.js` del prototipo para leer el contrato del backend **solo después** de la prueba del punto anterior; hasta entonces la demo debe seguir usando casos ficticios.
- Revisión técnica humana independiente y V67 formal. Mantener gestión personal de incidentes y **sin suplente designado**, sin prometer cobertura 24/7.

**Estado:** OBS-04 `PENDING`, V67 **0/32** aprobaciones formales; PR #7 **DRAFT**; producción `NO_GO`.