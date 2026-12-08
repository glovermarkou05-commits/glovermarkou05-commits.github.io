# G21 — Informe para revisión del propietario: ciclo de permisos OWNER

**Fecha de trabajo:** 7 de diciembre de 2026 (America/Guayaquil).
**Proyecto:** MG WEB STUDIO AUTH QA — `tbfhiqkivsoeuudlpkgi`.
**Rama aislada:** `qa/mg-g21-owner-lifecycle-audit-lab-20261207`.
**Decisión:** `NO_GO` para producción, `NO_DEPLOY` para Supabase QA hasta revisión independiente y autorización concreta.

## 1. Qué está demostrado de forma REAL
- G14, G16 y G17: el propietario verificó TOTP, JWT firmado AAL2 y rechazo de `GET /user` tras logout en el proyecto Auth QA.
- G20: un PostgreSQL 17 **desechable de GitHub Actions** ejecutó satisfactoriamente **190/190** casos de esquema/RLS, ACL, coincidencia de usuario/organización/sitio y prohibición de cambios con rol lector. La contraseña fixture de contenedor es sintética.
- Lectura independiente del proyecto Supabase QA: `ACTIVE_HEALTHY`, un usuario de prueba, un factor TOTP verificado, cero sesiones activas. No existe aún `mg_qa_owner_permissions` ni `mg_qa_owner_reader` en el proyecto real. No se instaló el diseño G20 ni G21 en Supabase.

## Resultado ejecutado G21 (confirmado en CI)

