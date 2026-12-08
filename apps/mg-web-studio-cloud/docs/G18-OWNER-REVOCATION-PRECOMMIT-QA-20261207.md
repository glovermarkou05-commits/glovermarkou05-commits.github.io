# G18 — Contrato de operaciones privilegiadas, revocación y permisos OWNER

**Fecha:** 7 de diciembre de 2026 (Ecuador). **Proyecto:** MG WEB STUDIO AUTH QA, ref `tbfhiqkivsoeuudlpkgi`. **Rama aislada:** `qa/mg-g18-privileged-precommit-review-20261207`. **Producción:** NO_GO.

## Antecedentes efectivos

- G14: usuario QA con TOTP verificado, sin publicar la semilla.
- G16: el propietario observó Auth real + TOTP y JWT AAL2 firmado con clave pública.
- G17: el propietario observó `POST_LOGOUT_JWT_REJECTED_BY_AUTH_QA_ONLY`, lo que demuestra rechazo de **GET /auth/v1/user tras el cierre**, no protección de una transacción empresarial. Su expediente está documentado en `docs/G17-AUTH-JWT-POSTLOGOUT-QA-20261207.md`; [CI G17 #47962436682](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47962436682) 146/146.
- V98 exige 3 proveedores confiables: JWT firmado y vinculado, lectura primaria de sesión, evento MFA fresco ligado a la misma sesión. G05 añade el vínculo OWNER actual y V97 comprueba recurso/acción. V119 ya demostró en PostgreSQL 17 desechable que ledger y efecto **ficticio** se confirman juntos; sus proveedores Auth son simulados, por lo que no demuestra revocación atómica entre Auth externo y PG.

## Consulta QA real (solo SELECT, sin revelar usuarios o secretos)

Consulta de catálogo a `pg_roles`, `has_schema_privilege` y `has_table_privilege`:

| Rol | SELECT auth.sessions | SELECT auth.mfa_amr_claims | SELECT auth.mfa_challenges | BYPASSRLS |
| --- | :---: | :---: | :---: | :---: |
| mg_qa_mfa_challenge_journal | NO | NO | NO | NO |
| mg_qa_mfa_receipt_issuer | NO | NO | NO | NO |
| mg_qa_mfa_receipt_reader | NO | NO | NO | NO |
| anon | NO | NO | NO | NO |
| authenticated | NO | NO | NO | NO |
| service_role | NO | NO | NO | SÍ |

Los 3 roles de backend ni siquiera tienen `USAGE` en el esquema `auth`. Ello es apropiado para limitar exposición, pero significa que **ninguno puede ser presentado como un lector autorizado de sesiones o MFA interno** sin una arquitectura nueva. La existencia de BYPASSRLS en `service_role` no implica SELECT sobre esas tablas ni justifica concedérselo para este fin.

El catálogo de esquemas privados `mg_%` mostró únicamente `mg_qa_mfa_challenges` (1 tabla) y `mg_qa_mfa_receipts` (1 tabla). **No se encontró en este inventario ninguna fuente privada MG para permisos OWNER de organización/sitio**. No afirmar ausencia global de cualquier otro almacén externo sin examinarlo; sí registrar que no hay fuente OWNER aprobada identificada en este proyecto.

Al cierre de la comprobación: proyecto `ACTIVE_HEALTHY`, 1 usuario QA, 1 factor `totp/verified`, 0 sesiones.

## Entregable técnico (solo mocks y contrato)

`server/g18-privileged-precommit-qa-contract.cjs` implementa `createG18PrivilegedPrecommitQaContract` restringido a `G18_OFFLINE_SYNTHETIC_ONLY` con referencia exacta de proyecto QA. Rechaza por defecto si falta cualquiera de los proveedores **inyectados y simulados**:

1. `verifySignedJwt`: firma/emisor/audiencia y sujeto/sesión AAL2 según contrato, nunca `user_metadata`.
2. `readPrimarySession`: misma sesión, `active`, origen primario, comprobación de revocación y antigüedad máxima 2 segundos.
3. `readAuthoritativeMfaEvent`: evento verificado genuino en contrato, misma sesión/usuario, referencia invariable y antigüedad máxima 300 segundos; no basta un `aal2` en JWT ni un factor inscrito.
4. `readOwnerBinding`: rol OWNER actual y específico del sujeto, organización, sitio y acción desde `PRIVATE_QA_OWNER_ROLE_STORE` (fuente privada que aún NO existe como integración validada).
5. `runDisposableAtomicTransaction`: **solo simulador desechable**, con revalidación de los tres últimos proveedores una vez en la ventana previa al commit; si cambia sesión, MFA u OWNER, no se confirma la acción ficticia.

Incluso con todos los fixtures positivos, la salida se limita a `G18_SYNTHETIC_PRECOMMIT_SEQUENCE_OBSERVED_NO_GO`, con `productionAuthorized=false`, `ownerAuthorized=false`, `realRevocationAtomic=false` y V67 0/32. **Ningún método ejecuta una operación comercial real.** No crea BD, roles, RLS, políticas, vistas, endpoints ni publicaciones.

Las pruebas adversarias incluyen tokens falsos, rol desde `user_metadata`, identidad/sesión cruzada, eventos MFA vencidos, autorización OWNER retirada, revocación entre validaciones, replay y commit desconocido. `tests/g18-privileged-precommit-qa-contract.test.cjs` comprueba estas negativas con respuestas sintéticas.

## Decisión de arquitectura y dependencia real

**G18 NO se puede conectar honestamente al producto hasta resolver:**

1. Fuente autoritativa de **sesión activa/revocación** con privilegios mínimos, sin lectura directa a `auth.sessions` desde el frontend ni abrir a todos los roles. Evitar asumir que un `getUser(jwt)` anterior es linealizable con otro COMMIT.
2. Evento **MFA fresco ligado a subject+session_id** emitido por el servidor y comprobado de forma independiente, incluyendo procedencia y defensa contra replay.
3. Fuente privada real **OWNER por organización/sitio** consultable por backend de mínimo privilegio, con control de pertenencia/acción; nunca `user_metadata`.
4. **Coordinación transaccional demostrable** entre la revocación de sesión y la operación privilegiada o una política explícita compensatoria/denegación que acepte y documente la ventana de carrera. Si Supabase Auth modifica sesiones fuera de la transacción PG del negocio, `SELECT ... FOR UPDATE` en una tabla separada **no basta** para prometer atomicidad cruzada.
5. Prueba PostgreSQL temporal + revisión independiente DBA/Seguridad antes de autorizar nuevos privilegios o escrituras reales en QA.
6. Seguimiento V67 en Issue #8, sin recalificar controles como PASS antes de evidencias y aprobación independiente.

## Límites

**G18 = CONTRATO + PRUEBAS OFFLINE, no validación real V98 ni V67.** PR #7 sigue DRAFT, sin merge. No tocar main ni Supabase producción, y no activar WhatsApp, Resend, Meta, BAZAR-ONLINE, FINZY ni sistemas comerciales. No repetir inscripción TOTP ni enviar secretos.

Documentación oficial revisada:
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/docs/guides/auth/auth-mfa
- https://supabase.com/docs/guides/auth/jwt-fields
- https://supabase.com/changelog.md
