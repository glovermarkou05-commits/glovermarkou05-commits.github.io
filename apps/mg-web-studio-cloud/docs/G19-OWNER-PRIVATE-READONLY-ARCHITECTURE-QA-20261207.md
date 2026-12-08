# G19 — Fuente OWNER privada: inventario de Supabase QA y contrato de lectura segura

**Fecha:** 2026-12-07, Ecuador. **Alcance exclusivo:** `MG WEB STUDIO AUTH QA`, proyecto `tbfhiqkivsoeuudlpkgi`. **Rama aislada:** `qa/mg-g19-private-owner-reader-contract-20261207`.

## Resultado REAL del inventario, sin escrituras
Una consulta a los catálogos de PostgreSQL de QA (`pg_namespace`, `pg_class`, `pg_roles`) confirmó:

| Esquema | Tablas/vistas/materializaciones |
|---|---:|
| `public` | 0 |
| `mg_qa_mfa_challenges` | 1 |
| `mg_qa_mfa_receipts` | 1 |
| `auth` | 27 |

Otros esquemas internos de Supabase también existen. No se encontró ninguna relación cuyo nombre incluya `owner`, `member`, `organization`, `tenant`, `site`, `role` o `permission` entre las relaciones revisadas. La plataforma Auth no debe confundirse con los permisos de propietario de una organización comercial.

Los únicos roles con nombre `mg_%` instalados son `mg_qa_mfa_challenge_journal`, `mg_qa_mfa_receipt_issuer`, `mg_qa_mfa_receipt_reader`. Los tres son LOGIN, no tienen superusuario ni BYPASSRLS. **NO existe el rol propuesto `mg_qa_owner_reader` ni el esquema `mg_qa_owner_permissions`**; esta etapa no los crea. Estado Auth QA durante la consulta: 1 usuario, 1 factor TOTP verificado y 0 sesiones activas. Se conservaron sus datos y configuraciones.

## Entregable G19: lector parametrizado de una fuente OWNER propuesta

`server/g19-private-owner-qa-reader.cjs` contiene una interfaz de backend `createG19PrivateOwnerQaReader()` **solo para pruebas con pools falsos**, con un contrato de tabla futura `mg_qa_owner_permissions.site_owner_bindings`.

- Requiere alcance exacto `G19_PRIVATE_QA_OWNER_CONTRACT_OFFLINE_ONLY` y referencia fija al proyecto QA.
- No lee JWT, `user_metadata`, cookies, `service_role` ni respuestas del cliente para conceder el rol.
- Antes de consultar cualquier permiso, exige base `postgres`, rol real de conexión `current_user=session_user=mg_qa_owner_reader`, conexión TLS efectiva según `pg_stat_ssl` y origen primario (`pg_is_in_recovery() = false`). **Este rol no existe aún**, por lo que no puede conectarse al QA actual.
- La consulta SQL al futuro almacén es `SELECT` con 4 parámetros, para una coincidencia exacta de usuario autenticado, organización, sitio y acción `publish`, `members` o `billing`. Exige `"role"='OWNER'`, `active=true`, `revoked_at IS NULL`, `not_before` vigente, `not_after` no vencido y acción presente en `allowed_actions`. La coincidencia debe ser única: 0 filas y 2 filas niegan el permiso.
- Usa `BEGIN READ ONLY`, una consulta de permiso, `ROLLBACK` y descarte de conexión. Nunca INSERT/UPDATE/DELETE/GRANT/CREATE ni SQL concatenado con datos de solicitud.
- Rechaza fuentes inconsistentes, columnas adicionales, marcas de tiempo fuera de una ventana de 2 segundos, error de SSL, rol cambiado, error de BD o respuesta ambigua.
- Produce solamente el **formato sintético** de G18 `{active,checkedAtSec,organizationId,siteId,role,source,subject}`; no es un certificado real de OWNER ni un permiso de producción. La propiedad `readiness` deja `privateOwnerStoreInstalled=false`, `trustedQaReaderRoleInstalled=false`, `productionAuthorized=false`, `formalV67Pass=0`, `decision='NO_GO'`.

