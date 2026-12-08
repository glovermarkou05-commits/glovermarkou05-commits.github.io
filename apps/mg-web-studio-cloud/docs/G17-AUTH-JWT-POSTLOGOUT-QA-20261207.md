# G17 — Observación Auth del JWT tras logout (QA exclusivamente)

**Fecha:** 7 de diciembre de 2026, Ecuador. **Proyecto:** MG WEB STUDIO AUTH QA `tbfhiqkivsoeuudlpkgi`. **Rama aislada:** `qa/mg-g17-postlogout-jwt-observation-20261207`.

## Evidencia real ya verificada
En G16 el propietario ejecutó una única autenticación de cuenta QA con su factor TOTP existente:
- `USER_OBSERVED_QA_ONLY`
- `VERIFIED_TOTP_FACTOR_FOUND_QA_ONLY`
- `AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY`
- `JWT_AAL2_PUBLIC_SIGNATURE_VERIFIED_QA_ONLY`
- `LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY`

Una consulta posterior de solo lectura a Supabase confirmó proyecto `ACTIVE_HEALTHY`, 1 usuario, 1 factor `totp/verified`, 0 factores pendientes, 0 sesiones `auth.sessions`, 2 desafíos verificados (históricos), 0 filas actuales de `auth.mfa_amr_claims`. **G16 PASS como observación Auth real; V98 aún NO acreditado.**

## Resultado REAL G17 — ejecución local del propietario

**Observado el 7 de diciembre de 2026:** el propietario ejecutó el CLI G17 de forma interactiva contra la cuenta AUTH QA existente y comunicó exclusivamente los siguientes códigos, sin credenciales ni datos personales:

```text
USER_OBSERVED_QA_ONLY
VERIFIED_TOTP_FACTOR_FOUND_QA_ONLY
AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY
JWT_AAL2_PUBLIC_SIGNATURE_VERIFIED_QA_ONLY
LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY
POST_LOGOUT_JWT_REJECTED_BY_AUTH_QA_ONLY
```

**Resultado G17: PASS observacional de Auth GET /user tras sign-out.** El último código significa que el endpoint de identidad de Supabase Auth rechazó el JWT usado tras ese logout con HTTP **401 o 403**. El CLI no imprime ni conserva el JWT, el secreto TOTP, el código de 6 dígitos, correos, contraseñas, `session_id` ni contenido de la respuesta.

**Corroboración independiente con `get_project` y SQL SELECT agregado (solo proyecto QA):** proyecto `ACTIVE_HEALTHY`; `auth.users=1`; `auth.sessions=0`; `auth.mfa_factors` TOTP verificados `1`; factores pendientes `0`; desafíos MFA con `verified_at` no nulo `3`; `auth.mfa_amr_claims=0`. Los 3 desafíos son un recuento histórico de toda la base, **no** una evidencia de la operación privilegiada ni del enlace a una sesión viva.

**Límite explícito:** una respuesta 401/403 de `GET /user` después del logout no acredita revocación atómica previa al `COMMIT`, ni que PostgREST, Edge Functions, rutas comerciales o una transacción concurrente rechacen el mismo JWT. No modificar la evaluación formal V67 `0/32` ni declarar V98 `PASS`.

**Evidencia de CI G17:** workflow de pruebas sin red [47961983594](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47961983594): **146/146 tests PASS**; son mocks offline y no equivalen a la observación Auth real anterior.

## Por qué G17
Según la documentación oficial de sesiones de Supabase, el JWT de acceso puede mantener vigencia por `exp` después de ciertos cierres de sesión o revocaciones. El hecho de que una sesión ya no esté listada no prueba que una operación privilegiada en una transacción concurrente se bloquee antes de `COMMIT`. Solo se pretende estudiar la respuesta de una **lectura Auth GET /user** con el mismo JWT **después del logout**. No habrá replay de pagos, datos comerciales, operación privilegiada ni SQL.

## Cambio de código
Se añadió una opción opt-in **`--live --observe-logout`** al mismo cliente G16 QA, sin modificar el modo `--live --observe`. Requiere cuenta y factor TOTP **ya existentes**, credenciales y código TOTP introducidos únicamente en la terminal local, sin eco ni impresión de JWT, contraseña, secreto, correo ni identificadores.

Flujo:
1. LOGIN QA vía API de Supabase Auth con usuario existente.
2. `GET /user`, confirmar únicamente 1 factor `totp/verified` de ese usuario.
3. `challenge/verify` con un código TOTP actual (solo en terminal).
4. `GET /user` con JWT nuevo, verificar sujeto y, con JWKS pública ES256/RS256 cuando disponible, firma JWT y claims `aal2`.
5. `POST /logout?scope=local` para terminar la sesión y revocar refresh tokens.
6. **Solo si MFA, firma y cierre de sesión fueron todos confirmados:** una petición final `GET /user` con el mismo JWT de acceso anterior. Sin cuerpo de escritura.
7. Si `GET /user` devuelve HTTP 2xx y mismo usuario, emitir `POST_LOGOUT_JWT_STILL_ACCEPTED_BY_AUTH_QA_ONLY`. Si devuelve 401 o 403, emitir `POST_LOGOUT_JWT_REJECTED_BY_AUTH_QA_ONLY`. Cualquier otra respuesta es `POST_LOGOUT_JWT_INCONCLUSIVE_QA_ONLY`.
8. Si login, verificación MFA, firma o logout fallan, **no hay prueba residual** y se muestra `POST_LOGOUT_JWT_NOT_TESTED_QA_ONLY`.
9. No se reintenta. Nunca se imprime JWT ni la respuesta del endpoint, sólo códigos de resultado.

## Limitaciones
- La comprobación usa únicamente **Auth GET /user**, no es comprobación de validez JWT en negocio ni denegación transaccional antes de COMMIT.
- Incluso `POST_LOGOUT_JWT_REJECTED_BY_AUTH_QA_ONLY` **NO** prueba revocación atómica en otras capas.
- `POST_LOGOUT_JWT_STILL_ACCEPTED_BY_AUTH_QA_ONLY` muestra que la aplicación necesita una verificación independiente de sesión activa para operaciones sensibles; **NO** justifica cambios improvisados de privilegios SQL.
- El Auth JWT y AAL2 de G16 no acreditan rol OWNER, evento MFA autoritativo fresco del mismo `session_id` ni prueba V98 completa.
- Código no despliega ni activa nada; solo se ejecuta si el propietario lo solicita localmente. GitHub Actions usa respuestas sintéticas sin red.

## Próximo control de arquitectura V98 (fuera de G17)
Diseñar y revisar un mecanismo de **lectura primaria de sesión, evidencias de evento MFA y permisos OWNER** ligado al JWT vigente, que se compruebe junto a la operación bajo una garantía transaccional auditable. Revisión independiente V67 pendiente.

## Barreras
**PR #7 DRAFT sin merge; main intacta; V67 formal 0/32; OBS-04 PENDING; producción NO_GO.** No crear cuentas, factores MFA, tablas, políticas, grants, claves, ni cambiar BAZAR/FINZY, WhatsApp, Resend o Meta.

Fuentes:
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/docs/guides/auth/jwts
- https://supabase.com/docs/guides/auth/auth-mfa
