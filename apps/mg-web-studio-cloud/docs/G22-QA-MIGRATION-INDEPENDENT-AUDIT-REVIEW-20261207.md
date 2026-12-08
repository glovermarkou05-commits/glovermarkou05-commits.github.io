# G22 — Expediente de aprobación técnica: OWNER, auditoría independiente y migración QA

**Corte de trabajo:** 7 de diciembre de 2026 (Ecuador) / ejecución CI puede figurar 8 de diciembre UTC.
**Proyecto único:** `MG WEB STUDIO AUTH QA`, ref `tbfhiqkivsoeuudlpkgi`.
**Rama aislada:** `qa/mg-g22-independent-audit-review-20261207`.
**Clasificación:** `REVIEW_ONLY / NO_GO / NO_DEPLOY`.

## 1. Antecedentes comprobados y límites

- **G14/G16/G17**: el propietario realizó pruebas reales de TOTP, JWT firmado AAL2 y rechazo observado de `GET /user` después de logout. No constituyen una autorización transaccional V98.
- **G18/G19**: se implementaron contratos y lectores `OWNER` simulados. No existe un almacén OWNER real conectado a Supabase.
- **G20**: PostgreSQL 17 desechable y regresiones, **190/190** PASS, sin instalación en Supabase.
- **G21**: PostgreSQL 17 desechable y regresiones, **202/202** PASS (190 del baseline + 12 de ciclo y auditoría), sin integración con Supabase real. Su auditoría es interna y no tiene garantías independientes de inmutabilidad ni procedencia.
- **Preflight G22 de solo lectura**: el proyecto Supabase QA conserva un usuario temporal, un TOTP verificado, 0 sesiones y **no** tiene instalados `mg_qa_owner_permissions`, `mg_qa_owner_reader` o `mg_qa_owner_maintainer`. La PR #7 sigue DRAFT.

## Evidencias ejecutadas G22 y último estado de QA