### Propuesta de estructura para revisión DBA (NO APLICAR)
Antes de la creación de una tabla real, acordar un diseño que contenga como mínimo:

| Columna candidata | Significado |
|---|---|
| `subject` UUID | Usuario Auth confiable |
| `organization_id` UUID | Organización destino |
| `site_id` UUID | Sitio exacto |
| `"role"` texto restringido | Propietario actual, no metadata de cliente |
| `allowed_actions` texto[] restringido | Acciones `publish`, `members`, `billing` permitidas |
| `active` booleano | Habilitación actual |
| `not_before` / `not_after` timestamptz | Ventana de validez |
| `revoked_at` timestamptz | Revocación de vínculo OWNER |

Añadir en un plan migratorio independiente clave única `(subject,organization_id,site_id)`, restricciones sobre funciones y acciones permitidas, índices, RLS, ACL mínimos, `FORCE ROW LEVEL SECURITY` si aplica a la política de DBA, permisos exclusivamente sobre el esquema privado y prohibición de acceso a `anon`, `authenticated` y `service_role`. El lector debe usar un rol **solo de lectura**, distinto de un escritor/administrador de membresías; prohibir `SECURITY DEFINER` improvisado y la exposición por Data API. Una revocación de OWNER dentro de la BD puede coordinarse transaccionalmente con una escritura empresarial **solo tras validar orden de locks y aislamiento**; Supabase Auth es otro subsistema, de modo que no prometer atomicidad entre ambos por diseño de esta tabla.

**Ningún SQL DDL, rol, GRANT, endpoint, dato OWNER ni sesión real han sido creados o modificados.** El modelo anterior es una propuesta explícita para revisión independiente, no la verdad de un esquema existente.

## Seguridad y tests
`tests/g19-private-owner-qa-reader.test.cjs` contiene pruebas offline de rol/TLS falso, esquema inexistente, tiempos, identidad cruzada, organización/sitio, múltiples filas, errores SQL, rollback, acciones permitidas y composición sintética con el G18. Incluso al pasar, G18 sigue devolviendo únicamente `G18_SYNTHETIC_PRECOMMIT_SEQUENCE_OBSERVED_NO_GO`. No se conecta a Supabase real desde CI.

## Próximo punto de decisión para liberar V98
La cuenta QA demuestra TOTP y firma JWT AAL2 (G14/G16), y rechazo del JWT por `GET /user` tras logout (G17). **Queda sin demostrar** una operación empresarial real que mantenga atómicas sesión válida, evidencia MFA reciente, pertenencia OWNER y confirmación de base de datos. Para pasar del diseño G19 a una prueba QA real, hace falta:

1. Aprobación de esquema, seguridad y costo por responsable DBA/Seguridad humano independiente.
2. Definir el modelo de organización/sitio y cómo se valida un OWNER real, con procedimiento de alta/revocación respaldado y auditado.
3. Preparar migración aislada QA, rol de lectura realmente creado y credenciales custodiadas fuera de GitHub, **solo previa autorización concreta de escritura en QA**.
4. Ensayar RLS/ACL y roles de mínimo privilegio, incluyendo negativas `anon/authenticated/service_role`, sin exposiciones por Data API.
5. Diseñar bloqueo y coordinación de revocación auténtica de sesión antes del commit, no solo `getUser` previo, con test adversarial concurrente.
6. Mantener V67 con los 32 controles formales pendientes hasta evidencia revisada y aprobación independiente (Issue #8).

**PR #7 DRAFT / sin merge; V98 real PENDING; V67 0/32; OBS-04 PENDING; producción NO_GO.** Nada de `main`, BAZAR, FINZY, Meta, WhatsApp ni Resend modificado.

Fuentes oficiales revisadas:
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/api/securing-your-api
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/changelog.md
