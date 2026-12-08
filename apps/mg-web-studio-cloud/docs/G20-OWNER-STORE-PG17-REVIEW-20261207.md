# G20 — Propuesta SQL y validación de permisos OWNER en PostgreSQL 17 desechable

**Fecha:** 2026-12-07, America/Guayaquil.
**Proyecto relacionado:** MG WEB STUDIO AUTH QA (`tbfhiqkivsoeuudlpkgi`).
**Rama aislada:** `qa/mg-g20-owner-store-pg17-disposable-20261207`.
**Aprobación de producción:** `NO_GO`.

## Resultado ejecutado en GitHub Actions (evidencia verificada)

**Ejecución:** [GitHub Actions G20 #47965774034](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47965774034), workflow `MG G20 OWNER private store - disposable PostgreSQL17 only`. **Resultado: completed / success, 190/190 PASS, 0 FAIL, 0 skipped.**

Las cuatro etapas de CI relativas a PostgreSQL fueron exitosas: cliente `psql`, inicialización de roles ficticios, aplicación de la propuesta DDL, inserción de datos sintéticos, comprobación de sintaxis y pruebas SQL / regresión con Node. Se añadieron **14 grupos de pruebas G20** y se conservaron las **176 de las etapas previas**. Se verificó efectivamente RLS, ACL, lista permitida de acciones, coincidencia exacta de usuario/organización/sitio y rechazo de intentos de escritura, cambios de rol, duplicados y vigencias inválidas.

**Importante:** los mensajes `ERROR: permission denied`, `duplicate key` y violaciones de restricciones visibles en los logs del contenedor son **errores intencionales de las pruebas negativas**, que el test comprobó que fueran rechazados. No son fallos de la instalación del esquema ni habilitan su uso en Supabase real.

Esta ejecución usa solo un servicio de base de datos temporal en GitHub Actions. No certifica TLS real `verify-full` ni la integración de `readOwnerBinding` con un lector instalado en QA, ni que exista coordinación transaccional auténtica entre revocación de Supabase Auth y operaciones comerciales. La fuente real OWNER continúa sin instalarse.

## Alcance permitido
Se revisó directamente el proyecto Supabase QA con `get_project` y consultas SQL estrictamente de lectura: `ACTIVE_HEALTHY`, usuario QA existente, TOTP verificado y sin sesiones activas. No se encontró esquema `mg_qa_owner_permissions` ni rol `mg_qa_owner_reader`. El inventario G19 confirmó que no había almacén privado OWNER en las tablas del proyecto.

**Este G20 NO instala nada en ese Supabase:** ni tabla OWNER, ni rol, ni contraseña, ni policy, ni función, ni usuario. El contenido es una **propuesta SQL para contenedor PostgreSQL 17 desechable**. Por ello está deliberadamente en `qa/g20-owner-store-pg17-disposable-proposal.sql` y **no** en `supabase/migrations`. La futura migración alojada tendrá que generarse con el CLI Supabase de la versión verificada, revisarse y autorizarse por separado.

## Diseño de datos del contrato G19
La propuesta crea un esquema no expuesto `mg_qa_owner_permissions` y tabla `site_owner_bindings` con clave primaria compuesta `(subject,organization_id,site_id)`.

| Componente | Protección |
| --- | --- |
| `subject`, `organization_id`, `site_id` UUID | Identidades y relación únicas, nunca `user_metadata` |
| `"role"` | CHECK que permite exclusivamente `OWNER` |
| `allowed_actions` | ARRAY no vacío, sin nulos ni duplicados, únicamente `publish`, `members`, `billing` |
| `active`, `not_before`, `not_after`, `revoked_at` | Vigencia y revocación, más chequeos de consistencia |
| RLS | `ENABLE ROW LEVEL SECURITY` y `FORCE ROW LEVEL SECURITY`; una sola política de SELECT para el rol lector |
| Rol `mg_qa_owner_reader` | LOGIN con `PASSWORD NULL`, sin SUPERUSER/BYPASSRLS/CREATEDB/CREATEROLE, sin herencia |
| ACL | Se revoca PUBLIC, anon, authenticated y service_role; se concede al lector únicamente USAGE sobre el esquema y SELECT de las columnas requeridas |
| Backend G19 | Requiere `current_user=session_user=mg_qa_owner_reader`, TLS verificado en la sesión, base correcta y lector primario |

Una política de tabla no reemplaza el chequeo individual de sujeto/organización/sitio/acción del backend. Conexión al rol lector NO otorga permisos de escritura; alta/revocación de OWNER requieren diseño de administrador de permisos y revisión humana aparte.

## Archivos de pruebas y separación

- `qa/g20-owner-store-pg17-disposable-proposal.sql`: propuesta DDL y ACL con roles de Supabase **simulados** únicamente en PostgreSQL temporal. No aplicable en QA real.
- `qa/g20-pg17-disposable-ci-bootstrap.sql`: roles sintéticos `anon`, `authenticated`, `service_role` del contenedor, sin enlazar con Supabase.
- `qa/g20-pg17-disposable-ci-fixtures.sql`: cinco registros sintéticos OWNER y **contraseña literal únicamente del fixture efímero**, nunca credencial real. Su uso está limitado a CI desechable.
- `tests/g20-owner-store-pg17-disposable.test.cjs`: pruebas ejecutadas con `psql` en servidor local ephemeral de PostgreSQL 17, control de variables de entorno y SQL exacto de G19, sin secretos ni solicitudes HTTP.
- `.github/workflows/mg-g20-owner-store-pg17-disposable.yml`: servicio PostgreSQL 17 temporal sin conexiones a proyectos Supabase reales, pruebas Node/SQL y regresión anterior.

## Evidencia que se busca en CI
1. Comprobar PostgreSQL 17, esquema no expuesto, una tabla, RLS habilitado y forzado.
2. Negar lectura/escritura sobre OWNER a anon, authenticated y service_role; negar SELECT de columna creada al lector.
3. Verificar rol `mg_qa_owner_reader` aislado, sin superusuario/BYPASSRLS.
4. Leer de manera efectiva con usuario de prueba la consulta SQL parametrizada de G19; aislar identidad, organización, sitio y acción.
5. Ocultar filas revocadas, futuras y vencidas.
6. Denegar INSERT, UPDATE, DELETE, CREATE, ALTER y SET ROLE desde lector.
7. Rechazar duplicados, roles no OWNER, acciones desconocidas/repetidas/nulas, vigencias inválidas.
8. Verificar que no se generen rutas públicas, funciones de elevación de privilegios ni cambios de producción.

**Limitaciones:** el contenedor PostgreSQL 17 usa conexión de pruebas sin TLS; por tanto se prueba la consulta y RLS reales con el rol lector, pero **no se valida la condición TLS del cliente G19 contra Supabase remoto**. Esta última se mantiene sin acreditar. Las pruebas de G19 que cubren el requisito TLS son dobles de prueba, no una conexión remota.

## Puertas para una futura migración AUTORIZADA en Supabase QA
1. Revisión independiente DBA/Seguridad de esquema, permisos, proveedor de OWNER, ciclo de revocación y procedimiento de rollback. Verificar las funciones de roles y los schemas expuestos reales antes de configurar ACL.
2. Definir fuente de verdad y ciclo administrativo OWNER: quién crea, renueva o revoca vínculos por organización/sitio; evitar confiar en JWT metadata y evitar otorgar al usuario final acceso a la tabla privada.
3. Plan de credenciales y rotación del lector en almacén de secretos externo a GitHub. No habilitar role LOGIN real antes de provisionamiento seguro.
4. Crear una migración genuina con CLI de Supabase vigente y revisarla antes de aplicarla **exclusivamente en QA** mediante autorización concreta de escritura. No ejecutarla con los datos sintéticos ni contraseñas del CI.
5. Comprobar permisos y RLS en QA real con principal de mínimo privilegio, con TLS `verify-full` y conexión verificada. El G19 solo puede convertirse en proveedor real una vez superado ese control.
6. Conectar V98 solo con proveedores de sesión y MFA realmente autoritativos y con control de revocación transaccional de la operación comercial, sin asumir atomicidad entre Auth externo y base empresarial.
7. Cerrar los 32 controles formales V67 con evidencia real y revisor independiente. PR #7 permanece en borrador, sin fusionar.

**No habilitado:** Supabase QA (DDL), producción, PR merge, permisos reales OWNER, publicaciones comerciales, BAZAR-ONLINE, FINZY, WhatsApp, Meta ni Resend.

**Decisión:** G20 puede pasar las pruebas de **diseño/SQL en PostgreSQL desechable** pero V98 real, OWNER real, revocación atómica y V67 siguen `NO_GO`.

### Referencias oficiales consultadas
- [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Column Level Security](https://supabase.com/docs/guides/database/postgres/column-level-security)
- [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api)
- [Supabase sessions](https://supabase.com/docs/guides/auth/sessions)
- [Supabase changelog](https://supabase.com/changelog.md)
