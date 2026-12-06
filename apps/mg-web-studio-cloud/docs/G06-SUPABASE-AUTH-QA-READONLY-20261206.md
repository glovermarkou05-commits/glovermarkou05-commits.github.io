# G06 — Verificación real QA de Supabase Auth y MFA (solo lectura)
**Fecha de observación:** 2026-12-06 · **Proyecto exacto:** `MG WEB STUDIO AUTH QA` / `tbfhiqkivsoeuudlpkgi` · **Región:** `sa-east-1`.

## Resultado operativo comprobado en Supabase
Consultado con el conector Supabase (get_project + execute_sql + get_issues + list_migrations). No se utilizó ninguna credencial en GitHub, ningún servicio externo o sesión de usuario temporal.

| Control | Resultado observado |
|---|---|
| Estado del proyecto | `ACTIVE_HEALTHY` |
| Base de datos y versión | `postgres`, PostgreSQL `17.11` |
| `pg_is_in_recovery()` | `false` |
| Usuarios en `auth.users` | `0` |
| Sesiones en `auth.sessions` | `0` |
| Factores en `auth.mfa_factors` | `0` |
| Desafíos vivos en `auth.mfa_challenges` | `0` |
| Recibos históricos en esquema privado QA | `1` (sin leer su contenido) |
| Desafíos históricos en journal privado QA | `2` (sin leer su contenido) |
| Tablas privadas QA | `2`, RLS y FORCE RLS activados en ambas |
| Políticas privadas | `7`: 4 desafíos, 3 recibos |
| Roles privados QA | `3`; cada rol con LOGIN, sin SUPERUSER ni BYPASSRLS |
| Autenticación de esos roles | Sus campos de contraseña **no son NULL**; NO se consultó ni copió hash/valor |
| Grants | Por columna, separados entre journal, emisión y lectura; la falta de GRANT a nivel de tabla NO equivale a falta de permisos por columna |
| Advisor Security | `complete`, `0 issues` mostrados; **no** equivale a auditoría formal ni a seguridad garantizada |
| Migración presente | `20261105003921_mg_web_studio_v134_qa_private_mfa_locked_roles` |
| PR #7 | Abierta como `DRAFT`, no fusionada |

### Hallazgo importante del esquema administrado `auth`
En `auth.users`, `auth.sessions`, `auth.mfa_factors` y `auth.mfa_challenges` se observó RLS activada, **sin políticas de lectura definidas**, con `FORCE RLS=false`. No conceder lectura a los roles privados ni crear políticas para solucionar el problema. Las APIs oficiales del servidor Auth (`getUser(jwt)`) pueden confirmar identidad, pero la garantía estricta de revocación y la verificación de un evento MFA autoritativo ligado a sesión **siguen necesitando arquitectura, implementación y pruebas específicas**. Tampoco existe usuario temporal para probar TOTP de verdad.

### Derechos por columna confirmados
- Journal: `INSERT` restringido a columnas específicas, `SELECT` y `UPDATE` restringidos; el rol no tiene derechos en recibos.
- Emisor: `INSERT` y `SELECT` en columnas específicas de recibos, sin acceso al journal.
- Lector: `SELECT` limitado a columnas específicas de recibos, sin acceso al journal.
- Ninguno posee `SUPERUSER` ni `BYPASSRLS`. No se ejecutó `SET ROLE` ni se probó autenticación de contraseñas reales en este paso.

## Reproducibilidad
`qa/g06-real-qa-readonly-preflight.sql` contiene únicamente **sentencias SELECT** (sin DDL/DML ni recuperación de identidad personal) para comparar esta fotografía con una ejecución posterior. Ejecutarlo **únicamente** en el proyecto QA correcto con sesión autorizada; antes, verificar nombre/ref para evitar consultas al proyecto equivocado. La herramienta de Supabase devuelve metadatos y agregados, no se deben imprimir usuarios, claves, correos, tokens, hashes o comprobantes.

## Lo que G06 no acredita
1. **No se creó ningún usuario temporal**; no se probó login real, TOTP AAL2 ni validación de una sesión JWT con `getUser(jwt)`.
2. No se ha demostrado revalidación de sesión y factor antes de COMMIT con garantías de revocación atómica.
3. No existe atestación humana e independiente de los controles V67.
4. No se aprobó producción, despliegues, publicación, webhooks, Meta WhatsApp ni Resend.
5. No se revalidó la ejecución real de los tres roles de base de datos con contraseñas TLS tras restaurar, solo su configuración en el catálogo.

## Puertas de G07 (pendientes de autorización separada)
- **P0:** Identificar qué mecanismo soportado por Supabase verificará la revocación en operaciones privilegiadas, sin añadir políticas a `auth.sessions` ni utilizar `SECURITY DEFINER`/BYPASSRLS como atajo.
- **P0:** Determinar la evidencia autoritativa de factor TOTP recién verificado, con `subject`, `session_id` y frescura, no solo leer `aal2` del JWT.
- **P1:** Plan controlado para crear una sola cuenta QA temporal, habilitar TOTP con interacción del propietario, validar AAL1 denegado/AAL2 permitido, revocar sesión y certificar limpieza. No se autoriza por esta documentación.
- **P1:** Verificación de RLS y privilegios mínimos en la capa SQL / aplicación, uso de TLS/CA, logs de auditoría, aislamiento de organizaciones y pruebas browser E2E.
- **P1:** Revisión independiente V67, consentimiento para pruebas de cuentas y datos y acta previa a cualquier despliegue.

## Barreras obligatorias
**OBS-04 PENDING; V67 formal 0/32; PR #7 DRAFT / NO MERGE; producción NO_GO.** No modificar `main`, PR #7, Supabase real (más allá de SELECT autorizado), Lovable, Meta, Resend, DNS, mensajes, usuarios, migraciones, contraseñas, políticas, roles o recursos comerciales.

### Referencias de plataforma
- Supabase MFA: https://supabase.com/docs/guides/auth/auth-mfa
- Supabase `getUser(jwt)`: https://supabase.com/docs/reference/javascript/auth-getuser
- Supabase changelog consultado 2026-12-06: https://supabase.com/changelog.md
