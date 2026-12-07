# G15 — Evidencia MFA histórica real versus requisitos V98 de sesión activa
**Fecha:** 2026-12-07 · **Proyecto exclusivo:** MG WEB STUDIO AUTH QA `tbfhiqkivsoeuudlpkgi` · **Rama:** `qa/mg-g15-v98-provenance-readonly-20261207`

## Problema concreto
G14 terminó de forma satisfactoria en el equipo del propietario: `PRIVATE_TOTP_DIALOG_SHOWN_QA_ONLY`, `AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY`, `LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY`. El resultado demuestra que Supabase Auth verificó un desafío y que el secreto no se imprimió en la terminal del dueño. **No equivale a que exista una sesión AAL2 activa ni acredita un evento MFA reciente para una futura operación privilegiada V98.**

## Verificación real con conector QA, sin escrituras ni identidades
Con `get_project` se comprobó que solo se consultó el proyecto `MG WEB STUDIO AUTH QA` (ACTIVE_HEALTHY). Se consultó el catálogo de columnas y se ejecutaron únicamente SELECT agregados en Postgres QA. Observado:

| Evidencia | Valor |
| --- | ---: |
| auth.users | 1 |
| auth.mfa_factors totp/verified | 1 |
| auth.mfa_factors totp/unverified | 0 |
| auth.mfa_challenges con verified_at no nulo y factor verificado actual | 1 |
| auth.sessions | 0 |
| auth.sessions AAL2 | 0 |
| auth.mfa_amr_claims | 0 |

**Interpretación:** hay un factor MFA verificado y un desafío validado **históricos**. El usuario cerró la sesión local y no queda ninguna fila de sesión. Nada de esto demuestra la unión JWT firmado ↔ sesión **activa** ↔ último evento MFA específico ↔ permiso OWNER actual. Un reto histórico no constituye un pase V98 válido. Tampoco un count de 0 en `auth.sessions` demuestra revocación atómica antes de COMMIT.

El SQL de revisión está en `qa/g15-v98-provenance-readonly.sql` y es solo lectura: cuenta filas y el cruce `factor_id` dentro del motor, sin devolver identificadores, fechas de retos, credenciales, tokens, semilla MFA, emails, códigos ni contenido de recibos.

## Adaptadores y barreras
- V98 `createTrustedAssuranceAdapterV98` conserva tres proveedores de backend independientes: `verifyBoundJwt`, `readPrimarySession`, `readAuthoritativeFactor`. Son inyectados y simulados en pruebas unitarias; **no se conectan aquí a Supabase real**. El contrato exige firma/emisor/audiencia/exp/session_id, lectura primaria no revocada menor a 2 segundos, evento MFA autoritativo de la misma sesión con fuente independiente y antigüedad máxima de 300 segundos. Exige que esos proveedores sean confiables; no puede fabricarse el comprobante a partir de JWT AAL2 o factor enrolado.
- G07 verifica la forma de llamar a los métodos oficiales `getUser(jwt)` y `getAuthenticatorAssuranceLevel(jwt)` con un cliente simulado, pero su respuesta no es un proveedor V98.
- G05 exige identidad, roles OWNER de fuente privada y atestación V98; un JWT AAL2 o `user_metadata` nunca autoriza operación privilegiada.
- G15 agrega `server/g15-v98-provenance-gate.cjs`, clasificador de instantáneas solo agregado, que nunca retorna una acreditación V98, permisos OWNER ni autorización de producción, incluso si se observan sesiones AAL2. Su salida actual esperada es `HISTORICAL_TOTP_VERIFIED_NO_ACTIVE_SESSION_QA_ONLY`.
- `tests/g15-v98-provenance-readonly.test.cjs` incorpora 13 casos que ensayan negativa con factor histórico, código G14, señal G07, falta/revocación de sesión, eventos con más de 300 segundos, entrada malformada y SQL solo SELECT. El workflow G15 ejecuta también suites V98, G05, G07 y G14, únicamente offline.

## Puertas antes de prueba V98 real
1. **Firmas y session_id:** integrar un verificador criptográfico soportado por el tipo de firma real del proyecto (Supabase getClaims + JWKS si aplica), con issuer/audience/exp y user actual, sin confiar en payload JWT decodificado localmente.
2. **Sesión primaria y revocación:** establecer un mecanismo de backend con permisos mínimos que verifique sesión vigente/revocación y no equipare JWT no expirado con sesión activa. La API oficial `getUser(jwt)` no certifica por sí sola que no exista carrera de revocación antes de COMMIT.
3. **MFA fresco ligado a la misma sesión:** disponer de un evento servidor con ID de sesión, usuario, factor y hora verificable; evitar usar únicamente `aal2`, `auth.mfa_factors` o un challenge histórico.
4. **Owner actual:** fuente de roles privada verificada, no `user_metadata`, con enlace a organización/operación y revocación de permisos.
5. **Integración transaccional:** validar denegación y anti-replay antes del COMMIT de la operación sensible. Conservar V67 0/32 y revisión independiente hasta evidencia formal.
6. Diseñar prueba real con usuario existente y TOTP ya inscrito, sin crear nuevos factores, sin tocar producción ni fusionar PR #7; solicitar autorización específica para cualquier nueva escritura en QA/backend.

## Estado
**G15:** validación de procedencia/instantánea de Auth QA, no autorización V98. **V98 remoto: PENDING**, fuente OWNER: PENDING, anti-replay/COMMIT: PENDING. **V67 formal: 0/32; OBS-04: PENDING; PR #7: DRAFT sin fusión; producción: NO_GO.** Se conserva el usuario/factor MFA G14. Ningún cambio a roles, políticas, migraciones, datos comerciales, emails, WhatsApp, Meta, Resend, FINZY ni BAZAR.

Fuentes oficiales:
- https://supabase.com/docs/reference/javascript/auth-mfa-getauthenticatorassurancelevel
- https://supabase.com/docs/guides/auth/jwt-fields
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/docs/guides/auth/auth-mfa
- https://supabase.com/changelog.md

Referencias del proyecto:
- `docs/V98-ADAPTADOR-SEGURO-SESION-MFA-20261102.md`
- `docs/G05-OWNER-IDENTITY-QA-CONTRACT-20261206.md`
- `docs/G07-SUPABASE-AUTH-AAL-QA-PROBE-20261206.md`
- `docs/G14-PRIVATE-TOTP-SECRET-WINDOW-20261207.md`
