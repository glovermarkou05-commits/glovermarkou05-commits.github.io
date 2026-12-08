# G32 — Autorización OWNER: identidad real del backend y paquete de aprobación QA

**Corte:** 8 de diciembre de 2026, America/Guayaquil.
**Proyecto exclusivo:** MG WEB STUDIO AUTH QA, `tbfhiqkivsoeuudlpkgi`.
**Rama aislada:** `qa/mg-g32-backend-identity-qa-handoff-20261208`.
**Alcance:** PostgreSQL 17 desechable y revisión de diseño. **NO_GO / NO_DEPLOY / $0 de nuevos servicios / ninguna escritura en Supabase alojado.**
**Base auditada:** G31 [426/426 PASS](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48059339440).

## Validación G32 confirmada (solo PostgreSQL desechable)

[**GitHub Actions G32 #48065310511**](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48065310511) concluyó `completed/success`: **448/448 pruebas PASS, 0 fallidas**, incluidas las 426 de G31, **16 pruebas nuevas con dos LOGIN PostgreSQL reales en un contenedor temporal**, y **6 verificaciones del bloqueo de aprobación QA**. Todas las identidades, contraseñas, organizaciones y sitios son ficticios.

**Evidencia positiva limitada:** la cuenta de backend sin `SET ROLE` no puede escribir los vínculos, una cuenta sin membresía no puede elevar privilegios, `mg_qa_owner_audit_writer` no puede ser asumido por backend, el mantenedor no puede escribir directamente en el historial y el trigger preserva los cambios y revocaciones. La lista de comprobaciones demuestra, además, la **brecha G32-F01**: el backend autorizado a `SET ROLE` sí puede conceder y modificar OWNER para cualquier UUID sin prueba JWT/sesión/MFA. Por diseño, cada puerta posterior a Q0 sigue bloqueada; `decision=NO_GO`.

La primera CI G32 fue 16/16 en PostgreSQL, pero 5/6 en las pruebas documentales, porque la evidencia de G32-F02 era una descripción abreviada. Se amplió esa descripción sin cambiar restricciones y la **segunda ejecución completa pasó 448/448**. Las pruebas de seguridad nunca fueron relajadas.

**Supabase real:** no se aplicó ninguna migración, no se crearon roles externos, no se alteraron usuarios, sesiones ni TOTP, y no se fusionó PR #7. El trabajo es un paquete para revisión DBA/Seguridad, no un parche que corrija aún la brecha funcional.

## Conclusión de seguridad G32

G31 protegió frente a **INSERT directo de registros de auditoría falsos** por el mantenedor, usando `mg_qa_owner_audit_writer` NOLOGIN y un trigger privado `SECURITY DEFINER` con privilegios acotados. Esa protección es valiosa, pero **NO demuestra que el mantenedor tenga autorización de negocio para conceder o modificar el rol OWNER**.

Las pruebas nuevas G32 emplean **dos conexiones LOGIN auténticas a un PostgreSQL 17 desechable**, con contraseñas artificiales y sin red hacia Supabase:

1. `mg_g32_backend_ci`: LOGIN sintético con pertenencia `SET TRUE / INHERIT FALSE` al rol `mg_qa_owner_maintainer`; solo al ejecutar `SET LOCAL ROLE` puede operar los vínculos OWNER.
2. `mg_g32_untrusted_ci`: LOGIN sintético sin membresía ni derechos OWNER; no puede hacer `SET ROLE`, ni ver las tablas privadas.

**Hallazgo deliberadamente reproducible G32-F01:** al hacer `SET LOCAL ROLE mg_qa_owner_maintainer`, la conexión `mg_g32_backend_ci` puede insertar un vínculo ficticio **activo** `OWNER` para un UUID elegido por el operador, **sin JWT ni MFA, sin verificar `auth.sessions` y sin un derecho OWNER anterior del usuario**. También puede modificar sus acciones `publish` → `billing`. Es un fallo de autorización *de diseño*, no un fallo de auditoría. Si la prueba reproduce esa creación, la prueba técnica pasa **pero el control para un despliegue real sigue FAIL / NO_GO**. Es esencial no presentar el número de tests aprobados como aprobación funcional de seguridad.

**Hallazgo G32-F02:** `session_user` identifica la cuenta LOGIN PostgreSQL (en esta prueba, `mg_g32_backend_ci`); nunca es por sí mismo una identidad Supabase Auth o la persona beneficiaria del cambio. El auditor puede registrar correctamente esa cuenta sin poder atribuirle un usuario final autenticado. Los tests comparan `session_user` y `current_user` antes/después de `SET ROLE`.

**G32-F03:** un trigger `SECURITY DEFINER`, aunque pertenezca al rol técnico sin login de G31, continúa siendo un componente privilegiado susceptible a cambios del DBA y a riesgos de rutas de búsqueda y delegaciones. Revisar el catálogo, propiedad, herencia, rol propietario de tablas, políticas `FORCE RLS` y auditoría del propio DBA; no instalar nada hasta revisión de Seguridad.

**G32-F04:** siguen sin verificarse V98/Auth reales y exclusión transaccional entre revocación de sesión y COMMIT de una acción de negocio. Un TOTP registrado y un JWT `aal2` aislado no prueban que la sesión esté viva, el MFA sea reciente, ni que esa identidad conserve OWNER hasta el COMMIT.

**G32-F05:** custodia independiente, fuente de eventos realmente confirmados, marca de agua actual e inmutabilidad WORM siguen pendientes. G22–G29 son laboratorios; un comprobante firmado antiguo puede reproducirse si no existe autoridad distinta.

**G32-F06:** no existe respaldo/restauración del **proyecto MG WEB STUDIO AUTH QA** aprobado para esta migración ni rollback probado de roles, datos y políticas en un entorno aislado. No reutilizar respaldos de proyectos diferentes.

**G32-F07:** advertencia de Supabase `auth_leaked_password_protection` aún pendiente de decisión del propietario de Auth.

**G32-F08:** V67 formal permanece **0/32**, OBS-04 sigue pendiente y GitHub PR #7 permanece `DRAFT` y `merged=false`. La propuesta G31 aún no es migración apta para Supabase alojado.

## Qué entrega G32 y qué NO

**Artefactos:**
- `qa/g32-ci-only-backend-identities.sql`: prepara dos cuentas sintéticas LOGIN exclusivamente en el contenedor GitHub PostgreSQL 17, sin Supabase real.
- `tests/g32-backend-identity-pg17-disposable.test.cjs`: 16 ensayos de identidad PostgreSQL, permisos, auditoría y demostración explícita de la brecha funcional.
- `qa/g32-qa-implementation-approval-hold.json`: ocho hallazgos abiertos, responsables lógicos/criterios y siete puertas Q0–Q6 de revisión, solo Q0 documentada.
- `tests/g32-qa-approval-hold.test.cjs`: seis pruebas que rechazan la falsa aprobación de DDL, Auth, gasto, merge o producción.
- `.github/workflows/mg-g32-backend-identity-qa-handoff.yml`: repite 426 pruebas anteriores, luego 22 controles de G32. **Objetivo 448/448** solo si GitHub Actions informa éxito.

**No se aplicó ninguna migración.** No se crearon roles/contraseñas fuera del contenedor CI. No se accedió a un usuario Auth, TOTP ni credenciales reales. La migración G20/G21/G23/G31 continúa marcada **NON-DEPLOYABLE**; no renombrarla y ejecutarla como migración Supabase.

## Plan de implementación QA, pendiente de aprobaciones

| Puerta | Condición técnica para aceptarla | Estado |
| --- | --- | --- |
| Q0 — Preflight | Proyecto `tbfhiqkivsoeuudlpkgi`, roles OWNER ausentes, TOTP QA preservado, PR7 en borrador, observaciones registradas | Revisado solo lectura |
| Q1 — Modelo de autorización | DBA + Seguridad deben definir un servicio servidor que autentique JWT y sesión primaria, MFA ligado a sesión, autorización OWNER actual y segunda aprobación si aplica | Bloqueado |
| Q2 — Recuperación | Copia restaurable aislada específica de QA, prueba de restauración y rollback, CLI instalada revisada con `--version`/`--help` | Bloqueado |
| Q3 — Migración revisada | Diseño conjunto G20/G21/G23/G31 con permisos mínimos, fijación de propiedad, audit del DBA y revisión de `SECURITY DEFINER` | Bloqueado |
| Q4 — Instalación QA | Autorización expresa para DDL/GRANT/ROLE **exclusivamente en QA**, posterior a Q1–Q3, comprobación real TLS/ACL/RLS | Sin ejecutar |
| Q5 — Auth/precommit | Verificación de sesión, MFA, OWNER y carrera revocación/COMMIT en QA real, con rechazo por defecto | Sin ejecutar |
| Q6 — Aceptación | Evidencias V67 32/32, OBS-04 cerrado, custodia aprobada, privacidad, code review, merge y producción autorizados expresamente | NO_GO |

**Propuesta de corrección de G32-F01** para evaluar por DBA/Seguridad, NO implementada: no conceder a un login genérico derechos abiertos para insertar/actualizar `site_owner_bindings`; exponer un comando servidor de modificación de OWNER que compruebe una identidad de sujeto/organización/sitio/acción respaldada por Auth real, mantenga atomicidad o coordinación efectiva con revocación y tenga aprobación/auditoría independiente. Cuando se revise su SQL, generar nueva migración con la CLI Supabase que realmente esté instalada. El changelog de noviembre 2026 advierte que CLI v3 usa entorno local por defecto y exige confirmación explícita para cambios alojados; verificar `--help` al ejecutar en entorno autorizado. No adivinar nombres/flags ni crear recursos automáticamente.

## Evidencia pública y decisión

- [Changelog oficial Supabase](https://supabase.com/changelog.md), revisado al 8/12/2026.
- [Funciones de base de datos](https://supabase.com/docs/guides/database/functions).
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security).
- [Seguridad de Data API](https://supabase.com/docs/guides/api/securing-your-api).
- [Protección contraseñas filtradas](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

**Decisión G32: NO_GO** para el esquema alojado hasta revisión humana de Q1–Q3, y NO_GO en producción hasta Q4–Q6. Los resultados de CI, aunque sean todos positivos, son pruebas técnicas del laboratorio y de una **brecha real del modelo de permisos propuesto**, nunca una aprobación del negocio.
