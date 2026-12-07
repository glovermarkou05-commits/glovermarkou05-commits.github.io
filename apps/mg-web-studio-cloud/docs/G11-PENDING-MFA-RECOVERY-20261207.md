# G11 — Recuperación de factor TOTP no verificado (QA únicamente)

**Fecha:** 7 dic 2026, Guayaquil · **Proyecto:** `MG WEB STUDIO AUTH QA`, ref `tbfhiqkivsoeuudlpkgi` · **Rama:** `qa/mg-g11-totp-pending-recovery-20261207` basada en G10. No fusionar ni publicar.

## Incidente observado
Segundo intento del propietario con G10: `USER_OBSERVED_QA_ONLY`, `NO_VERIFIED_TOTP_FACTOR`, `ENROLL_UNCONFIRMED`, `LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY`.

## Comprobaciones en vivo (solo SQL SELECT)
- Supabase QA `ACTIVE_HEALTHY`.
- `auth.users=1`, `auth.sessions=0`, `auth.mfa_factors=1`, `auth.mfa_challenges=0`.
- Estado único `factor_type='totp'`, `status='unverified'`, sin factores verificados.
- Auth logs (campos de estado y método únicamente) mostraron POST 200 y logout 204 pero no exponen el payload MFA. No se puede concluir de estos logs por qué la herramienta declaró `ENROLL_UNCONFIRMED`.

**Conclusión:** el servidor **creó realmente** un factor pendiente. G10 rechazó o no pudo interpretar la respuesta del servidor. No repetir `--enroll` mientras ese factor persista: podría crear un duplicado o bloquear los ensayos.

## Recuperación en dos etapas con consentimiento del dueño

### Etapa 1 — Solo retirar factor pendiente
Se amplió el CLI existente `qa/g08-qa-totp-local-trial.cjs` con `--live --reset-pending`, protegido por:
1. Proyecto QA y origen HTTPS fijos.
2. Inicio de sesión local con cuenta temporal QA y clave `sb_publishable_...`, sin servicio secreto.
3. Lectura `GET /auth/v1/user` para verificar la identidad y localizar **exactamente 1** factor `totp/unverified`, sin otros factores.
4. Confirmación escrita **`BORRAR`** localmente. Si no se escribe, **no se envía ninguna solicitud DELETE**.
5. Única escritura del CLI: `DELETE /auth/v1/factors/<factor-uuid>` del propio usuario, con bearer JWT de la cuenta QA.
6. Reconsulta de `GET /user` para confirmar que el factor se ha retirado. Devuelve `PENDING_TOTP_FACTOR_REMOVED_QA_ONLY` solo si el servidor acepta y el factor deja de aparecer.
7. Cierra la sesión local con `POST /logout?scope=local`. El JWT todavía puede seguir válido hasta su expiración; no se ha demostrado revocación atómica.
8. **No** crear un nuevo factor en la misma ejecución. Nunca mezclar `--reset-pending` y `--enroll`.

Tras el mensaje de eliminación, **revisar contadores SQL por conector** antes de autorizar la segunda etapa de enrolamiento. Si se recibe `PENDING_TOTP_REMOVE_NOT_CONFIRMED`, detenerse y comprobar el servidor. No utilizar SQL DELETE, triggers ni service role.

### Etapa 2 — Enrolamiento corregido después de confirmar 0 factores
Al futuro ejecutar `--live --enroll`, se interpretan únicamente las propiedades `totp.secret` o el `secret` de una `otpauth://totp/...` de Auth, sin solicitudes a URLs externas. El secreto solo aparece en la terminal local del propietario, no debe copiarse al chat ni guardarse en logs. Si una inscripción crea el factor pero falta un secreto utilizable, devuelve `ENROLL_UNCONFIRMED` con códigos sanitizados `MOTIVO_QA` y `HTTP_QA` y prohíbe repetir el alta automáticamente. No se muestran secretos, JWT, respuestas brutas, emails ni datos personales.

La segunda etapa requiere el consentimiento del propietario y confirmar eliminación previa. **No ejecutar dos fases seguidas sin revisar el resultado.**

## Ejecución local futura
Descargar el archivo fijo G11 desde la referencia de commit que quede **CI PASS**; comprobar `node --check`; introducir `MG_QA_PUBLISHABLE_KEY` en PowerShell con `Read-Host`, y ejecutar en terminal interactiva:
`node $archivo --live --reset-pending`.
Introducir email y contraseña solamente en la terminal. Si identifica el factor exacto, introducir `BORRAR` cuando lo pida. Nunca compartir la clave publicable/contraseña en el chat. Después `Remove-Item Env:\MG_QA_PUBLISHABLE_KEY`.

## Validación
La suite de GitHub Actions de esta rama usa mocks de transporte y usuarios sintéticos, nunca llama a Auth real, y cubre rutas DELETE, identidad, TOTP pendiente único/múltiple, confirmación, errores de API, respuesta sin secreto y la separación estricta entre eliminación e inscripción.

## Barreras intactas
`main` sin cambios; PR #7 sigue DRAFT y sin fusionar; OBS-04 PENDING; V67 0/32 formal; producción **NO_GO**. Ningún cambio a otros proyectos, correos, Resend, WhatsApp, Meta, Lovable, FINZY ni BAZAR-ONLINE.
 
Fuentes oficiales:
- https://supabase.com/docs/reference/javascript/auth-mfa-unenroll
- https://supabase.com/docs/reference/javascript/auth-mfa-enroll
- https://supabase.com/docs/guides/auth/auth-mfa/totp
- https://github.com/supabase/auth/blob/master/openapi.yaml
