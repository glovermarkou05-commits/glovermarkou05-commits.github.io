# G13 — Rotación del factor TOTP verificado cuya semilla fue compartida

**Fecha:** 2026-12-07 · **Proyecto único:** MG WEB STUDIO AUTH QA, ref `tbfhiqkivsoeuudlpkgi` · **Rama aislada** `qa/mg-g13-rotate-exposed-totp-20261207`.

## Evidencia observada en prueba Auth real
La prueba G12 del propietario mostró:
- `USER_OBSERVED_QA_ONLY`
- `NO_VERIFIED_TOTP_FACTOR`
- `LOCAL_TOTP_ENROLLMENT_PENDING_VERIFY`
- `AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY`
- `LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY`

Sin embargo, el propietario copió accidentalmente **la semilla secreta de inscripción TOTP al chat**, por lo que el factor debe considerarse **expuesto**. **NO COPIAR** dicho secreto, URI, QR, contraseña, correo ni OTP en documentación, issues, commits o logs.

Una consulta SQL de solo lectura posterior confirmó `auth.users=1`, `auth.sessions=0`, `auth.mfa_factors=1`, `totp/verified=1`, `unverified=0`. Existe un registro de challenge; esa presencia no demuestra atomicidad ni reciente MFA a nivel de V98.

## Objetivo
**Retirar exclusivamente el factor TOTP verificado expuesto usando los permisos de su propia cuenta QA**, sin eliminarla ni cambiar producción. No ejecutar SQL DELETE, Auth Admin, secrets, migraciones ni BAZAR/FINZY. La documentación de Supabase establece que el usuario requiere **AAL2** para `mfa.unenroll` un factor verificado.

Referencia: https://supabase.com/docs/reference/javascript/auth-mfa-unenroll

## Etapa A — Remoción controlada y verificación por consulta independiente
G13 agrega `--live --rotate-exposed` a `qa/g08-qa-totp-local-trial.cjs`, operando exclusivamente en una consola Windows interactiva:

1. Solicita correo/contraseña temporal QA sin eco.
2. Verifica con `GET /auth/v1/user` que solo existe **un** factor `totp/verified`, sin otros factores.
3. Solicita código TOTP existente (sin eco) para challenge/verify contra Supabase; verifica que `getUser` del JWT nuevo corresponda al mismo ID.
4. A continuación pide escribir `ROTAR` localmente, de modo que **ningún DELETE se dispare antes de una confirmación inequívoca**.
5. Antes de borrar consulta una vez más `GET /user` con el token nuevo, revisa propiedad y factor exacto (ID no expuesto).
6. Envía una sola petición `DELETE /auth/v1/factors/<uuid>`, solo con token del mismo usuario y **después de MFA verificado**. El servidor obliga nivel AAL2.
7. Reconsulta `GET /user` para confirmar ausencia del factor. Emite `EXPOSED_VERIFIED_TOTP_REMOVED_QA_ONLY` únicamente al recibir aceptación y ausencia confirmada. Si la sesión se revoca o falla la consulta, devuelve `VERIFIED_TOTP_REMOVE_UNCONFIRMED` y **no reintenta automáticamente**.
8. Cierra la sesión local. Si el servidor deniega el logout porque la sesión se revocó, se revisará contadores con SQL read-only antes de afirmar limpieza.
9. **Nunca** se crea un factor nuevo en el mismo proceso; el parámetro `--rotate-exposed` es mutuamente excluyente con `--enroll` y `--reset-pending`.

Este procedimiento no se ejecuta por el asistente; el dueño mantiene control de claves, contraseña y MFA en su propio dispositivo.

## Etapa B — Registro de nueva semilla, nunca en chat
**Solo si** se confirma por conector que la cuenta sigue viva y `auth.mfa_factors=0`, ejecutar una única inscripción nueva con `--live --enroll` usando G13. El secreto TOTP generado permanecerá **solo** en el equipo local y aplicación autenticadora; el propietario enviará únicamente los códigos `*_QA_ONLY` **omitiendo la línea que contiene el secreto**. No enviar captura de pantalla del QR/terminal, no almacenar logs ni capturar el portapapeles con la semilla. El usuario puede retirar la entrada TOTP vieja de la app autenticadora cuando confirme que ya no sirve.

## Limites
- La prueba real demostró challenge/verify Supabase Auth y factor verificado, pero **no** validó V98 owner, freshness de sesión, revocación atómica, V67, OBS-04 ni producción.
- El factor real actual se considera **comprometido por revelación** hasta completar rotación. No introducirlo en un sistema real ni promover la cuenta a producción.
- `main`, PR #7 DRAFT, otras cuentas, usuarios, RLS, bases comerciales y producción sin cambios.