**GitHub Actions:** [ejecución G21 #47966838203](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47966838203) — estado `completed / success`.

**Total: 202/202 pruebas PASS, 0 FAIL, 0 omitidas**: 190 controles V98/G05/G07/G14/G15/G16/G18/G19/G20 aprobados **antes de instalar G21** en el contenedor; posteriormente se aplicó G21 en PostgreSQL 17 desechable y se aprobaron **12/12** pruebas reales adicionales. Las 12 comprobaron permisos de mantenedor, auditoría por trigger, alta/suspensión/restauración, revocación sin reactivación, rollback de cambio+auditoría, restricciones y roles sin acceso.

Una corrida preliminar falló porque el test que prohibía `SECURITY DEFINER` interpretaba esa frase dentro de un **comentario SQL** como si fuese código ejecutable. Se ajustó el análisis para excluir comentarios y la ejecución definitiva del commit aprobado obtuvo 202/202 PASS. **El código SQL usa `SECURITY INVOKER`** y la prueba contra PostgreSQL real confirmó `pg_proc.prosecdef=false`.

**La aprobación es exclusivamente de laboratorio**. No hay servicio real de administración OWNER, auditoría inmutable, verificación TLS real, integración con sesión/MFA activa de V98 ni bloqueo de revocación entre Auth y COMMIT. La aplicación del diseño a Supabase QA requiere autorización separada y revisión DBA/Seguridad; producción sigue `NO_GO`.

## 2. Qué prepara G21 (únicamente laboratorio)
El archivo `qa/g21-owner-lifecycle-disposable-proposal.sql` presupone la instalación del fixture G20 en PostgreSQL 17 temporal y amplía el diseño:

- Crea un rol técnico `mg_qa_owner_maintainer` **con `PASSWORD NULL` y sin SUPERUSER, BYPASSRLS, CREATEDB ni CREATEROLE**. En GitHub Actions únicamente se usa contraseña FICTICIA del laboratorio, nunca secretos reales.
- Mantiene G20: rol lector `mg_qa_owner_reader`, tabla privada `site_owner_bindings`, RLS forzado y permisos limitados.
- Concede al mantenedor solo `SELECT/INSERT/UPDATE` del vínculo de propietario; **NO DELETE, ALTER, TRUNCATE ni acceso al rol postgres**.
- Añade tabla privada `owner_change_audit` con RLS forzado, registro de sujeto, organización, sitio, `database_actor`, operación, estados anterior/posterior y tiempos de revocación. El mantenedor puede `INSERT` pero no `SELECT/UPDATE/DELETE` esta tabla. Los roles cliente `anon`, `authenticated`, `service_role` y el lector G19 no reciben acceso.
- Un trigger `SECURITY INVOKER` añade un registro en la **misma transacción** de cada `INSERT` o `UPDATE` de vínculos del mantenedor. La transacción se revierte completa si falla la escritura de auditoría.
- El trigger **prohíbe reactivar un vínculo después de que `revoked_at` tenga valor**, incluso si se intenta borrar `revoked_at`. Se permite reactivar una **suspensión no revocada**. Esta es una política propuesta para tu revisión, no una decisión de producto ya aprobada.
- El expediente no publica endpoints, no crea permisos OWNER reales, no altera funciones Auth, no manipula `auth.sessions` y no habilita pagos ni operaciones comerciales.

**Advertencia crítica:** este log NO es una prueba inmutable ni una fuente independiente de confianza. Como el trigger es `SECURITY INVOKER`, el mantenedor necesita permiso para insertar en la auditoría y podría **fabricar registros adicionales** si sus credenciales se comprometen. Un DBA/superusuario también puede alterar la tabla. No declarar cadena de custodia, evidencia antifraude ni auditabilidad final por solo superar estas pruebas. Se requiere definir un almacén de auditoría externo o controles de integridad separados con responsable independiente y retención/privacidad.

## 3. Flujo propuesto y comportamiento esperado
| Acción | Resultado en laboratorio | ¿Queda activado en Supabase QA? |
| --- | --- | --- |
| Alta con organización, sitio y acciones | Se crea vínculo OWNER ficticio + evento auditado | NO |
| Suspensión (active=false) | Lector deja de verlo; evento registrado | NO |
| Recuperar vínculo suspendido (revoked_at=NULL) | Se permite y registra | NO |
| Revocación definitiva (active=false, revoked_at!=NULL) | Desaparece del lector y se registra | NO |
| Reactivar vínculo revocado | Rechazado | NO |
| Duplicar vínculo o añadir acción no autorizada | Rechazado por restricciones | NO |
| Fallar transacción | Revierte vínculo y auditoría | NO |
| Token AAL2 sin sesión o sin prueba OWNER real | G18 continúa rechazándolo | NO |

## 4. Checklist de tu revisión y aprobación
**Responsable del proyecto:** tú puedes revisar la propuesta y devolver observaciones. La firma o comprobación **DBA/Seguridad independiente** continúa pendiente; no se sustituye por pruebas automáticas ni por tu revisión funcional.

- [ ] **Modelo OWNER:** confirmar si un OWNER gobierna una organización completa o cada sitio, y quién tiene facultad de conceder o retirar permisos.
- [ ] **Ciclo de vida:** decidir si una revocación es irreversible para ese vínculo o si se permite recuperación con nueva revisión y segunda aprobación.
- [ ] **Auditoría externa:** decidir fuente independiente, retención mínima/máxima, privacidad y forma de comprobar que no se falsificó el evento.
- [ ] **Administración de permisos:** diseñar autenticación y MFA del administrador, doble aprobación para cambios sensibles y separación entre lector/mantenedor; G21 **no** implementa esa autorización humana.
- [ ] **Roles y secretos:** confirmar que claves y conexión TLS reales se mantendrán fuera de GitHub y frontend; preparar rotación y mecanismo de apagado de emergencia.
- [ ] **Bloqueo antes del COMMIT:** diseñar revocación linealizable junto a la escritura de negocio. Los locks de una tabla privada no demuestran atomicidad con Supabase Auth.
- [ ] **Rollback y recuperación:** documentar reversión de migración, restauración selectiva y preservación de auditoría.
- [ ] **DBA/Seguridad:** evaluación independiente del DDL/RLS, revisión de `SECURITY INVOKER`, ACL, triggers, prueba TLS y compatibilidad Supabase real.
- [ ] **Autorización expresa para QA:** solo tras revisión, decidir cuándo generar una migración Supabase real desde CLI y permitir `CREATE ROLE/SCHEMA/TABLE` exclusivamente en QA. **No ejecutarlo como parte de G21.**
- [ ] **Salida formal:** evidencias V98, 32 casos V67 y OBS-04 revisados. PR #7 continúa DRAFT.

## 5. Archivos para inspeccionar
1. `qa/g21-owner-lifecycle-disposable-proposal.sql` — propuesta SQL NO desplegable.
2. `qa/g21-owner-lifecycle-ci-only-fixture.sql` — contraseña sintética del laboratorio, NO usar fuera de GitHub Actions.
3. `tests/g21-owner-lifecycle-pg17-disposable.test.cjs` — pruebas de revocación, auditoría, rollback y ACL.
4. `.github/workflows/mg-g21-owner-lifecycle-disposable.yml` — PostgreSQL 17 temporal, pruebas G20+G21 y regresión.
5. `docs/G21-OWNER-LIFECYCLE-REVIEW-CHECKLIST-20261207.md` — este informe.

## 6. Decisión técnica abierta
**G21 puede calificarse como laboratorio PASS únicamente si GitHub Actions termina correctamente, pero NO autoriza desplegar el esquema ni utilizarlo en operaciones sensibles.** La función de auditoría debe mejorarse y revisarse antes del primer uso real; la integración de permisos OWNER, la lectura primaria de sesión, la prueba de MFA fresca en la misma sesión y la garantía de revocación atómica de V98 siguen bloqueadas. V67 formal conserva 0/32; OBS-04 pendiente; PR #7 DRAFT; producción `NO_GO`.

Documentación externa revisada:
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/database/postgres/triggers
- https://supabase.com/docs/guides/api/securing-your-api
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/changelog.md