**GitHub Actions:** [G22 #47969389309](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47969389309) terminó `completed/success` con **218 de 218 tests aprobados, 0 fallidos**: 190 regresiones G20 y anteriores, 12 pruebas reales G21 en PostgreSQL 17 desechable y 16 casos G22 de firma y manipulación sintética. El preflight SQL del contenedor confirmó la brecha de auditoría: **0 de los 9 campos de diferencias de privilegios propuestos están en G21**. Esto es un hallazgo bloqueante, no una prueba de producción.

**Supabase QA (solo lectura):** la ejecución exacta de `qa/g22-owner-audit-readonly-preflight.sql` confirmó `database_name=postgres`, `replica=false`, esquema OWNER inexistente, rol lector inexistente, rol mantenedor inexistente, tablas OWNER inexistentes, `audit_privilege_delta_fields_present=0` y 0 funciones `SECURITY DEFINER` en el esquema OWNER (porque aún no existe). Se conservó el usuario QA y factor TOTP existente.

**Advisors de seguridad:** Supabase indicó **WARN** `auth_leaked_password_protection` — `Leaked Password Protection Disabled`. Esta configuración es independiente de G22, pero debe revisarse antes de dar acceso a usuarios reales. No se cambió Auth; referencia: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection .

**Historial de migraciones actual del QA consultado:** solo se devolvió `20261105003921` (`mg_web_studio_v134_qa_private_mfa_locked_roles`). No existe entrada de migración OWNER G20/G21/G22 en el proyecto alojado.

## 2. Hallazgos bloqueantes para migración

**OBS-G22-01 · Cobertura insuficiente de la auditoría G21.** La tabla `owner_change_audit` únicamente conserva `subject`, `organization_id`, `site_id` **nuevos**, `database_actor`, operación, `old/new active`, `old/new revoked_at` y hora. No guarda **antes y después de `allowed_actions`**, `not_before/not_after` ni las claves originales de una relación modificada. Por tanto **no permite reconstruir qué privilegios cambian** en un `UPDATE`. Además el rol mantenedor de laboratorio puede actualizar campos identificadores `subject`, `organization_id` o `site_id`. No instalar esta propuesta sin bloquear modificaciones de claves, añadir auditoría diferencial completa y revisar controles de integridad.

**OBS-G22-02 · Auditoría manipulable por el mismo mantenedor.** En G21 el rol `mg_qa_owner_maintainer` tiene permiso `INSERT` directo sobre `owner_change_audit` para que el trigger `SECURITY INVOKER` funcione. Ese rol podría insertar eventos artificiales si se compromete. RLS no prueba que un evento proviniera de un cambio verdadero. Un DBA/superusuario también podría cambiar esos datos. El historial existente no es una fuente independiente.

**OBS-G22-03 · Falta emisor/fuente de eventos confiable.** Antes de desplegar se necesita un recopilador fuera del dominio de confianza del mantenedor y de la base origen, capturando transacciones **confirmadas**, con política de integridad y retención, registro de interrupciones y reanudación, monitoreo de huecos y comparación con resultados autoritativos. Ningún flujo de ingesta, almacén WORM ni test de entrega real está instalado.

**OBS-G22-04 · Falta bloqueo intersistema de revocación.** La verificación de TOTP AAL2, el rechazo de token por `GET /user` y la lectura `OWNER` no demuestran que una revocación de Supabase Auth y un COMMIT comercial sean atómicos. V98 y V67 permanecen `NO_GO`.

**OBS-G22-05 · Faltan pruebas en QA real.** Los perfiles `mg_qa_owner_reader` y `mg_qa_owner_maintainer` no existen allí. No se ha probado conectividad TLS `verify-full`, política RLS de tablas reales, ciclo de claves reales, exposición Data API ni respaldo/rollback en ese entorno.

**OBS-G22-06 · Revisión de versiones.** El changelog oficial del 4 de noviembre de 2026 presenta Supabase CLI v3 con comportamiento local por defecto y confirmación antes de alterar un proyecto alojado. Antes de crear una migración real, verificar `supabase --version`, `supabase migration new --help`, proyecto enlazado explícitamente y el proceso de aprobación. **G22 no genera ni aplica migración alojada**. Nunca copiar los scripts `DISPOSABLE-ONLY` del CI a un proyecto real.

## 3. Entregable técnico: comprobante criptográfico de auditoría, SOLO OFFLINE

`server/g22-independent-audit-checkpoint.cjs` verifica de forma pura y sin acceso a red un lote **sintético** de eventos G21 transformados a una estructura canónica fija:

- SHA-256 con encadenamiento de eventos en orden; verifica índice ordinal y secuencia ascendente de `changeId` (admite huecos de secuencias PostgreSQL por rollback).
- Comprueba lote, proyecto QA exacto, esquema, cantidad, primer/último identificador y hash raíz incluidos en un checkpoint.
- Verifica firma **Ed25519** del checkpoint con clave pública suministrada y huella SHA-256 del SubjectPublicKeyInfo anclada desde un canal de confianza **separado**.
- Exige `witnessId` y `batchId` esperados independientemente, vigencia de hasta cinco minutos y niega entradas con campos inesperados, valores inválidos, eventos reordenados, firmas incorrectas y truncamientos relativos al checkpoint firmado.
- Nunca contiene ni genera una clave privada. Las pruebas unitarias utilizan un par efímero exclusivamente en memoria; no se publica ninguna credencial.
- La respuesta exitosa se denomina `G22_OFFLINE_CHECKPOINT_SIGNATURE_VERIFIED_NOT_AUTHORIZED`, conserva `productionAuthorized=false`, `v98RealPass=false`, `continuityOrCompletenessVerified=false`, `independentIngestionVerified=false` y `decision=NO_GO`.

**Limitación esencial:** verificar la firma NO prueba que el firmante sea independiente ni que haya presenciado eventos auténticos; tampoco detecta eventos que jamás entraron al lote ni evita la reproducción del mismo comprobante sin un registro externo del último checkpoint. No usarlo como aprobación ni como sustituto de monitoreo, WORM, separación operativa y prueba de integridad desde la fuente.

`qa/g22-owner-audit-readonly-preflight.sql` contiene **únicamente SELECT** de catálogo, sin correos ni datos personales, para comprobar existencia de esquemas/roles, RLS forzado, cantidad de columnas de auditoría de privilegios y funciones `SECURITY DEFINER` del esquema OWNER. El número **9** de campos de cambios de privilegio es un indicador de cobertura para la propuesta; no sustituye una evaluación semántica del trigger.

## 4. Matriz de aprobación humana antes de instalar QA real

| Puerta | Aceptación exigida | Situación al crear G22 |
| --- | --- | --- |
| Propietario funcional | Definir organización/sitio, reglas OWNER, autorizadores y recuperación | PENDIENTE |
| DBA independiente | Revisar constraints, identidades inmutables, RLS/ACL, triggers, planes de rollback y compatibilidad CLI | PENDIENTE |
| Seguridad independiente | Aprobar MFA admin, separación de poderes, gestión de claves, respuesta a incidentes y auditoría no falsificable por el mantenedor | PENDIENTE |
| Auditoría externa | Confirmar colector y claves independientes, protección contra pérdida/duplicación/reordenamiento, retención/privacidad y reconciliación | PENDIENTE |
| QA técnico | Ejecutar migración creada oficialmente para proyecto QA con aprobación específica, verificar permisos y TLS | NO EJECUTADO |
| V98 | Confirmar identidad+sesión viva+evento MFA fresco+OWNER actual bajo garantías de revocación | NO_GO |
| V67/OBS-04 | Completar 32 controles formales y revisión externa | 0/32, PENDIENTE |
| Producción | Autorización de liberación después de todas las puertas | NO_GO |

## 5. Secuencia operativa aprobable, pero NO EJECUTADA

1. Resolver OBS-G22-01 y OBS-G22-02 en una propuesta G23 totalmente aislada; probar cambios efectivos de `allowed_actions`, fechas, identidades y su auditoría.
2. Diseñar servicio de aprobación con doble control, datos OWNER fiables y un collector externo con claves bajo control de Seguridad, no del mantenedor.
3. Identificar responsable de respaldo/recuperación y plan de reversión de schema/roles/grants sin destruir evidencias.
4. Revisión independiente DBA/Seguridad y **autorización explícita para crear objetos exclusivamente en Supabase QA**. No usar el CLI v2/v3 sin verificar comandos de la versión instalada.
5. Solo entonces probar instalación, TLS, grants/RLS, emisión independiente, fallos de ingesta, lectura y revocación en QA, sin credenciales reales en GitHub.
6. Integrar proveedores V98 confiables y pruebas de revocación concurrente; completar V67 32/32 antes de fusionar PR o levantar NO_GO.

## 6. Archivos G22 para tu revisión
- `server/g22-independent-audit-checkpoint.cjs`: verificador criptográfico puramente offline.
- `tests/g22-independent-audit-checkpoint.test.cjs`: pruebas de manipulación, firma, sustitución, truncamiento, caducidad y rechazo.
- `qa/g22-owner-audit-readonly-preflight.sql`: preflight de solo lectura de metadatos en QA o laboratorio.
- `.github/workflows/mg-g22-audit-review-only.yml`: CI en PostgreSQL 17 desechable y regresión anterior.
- Este informe `docs/G22-QA-MIGRATION-INDEPENDENT-AUDIT-REVIEW-20261207.md`.

**No hacer:** GRANT/ROLE/DDL en Supabase QA o producción, fusionar PR #7, crear TOTP nuevo, activar fuentes Owner a partir de `user_metadata`, transportar secretos a GitHub, habilitar servicios comerciales, BAZAR ONLINE o FINZY.

## Fuentes actuales
- https://supabase.com/changelog.md (ver entrada CLI v3 del 2026-11-04)
- https://supabase.com/docs/guides/database/postgres/row-level-security.md
- https://supabase.com/docs/guides/database/postgres/triggers.md
- https://supabase.com/docs/guides/api/securing-your-api.md
- https://supabase.com/docs/guides/auth/sessions.md
