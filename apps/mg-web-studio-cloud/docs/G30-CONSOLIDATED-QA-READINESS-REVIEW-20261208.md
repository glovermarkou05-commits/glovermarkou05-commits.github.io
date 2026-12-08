# G30 — Expediente consolidado y plan único para activar MG WEB STUDIO AUTH QA

**Fecha de revisión:** 8 de diciembre de 2026 (America/Guayaquil).
**Repositorio:** `glovermarkou05-commits/glovermarkou05-commits.github.io`.
**Rama de trabajo aislada:** `qa/mg-g30-qa-readiness-consolidation-20261208`.
**Supabase exclusivo de referencia:** `MG WEB STUDIO AUTH QA`, ID `tbfhiqkivsoeuudlpkgi`.
**Decisión:** `NO_GO`; ningún cambio en entorno Supabase alojado ni producción, Auth, roles, RLS, PR o facturación.

## Verificación G30 confirmada el 8 de diciembre de 2026

**GitHub Actions [G30 #48056927631](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48056927631): `completed/success`, 406/406 tests PASS, 0 FAIL.** El desglose comprobado en logs es **388 regresiones G20–G29 + 12 pruebas nuevas de la consulta exacta G19 mediante `PREPARE/EXECUTE` en PostgreSQL 17 desechable + 6 validaciones del inventario y de NO_GO**. Esto demuestra que la consulta G19 analizada por PostgreSQL no tiene el error de coma inicialmente sospechado.

Las dos ejecuciones preliminares G30 habían fallado únicamente por exigencias de longitud en los **tests del documento** (nombre abreviado de responsable y título `OBS-04`); se mantuvieron abiertos los 11 bloqueos y se ajustaron el test/etiqueta. En la versión aprobada no se cambiaron la lógica G19, RLS, reglas de autorización ni requisitos de seguridad reales.

**Estado de Supabase QA verificado de solo lectura:** `ACTIVE_HEALTHY`, 1 usuario, 1 factor TOTP verificado, 0 sesiones, 0 roles y esquemas OWNER instalados, una migración alojada conocida `20261105003921`, y advertencia activa sobre protección de contraseñas filtradas. **PR #7** abierto como borrador sin fusión. No se ejecutaron DDL/GRANT/ROLE ni modificaciones de Auth, proveedores, compras o despliegues.

**G30 cumple su objetivo de expediente y validación de sintaxis/ACL en PG17 descartable. NO_GO para QA real no autorizada y para producción.** Los 11 criterios del `qa/g30-readiness-gates.snapshot.json` siguen `OPEN`.

## 1. Evidencia: qué está probado y qué NO

La ejecución **G29 [#48052522819](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48052522819)** verificó 388/388 tests en CI de laboratorio. Eso **no** prueba una integración real de los roles OWNER con Supabase Auth, COMMIT empresarial, custodia independiente o V67.

**Comprobación nueva con conector Supabase de solo lectura (2026-12-08):** proyecto `ACTIVE_HEALTHY`, `current_database=postgres`, primario no réplica, **1 usuario**, **1 TOTP verificado**, **0 sesiones**. `mg_qa_owner_permissions`, `mg_qa_owner_reader` y `mg_qa_owner_maintainer`: **todos ausentes**. La lista de migraciones alojadas contiene **solamente `20261105003921`, `mg_web_studio_v134_qa_private_mfa_locked_roles`**; no hay migraciones G20–G29 aplicadas.

**Advisors de Supabase:** advertencia `auth_leaked_password_protection` (`Leaked Password Protection Disabled`), debe revisarse antes de habilitar usuarios reales. Referencia oficial https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection. El expediente **no cambia** la configuración.

**GitHub PR #7:** `open`, `DRAFT`, `merged=false`, con HEAD `docs/mg-web-studio-v94-preflight-20261101`. Este PR no debe considerarse un contenedor de las ramas G20–G30 ni debe fusionarse por la aprobación de tests G29.

## 2. Matriz resumida G20–G29

| Fase | Evidencia positiva de laboratorio | Limitación / estado real |
| --- | --- | --- |
| G20 | Esquema privado OWNER, lector con RLS FORCE y mínimos permisos en PG17 desechable | Roles/tablas no instalados en QA real, sin credencial/TLS real |
| G21 | Lifecycle de altas/revocación y trigger de auditoría ficticio | El mantenedor puede fabricar asientos con INSERT directo en audit |
| G22 | Verificación criptográfica sintética Ed25519 y detección de campos faltantes | Testigo sin custodia independiente |
| G23 | Cambios previos/nuevos de acciones y fechas; identidad inmutable y revocación definitiva | Migración no apta para ejecutar en Supabase real sin revisión |
| G24 | Firma v2 de campos G23 y correspondencia con PostgreSQL local ficticio | Lote firmado puede estar incompleto |
| G25 | Idempotencia, replay, lag y CAS en almacén inyectado | Sin origen de COMMIT autentificado ni WORM |
| G26 | Archivos SQLite persistentes y recuperación de fallos de proceso en runner | Restauración conjunta de ambos archivos evade detección |
| G27 | Ancla firmada en proceso/carpeta distintos dentro del mismo runner | Sin separación administrativa efectiva, ancla antigua reproducible |
| G28 | Arquitectura/requisitos de revisión y alternativas de custodia | Documentación, no controles realizados ni compras autorizadas |
| G29 | Comparador de tres fuentes ficticias y tamaño de almacenamiento hipotético | Manifestaciones declaradas, no CDC real ni cotización aprobada |

### Descubrimiento específico G30: pruebas de SQL reales para G19

El lector G19 `server/g19-private-owner-qa-reader.cjs` tenía **14 pruebas de pool simulado** que verificaban respuestas y reglas de aplicación. No ejecutaban la consulta real en PostgreSQL. Durante la inspección una coma separadora de elementos JavaScript pareció estar dentro del SQL, pero la cadena `OWNER_SQL` **no contiene esa coma**. **No se modifica código SQL por una falsa alarma.**

Se agrega `tests/g30-owner-reader-pg17-real-parse.test.cjs` con **12 pruebas que sí hacen `PREPARE` y `EXECUTE` de la consulta exportada exactamente como está en G19** en un PostgreSQL 17 desechable, bajo `SET LOCAL ROLE mg_qa_owner_reader`, sin conexión alojada. También verifican RLS, restricciones de columnas, denegaciones y ausencia de `SECURITY DEFINER` en el esquema ficticio. Esta fase **no comprueba TLS real** porque GitHub CI usa un contenedor local sin SSL; la validación de SSL sigue como requisito separado G30-A03.

## 3. Los 11 bloqueos reales y sus responsables

Existe una matriz estructurada `qa/g30-readiness-gates.snapshot.json` con IDs, responsables, evidencia exigida y estado `OPEN`. Es un **inventario fechado** que no se actualiza automáticamente y que **no confiere autorización**. Los grupos críticos son:

1. **G30-A01 y G30-A02 — DBA y Seguridad:** convertir G20/G21/G23 en diseño real revisado; clave de usuario/org/sitio, FK con Auth donde corresponda, constraints, RLS, privilegios, migración generada mediante CLI vigente y prevención de asientos falsos por mantenedor. **No aplicar las propuestas desechables directamente**. Eliminar forja sin sustituirla silenciosamente por `SECURITY DEFINER` que eluda RLS.
2. **G30-A03 — DBA/Backend:** instalar solo con autorización específica roles y esquema privado QA, aprovisionar credenciales en secretos, verificar `current_user=session_user`, TLS y SELECT parametrizada G19 contra el primario. Aun con SELECT funcionando, la respuesta no equivale a permiso de producción.
3. **G30-A04 y G30-A05 — Auth/Backend/Seguridad:** verificar firma JWKS, issuer/audience/expiración, `session_id` realmente vivo en fuente primaria, factor MFA reciente de **esa sesión**, y vínculo OWNER actual. Demostrar que logout/revocación y pre-COMMIT de negocio **no tienen ventana de carrera**. Ni JWT `aal2` ni TOTP inscrito por sí solos satisfacen V98. La revocación Auth y una transacción de negocio separada **no son automáticamente atómicas**.
4. **G30-A06 — Seguridad independiente/DBA:** origen de transacciones `COMMITTED` autenticado, collector idempotente, reconciliación con fuente separada, clave independiente, última ancla anti-replay, inmutabilidad/retención verificadas, recuperación de fallos y privacidad. G24–G29 son modelos sintéticos.
5. **G30-A07 — Administrador de Auth:** revisar la advertencia sobre contraseñas filtradas; decidir configuración o documentar excepción. Sin cambio unilateral a Auth.
6. **G30-A08 y G30-A09 — QA formal:** cerrar **OBS-04** y obtener las **32/32 evidencias V67 formales**, no sustituirlas por el contador de tests de laboratorio.
7. **G30-A10 y G30-A11 — Propietario/revisores/Seguridad:** revisión del PR #7 y alcance real de integración, respaldo y rollback, retención, región, proveedor y presupuesto. **G30 mantiene $0 de gasto aprobado**.

## 4. Plan de implementación recomendado: no más pruebas repetitivas sin fuente real

**Paso 0 — Decisiones y validación sin escrituras.** DBA y Seguridad evalúan este expediente y firman el modelo de permisos OWNER, quién será el mantenedor, separación de funciones, necesidad de custodia y ventana de cambios. Confirmar respaldo restaurable de QA (no reutilizar evidencia de otro proyecto). Revisar la alerta Auth y establecer criterios de rechazo.

**Paso 1 — Migración revisable, no instalación.** Elegir migración Supabase válida a través del CLI y `supabase migration new` después de comprobar versión/`--help`. Ajustar G20/G21/G23 como diseño único coherente, prevenir INSERT arbitrario al audit, pruebas de mínimo privilegio y reversibilidad. No usar roles LOGIN con contraseña `NULL` como si fueran credenciales utilizables. **Puerta:** revisión DBA+Seguridad por escrito.

**Paso 2 — Instalación en QA real solo tras autorización específica de DDL/GRANT/ROLE.** Restringir a proyecto `tbfhiqkivsoeuudlpkgi`; antes de escribir, crear backup/restauración viable, plan de rollback, inventario de accesos, separación de secretos y ventana de interrupción. Después, probar conectividad TLS como lector real, constraints, RLS, ausencia de accesos `anon`/`authenticated` y trazas de auditoría. No crear permisos OWNER de usuario real sin decisión explícita.

**Paso 3 — Backend real de V98/G18/G19 con Auth y precommit.** Conectar adaptadores confiables de JWT, sesión primaria y MFA; demostrar el enlace de sesión/identidad con OWNER, no usar `user_metadata` como fuente de permisos. Diseñar exclusión mutua efectiva de revocación y COMMIT (ej. coordinación de estado transaccional compartido cuando sea posible), y probar carrera con dos conexiones reales en QA. Si no hay mecanismo atómico demostrable, dejar operaciones privilegiadas denegadas, sin excepción.

**Paso 4 — Custodia externa mínima y aceptada.** Solo si propietario y Seguridad aprueban proveedor, región, retención legal, costo y separación administrativa. Empezar por prueba de eventos sintéticos transportados, autenticar commits de verdad, validar reconciliación, replay, desconexión y recuperación. No activar WORM irreversible sin política firmada.

**Paso 5 — Cierre de puertas formales y publicación.** Ejecutar V67 32/32, cerrar OBS-04, revisión de privacidad y fuentes reales, PR específico para cambios aceptados con CI y revisores, plan de rollback y aprobación final separada. Recién entonces evaluar merge y puesta en producción. La aprobación del laboratorio **no implica** autorización de esos pasos.

## 5. Condiciones duras para NO_GO/GO

No se permite `GO` si falta cualquiera de estas pruebas: rol OWNER real y verificado, autorización inicial y pre-COMMIT, revocación de sesión segura frente a carreras, auditoría auténtica e íntegra, evidencia V67 completa, OBS-04 cerrado, revisión y autorización firmadas de DBA/Seguridad, respaldo/restauración, control de privacidad y merge autorizado.

**G30 no intenta aprobar unilateralmente esas puertas.** El paquete dispone de un test de integridad del snapshot que falla si se registra `GO`, si cambian las restricciones o si faltan revisiones. Eso protege la revisión técnica, pero no sustituye las aprobaciones humanas.

## 6. Entregables

- `qa/g30-readiness-gates.snapshot.json` — 11 bloqueos con responsables, aceptación y estado real al 8/12.
- `tests/g30-owner-reader-pg17-real-parse.test.cjs` — 12 pruebas con SQL G19 **real** en PostgreSQL 17 efímero; nueva cobertura concreta.
- `tests/g30-readiness-manifest.test.cjs` — integridad y decisiones NO_GO del expediente.
- `qa/g30-owner-catalog-qa-readonly.sql` — inventario `SELECT` para revisión humana, sin DDL ni acceso a secretos.
- `.github/workflows/mg-g30-qa-readiness-consolidation.yml` — repite regresiones previas y suma controles G30 en CI sin conexión con Supabase alojado.
- Este informe `docs/G30-CONSOLIDATED-QA-READINESS-REVIEW-20261208.md`.

## Referencias

- https://supabase.com/changelog.md (consultado 2026-12-08; sin cambio relevante a la arquitectura PostgreSQL/Auth de este expediente, la novedad de versionado Storage no implica WORM).
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/database/secure-data

**Versión G30: NO_GO / QA REAL SIN ESCRITURAS / PR #7 SIN FUSIÓN / PROVEEDORES SIN CONTRATAR.**
