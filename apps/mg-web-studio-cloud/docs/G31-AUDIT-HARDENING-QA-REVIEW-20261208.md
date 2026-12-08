# G31 — Endurecimiento de auditoría OWNER, con prueba de forja SQL (NO desplegable)

**Corte:** 2026-12-08 (America/Guayaquil).
**Proyecto de referencia:** `MG WEB STUDIO AUTH QA` (`tbfhiqkivsoeuudlpkgi`).
**Rama aislada:** `qa/mg-g31-audit-forgery-hardening-disposable-20261208`.
**Decisión:** `DISPOSABLE_PG17_ONLY / REVIEW_ONLY / NO_GO`.
**Cambios al proyecto Supabase alojado:** **NINGUNO**. Propuestas G20/G21/G23/G31 solo se ejecutan en un PostgreSQL 17 temporal.

## Evidencia de aceptación G31, solo laboratorio

La ejecución [GitHub Actions G31 #48059155082](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48059155082) concluyó `completed/success` con **426/426 pruebas PASS, 0 fallos**: 406 regresiones G20–G30 y 20 controles nuevos G31 en PostgreSQL 17 descartable.

En ejecución de PostgreSQL real desechable, el mantenedor `mg_qa_owner_maintainer` recibió `permission denied` al intentar insertar directamente en `owner_change_audit`; las operaciones de alta, modificación de acciones y revocación de vínculos OWNER continuaron creando filas de auditoría mediante trigger. La función `SECURITY DEFINER` quedó propiedad del rol dedicado `mg_qa_owner_audit_writer` NOLOGIN/NOBYPASSRLS, con EXECUTE no público, permisos mínimos y FORCE RLS.

Dos ejecuciones preliminares encontraron defectos de pruebas (identificadores ficticios de G23 reutilizados y el pseudorrol `PUBLIC` consultado como si fuera LOGIN) y luego un **error SQL real de G31 en la lista de columnas del UPDATE** (faltaba `new_not_before`). Se corrigió el SQL sin quitar la cobertura de deltas G23 y la ejecución completa pasó.

**Esta aprobación no cierra `G30-A02` en QA alojado**. Siguen por revisar: gobernanza de la función privilegiada, identidad PostgreSQL `session_user` frente a identidad comercial, quién puede convertirse en mantenedor, alteración por DBA/superusuarios, log independiente, transacciones COMMITTED, autenticación de sesión/MFA y revocación atómica. `OBS-04`, `V98`, `V67` formal (0/32) y producción continúan `NO_GO`.

## 1. ¿Qué corregimos de verdad?

El inventario G30 acreditó 406/406 controles de laboratorio y **11 bloqueos de seguridad todavía abiertos**. El bloqueo G30-A02 / OBS-G22-02 es concreto: G21 concedía `INSERT` directo a `mg_qa_owner_maintainer` sobre `owner_change_audit`. Aunque el trigger G23 registraba acciones y cambios, un mantenedor podía fabricar un evento arbitrario sin modificar la tabla de permisos.

G31 propone una solución experimental de **menor privilegio**:

- Crear un rol `mg_qa_owner_audit_writer` **NOLOGIN**, **NOBYPASSRLS**, no superusuario, no creador de roles ni bases.
- **Revocar `INSERT` directo al mantenedor** y eliminar su política de inserción de auditoría.
- Conceder `INSERT` sobre el audit exclusivamente al rol escritor, sin `SELECT/INSERT/UPDATE/DELETE` en `site_owner_bindings`.
- Convertir el trigger existente en `SECURITY DEFINER`, **propiedad del rol NOLOGIN de alcance reducido**, no de `postgres`; conservar la identidad, los deltas previos/nuevos y la prohibición de reactivar permisos revocados de G23. La única ruta de escritura prevista pasa por el trigger de la tabla privada.
- Fijar `search_path=pg_catalog,mg_qa_owner_permissions`, validar explícitamente el contexto trigger, revocar `EXECUTE` de `PUBLIC`, `anon`, `authenticated`, `service_role`, el lector y el mantenedor; conservar `ENABLE/FORCE RLS`.
- Registrar `session_user` como principal de conexión PostgreSQL. **En CI `SET ROLE` da `session_user=postgres`, no el actor funcional**. Una futura integración debe diseñar y demostrar una identidad de backend real, no confiar en `user_metadata` ni en una cabecera escrita por el cliente.

Este enfoque mantiene un **riesgo elevado que exige revisión independiente**: `SECURITY DEFINER` es un límite de privilegios. El autor/DBA de la función o una cuenta superusuario todavía podrían modificar registros y las políticas, y cambiar el propietario de la función, reemplazar su definición o restaurar toda la base. **G31 no hace WORM el audit, no prueba fuente COMMITTED independiente ni protege frente a un administrador de base comprometido.** El rol mantenedor conserva privilegios de alterar los vínculos OWNER (requiere gobierno de identidad/doble control).

## 2. Cobertura PG17 real desechable

El test `tests/g31-audit-forgery-hardening-pg17.test.cjs` se ejecuta **después** de G20/G21/G22/G23/G24/G25/G26/G27/G28/G29/G30, en el mismo PostgreSQL 17 temporal. Comprueba:

- Denegación de `INSERT` SQL arbitrario a `owner_change_audit` como mantenedor.
- Alta legítima de vínculo ficticio, cambio de `allowed_actions` y revocación, cada una con registro automático real.
- Identidad y revocación inmutables según G23 y no elevación de `service_role`, `anon`, `authenticated`, lector ni mantenedor.
- Trigger `SECURITY DEFINER` propiedad de NOLOGIN NOBYPASSRLS, con `search_path` fijo y sin concesión de `EXECUTE` al público.
- `FORCE RLS` para ambas tablas y ausencia de privilegios del escritor sobre los vínculos.
- `G18` no integra sesiones/MFA/COMMIT de negocio; no hay autorizaciones reales.

**Objetivo para nueva CI:** 406 pruebas acumuladas G30 + 20 pruebas G31 = **426/426**, sin afirmar resultado hasta obtener GitHub Actions `success`. Se mantiene `NO_GO` en todas las salidas.

## 3. Preflight REAL de Supabase (solo metadatos)

Consulta **solo lectura** a `tbfhiqkivsoeuudlpkgi` realizada el 2026-12-08:

| Señal | Observación |
| --- | --- |
| Proyecto | `ACTIVE_HEALTHY` |
| Usuarios Auth QA | 1 |
| TOTP verificado | 1 |
| Sesiones Auth activas | 0 |
| Esquema OWNER instalado | NO |
| Roles de lector/mantenedor OWNER | NO |
| Tablas en `public` | 0 |
| Migración conocida | `20261105003921` |
| Alertas performance/health | Ninguna en el momento consultado |
| Advisory security | `auth_leaked_password_protection`: protección contra contraseñas filtradas desactivada |
| PR #7 | `DRAFT`, sin merge, rama separada de G31 |

Supabase cambió la CLI a **v3** en noviembre de 2026: comandos SQL de base apuntan al entorno **local por defecto**; alteraciones remotas necesitan elección explícita y confirmación. Antes de preparar una migración válida con CLI, comprobar versión y `--help`, identificar el proyecto remoto y crear la migración por su mecanismo oficial. Este G31 **no es ni debe convertirse por renombre en un fichero de migración**. Ver https://supabase.com/changelog/supabase-cli-v3 y https://supabase.com/docs/guides/database/postgres/row-level-security .

## 4. Criterios para pasar de G31 a implementación QA real

**Aprobación previa DBA + Seguridad:**
1. Confirmar que el rol escritor `NOLOGIN` y la función privilegiada no pueden crear objetos, acceder a datos de Auth ni ser suplantados por el mantenedor. Verificar permisos heredados, `EXECUTE`, default privileges, `search_path` y el propietario real de cada tabla/función.
2. Decidir quién puede dar, revocar y auditar permisos OWNER. Probar una identidad de conexión distinta de `postgres` y vinculada a sujeto/Auth.
3. Resolver `G30-A04`/V98 (JWT válido, sesión primaria, MFA reciente ligado a la sesión y permiso OWNER real) y `G30-A05` (revocación coordinada antes de COMMIT). La auditoría no corrige ese problema.
4. Definir fuente de cambios COMMITTED y custodia externa independiente, política de retención, privacidad y presupuesto antes de fijar firmas/anclas inmutables.
5. Aprobar un **plan de backup y restauración aislada** de este proyecto QA, migración Supabase válida en CLI v3, pruebas negativas de permisos y procedimiento de rollback. Nunca reutilizar pruebas de restauración de otro proyecto.
6. Resolver observación de contraseñas filtradas; completar `OBS-04` y `V67 32/32` formalmente. Mantener PR #7 como borrador y sin fusionar hasta revisión y autorización expresa.

**Ninguna aprobación humana se deduce de una batería de CI**, aunque se alcance 426/426.

## 5. Cambios concretos de G31 y límites

- `qa/g31-audit-nonforgeable-disposable-proposal.sql`: propuesta **NO DEPLOY**.
- `tests/g31-audit-forgery-hardening-pg17.test.cjs`: pruebas de permisos y operaciones SQL ejecutadas en contenedor.
- `.github/workflows/mg-g31-audit-forgery-hardening-disposable.yml`: 406 regresiones y 20 nuevas pruebas sin credenciales externas.
- Este informe de revisión `docs/G31-AUDIT-HARDENING-QA-REVIEW-20261208.md`.

**Siguiente etapa útil, sin nuevas simulaciones vacías:** revisión externa DBA/Seguridad de G31 y plan de una integración **QA-only** de dos puertas: primero esquema sin usuarios reales (exclusivamente con autorización), luego identidad real y pruebas de carrera MFA/COMMIT; nunca activar negocio ni producción hasta evidencias V98/V67.

**NO_GO, PRODUCTION=false, REAL_QA_DDL=false, PR7_MERGED=false**.
