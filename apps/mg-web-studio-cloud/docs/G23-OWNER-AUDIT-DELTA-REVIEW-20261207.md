# G23 — Registro íntegro de cambios OWNER e identidades inmutables (solo laboratorio)

**Fecha de trabajo:** 2026-12-07 (America/Guayaquil); GitHub Actions puede fechar el resultado en UTC del día 8.
**Proyecto relacionado:** MG WEB STUDIO AUTH QA (`tbfhiqkivsoeuudlpkgi`).
**Rama:** `qa/mg-g23-owner-audit-complete-deltas-20261207`.
**Clasificación:** `DISPOSABLE-ONLY`, `NO_GO`, `NO_DEPLOY`.

## Resultado de ejecución confirmado

**GitHub Actions:** [G23 #47980588385](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47980588385) finalizó `completed/success` con **234/234 pruebas aprobadas y cero fallidas**: 190 de G20/regresiones, 12 de G21, 16 del verificador G22 y 16 nuevas de G23 sobre PostgreSQL 17 real **desechable**. Se aplicó G23 en el contenedor únicamente **después de superar** las pruebas de G20, G21 y G22.

Se comprobaron cambios de `allowed_actions`, fechas de vigencia y sus valores previos; restricción de identidad (usuario/organización/sitio), creación inmutable, revocación definitiva, rollback y ausencia de nuevos privilegios SQL. El esquema sigue usando `SECURITY INVOKER`. **G22 no certifica todavía el contenido ampliado de G23**; se requiere un contrato firmado v2 antes de una auditoría externa real.

**Estado independiente de Supabase QA comprobado solo con `SELECT`:** `MG WEB STUDIO AUTH QA` está `ACTIVE_HEALTHY`, con 1 usuario QA, 1 TOTP verificado, 0 sesiones activas; roles/esquema `mg_qa_owner_permissions` no instalados. La PR #7 sigue DRAFT, sin fusión.

## A. Hallazgos previos y correcciones de alcance

G22 detectó que G21 no conservaba acciones ni fechas de autorización antes/después de un cambio; además permitía actualizar claves `subject`, `organization_id` o `site_id` mediante el rol `mg_qa_owner_maintainer`. Esto permitía que el registro no identificara fielmente qué permiso se cambió y a quién pertenecía antes.

El script `qa/g23-owner-audit-complete-deltas-disposable.sql` **solo se aplica a un contenedor PostgreSQL 17 de CI después de G20 y G21**, con rol y contraseñas ficticios. **No es una migración de Supabase**.

**OBS-G22-01 (subsanado en diseño G23, pendiente de aceptación en QA real):**
- Incorpora exactamente nueve columnas al audit `old_allowed_actions`, `new_allowed_actions`, `old_not_before`, `new_not_before`, `old_not_after`, `new_not_after`, `old_subject`, `old_organization_id`, `old_site_id`.
- Cambia el trigger de auditoría mediante `CREATE OR REPLACE FUNCTION ... LANGUAGE plpgsql SECURITY INVOKER`, con transacción compartida con la operación ficticia de laboratorio.
- Prohíbe modificar `subject`, `organization_id`, `site_id`, `created_at` y `"role"` de un vínculo OWNER existente.
- Tras una revocación definitiva (`revoked_at IS NOT NULL`), impide reactivación y también cambios posteriores a las acciones, fechas y marca de revocación.
- Las filas históricas generadas por G21 conservan valores NULL en los campos nuevos; **no se inventan ni reconstruyen acciones previas**. Se requiere una política DBA para migración histórica o retención de registros incompletos, y ninguna decisión de autorización debe apoyarse en datos inexistentes.

**Cobertura aún limitada:** G23 no valida quién puede asumir el rol `mg_qa_owner_maintainer`, no realiza doble aprobación de altas o revocaciones, no prueba TLS remoto de G19, y no integra sesión/identidad/MFA real con una transacción de negocio.

## B. Bloqueos no resueltos: independencia y custodia

**OBS-G22-02 (ABIERTO):** G21 requiere `GRANT INSERT` al mantenedor sobre `owner_change_audit`, porque el trigger usa `SECURITY INVOKER`. G23 deliberadamente **no amplía privilegios** ni introduce `SECURITY DEFINER`. El mantenimiento puede seguir insertando un asiento ficticio directamente. El log sigue siendo manipulable por ese principal y por administradores de la base. No declarar que el audit es WORM ni independiente.

**OBS-G22-03 (ABIERTO):** el verificador Ed25519 de G22 valida una estructura sintética con campos `previousActive/currentActive` y revocación, **pero no firma todavía los campos `old/new_allowed_actions`, ni fechas de vigencia** de G23. Aunque G23 registre esos datos, la cadena G22 no los protege criptográficamente; antes de emplearla en un producto real se requiere **contrato de evidencia v2** que obligue a firmar todas las diferencias y sus identidades, además de un capturador independiente, reconciliación de transacciones confirmadas, detección de huecos/duplicados y registro externo de último checkpoint.

**Propuesta para auditoría independiente, NO INSTALADA:** exportador autorizado con lecturas mínimas y autenticación mutua/TLS, captura de únicamente eventos de transacciones **confirmadas**, cola duradera con reintentos e idempotencia, comparación de cambios con estado autorizado y almacenamiento inmutable/WORM o equivalente. Clave privada de firma y almacenamiento de comprobantes bajo un administrador de Seguridad distinto al mantenedor OWNER y al DBA de origen. Mantener huella de comprobantes, sellos temporales verificables, rotación de claves, retención y eliminación conforme a política de privacidad y auditoría. Control externo de secuencia y de pérdida de eventos; una simple firma de lotes elegidos por el mantenedor no demuestra completitud.

**OBS-G22-04 (ABIERTO):** la revocación de una sesión de Supabase Auth no queda automáticamente coordinada con el `COMMIT` de una operación comercial. G23 no altera este hecho. Las puertas V98 y V67 permanecen cerradas.

## C. Pruebas y orden del laboratorio

`tests/g23-owner-audit-complete-deltas-pg17.test.cjs` ejecuta pruebas SQL reales únicamente con `CI=true`, `G23_DISPOSABLE_ONLY=1` y `PGHOST=127.0.0.1`; rechaza conexiones y variables de proyectos alojados. Los ensayos comprueban columnas nuevas, valores previos y posteriores, fechas de vigencia, acciones concedidas/retiradas, identidad inmutable, reversión de transacciones, bloqueo tras revocación, RLS y ACL sin nuevos privilegios.

Orden del workflow:
1. Levantar PostgreSQL 17 en GitHub Actions con roles y datos *sintéticos*, aplicar G20, aprobar **190 pruebas anteriores**.
2. Aplicar G21 al laboratorio, aprobar **12 pruebas anteriores**.
3. Ejecutar el preflight G22 que documenta **0 de 9 campos** en el diseño original y las **16 pruebas de firma offline**.
4. Aplicar G23 **solo al mismo contenedor temporal** y comprobar el nuevo esquema y trigger en **16 pruebas de G23**.
5. La expectativa de este paquete es **234/234 pruebas, 0 fallos**, contando 190+12+16+16. Confirmar los valores mediante los logs CI antes de reportar PASS.

**Sin escrituras ni migraciones en Supabase QA**. No hacer `supabase migration new` para un cambio alojado mientras falten revisiones y aprobación explícita; verificar primero la versión vigente de Supabase CLI y sus flags.

## D. Lista de revisión y puertas para futura QA real

| Revisión requerida | Resultado necesario | Estado |
| --- | --- | --- |
| Propietario funcional | Definir quién concede/retira OWNER por organización y sitio; recuperación tras revocación | PENDIENTE |
| DBA independiente | Revisar G23 DDL, claves inmutables, integridad de registro histórico, trigger, RLS/ACL | PENDIENTE |
| Seguridad independiente | Resolver `OBS-G22-02`, separación de custodios y protección de clave de auditoría | PENDIENTE |
| Auditoría externa | Diseñar contrato firmado v2 con *acciones y fechas*, exportador confiable y WORM | PENDIENTE |
| QA real | Autorizar instalación concreta, respaldos, credenciales de mínimo privilegio y pruebas TLS | NO INSTALADO |
| V98 | Fuentes reales y coherentes de JWT, sesión viva, MFA reciente y OWNER + anti-race antes de COMMIT | NO_GO |
| V67 / OBS-04 | Cerrar 32 controles formales con evidencia independiente | 0/32, PENDIENTE |
| PR #7 y producción | Revisión/fusión final y despliegue solo tras aprobación formal | DRAFT, NO_GO |

Supabase AUTH QA conserva la cuenta y TOTP ya verificados. No se habilitan funciones comerciales, PayPhone, facturación electrónica, FINZY o BAZAR, ni se ejecutan tareas en producción desde este expediente.

## E. Archivos que puedes revisar

- `qa/g23-owner-audit-complete-deltas-disposable.sql`: cambios SQL propuestos, **no desplegables**.
- `tests/g23-owner-audit-complete-deltas-pg17.test.cjs`: pruebas de PostgreSQL 17 en contenedor temporal.
- `.github/workflows/mg-g23-owner-audit-disposable.yml`: CI con regresiones y guardas para no tocar Supabase real.
- `docs/G23-OWNER-AUDIT-DELTA-REVIEW-20261207.md`: este informe.
- `server/g22-independent-audit-checkpoint.cjs`: verificador criptográfico offline de la etapa anterior; **aún no cubre las diferencias G23**.

Referencias: https://supabase.com/docs/guides/database/postgres/row-level-security · https://supabase.com/docs/guides/database/postgres/triggers · https://supabase.com/changelog.md .
