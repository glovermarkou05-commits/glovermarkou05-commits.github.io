# G12 — Diagnóstico seguro del fallo MFA TOTP después de G11

**Fecha:** 2026-12-07 · **Proyecto:** MG WEB STUDIO AUTH QA `tbfhiqkivsoeuudlpkgi` · **Rama aislada:** `qa/mg-g12-enroll-response-size-diagnostics-20261207`.

## Incidente real confirmado
El propietario ejecutó la recuperación G11 y obtuvo `PENDING_TOTP_FACTOR_REMOVED_QA_ONLY`, verificado después con `auth.mfa_factors=0`. Luego ejecutó `--live --enroll` y comunicó:
```text
USER_OBSERVED_QA_ONLY
NO_VERIFIED_TOTP_FACTOR
ENROLL_UNCONFIRMED
MOTIVO_QA: HTTP_REJECTED_QA_ONLY
LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY
```
**No apareció `HTTP_QA`**.

La lectura independiente de Supabase *después* de ese incidente mostró: `auth.users=1`, `auth.sessions=0`, `auth.mfa_factors=1`, `status=unverified`, `verified=0`. Esto prueba que el servidor recibió una inscripción y creó un factor, aunque la herramienta no completó el procesamiento de la respuesta. Los logs HTTP agregados muestran respuestas exitosas POST 200, sin asociar sin ambigüedad qué POST fue. No reproducir ni enviar credenciales o código TOTP.

## Nueva hipótesis y causa de ambigüedad
En G11 el transporte rechazaba los cuerpos JSON mayores a **65.536 caracteres** con `AUTH_RESPONSE_TOO_LARGE`. El código de MFA `totp.qr_code` puede ser SVG (con miles de caracteres) y el mismo cuerpo contiene el secreto TOTP. Un cuerpo demasiado grande, error de lectura o parseo de JSON se propagaba como excepción y el método `call()` la convertía a `null`. Posteriormente `enrollTotp()` devolvía `HTTP_REJECTED_QA_ONLY` con estado 0, sin distinguir si el servidor había rechazado o la herramienta no había podido leer su respuesta. **El límite es un posible origen, aún no demostrado sin diagnóstico real.**

## Modificaciones G12
1. Se admite un cuerpo JSON hasta 2 MiB, sin imprimir ni guardar el SVG, el cuerpo HTTP, los secretos, la contraseña ni tokens.
2. El transporte convierte errores en etiquetas limitadas: `FETCH_TIMEOUT_QA_ONLY`, `FETCH_ABORTED_QA_ONLY`, `FETCH_FAILED_QA_ONLY`, `RESPONSE_READ_FAILED_QA_ONLY`, `INVALID_JSON_QA_ONLY`, `AUTH_RESPONSE_TOO_LARGE_QA_ONLY`. Solo la **clase** de error, nunca el mensaje ni stack.
3. `HTTP_REJECTED_QA_ONLY` queda reservado para respuestas HTTP realmente fallidas (`status` no 2xx). En errores de transporte se muestra la categoría sin datos sensibles. El estado HTTP se comunica si es conocido y es entero.
4. Una respuesta inválida o cualquier estado de inscripción no confirmado bloquea un **segundo intento dentro de la misma sesión**. La posibilidad de que el servidor haya creado un factor exige revisar `auth.mfa_factors` antes de un nuevo intento.
5. No se cambian el dominio fijo de QA, credenciales, roles, JWT, APIs de TOTP, MFA real, base de datos, RLS, funciones, PR #7, producción ni las barreras V98/V67.
6. La suite de pruebas con transporte simulado cubre JSON con SVG de 160–200 KB, límites de 2 MiB, errores de lectura, tiempo agotado, JSON inválido, HTTP 403 y ausencia de exposición de secretos. No se conectan a Supabase en CI.

## Recuperación segura para el propietario
**El factor pendiente existe hoy. No ejecutar `--enroll` de nuevo.** G11 ya dispone de la opción `--live --reset-pending` con confirmación local `BORRAR` que elimina solo ese TOTP `unverified` de la cuenta autenticada, comprueba `GET /user` y termina la sesión. Tras ejecución, el asistente debe verificar por consulta de solo lectura que `auth.mfa_factors=0` antes de indicar el ensayo de G12.

**El próximo ensayo G12 requiere un único intento**, con archivo descargado desde commit aprobado CI. Si vuelve a fallar, se debe comunicar solo `MOTIVO_QA`, `HTTP_QA` y códigos de resultado; nunca compartir `totp.secret`, `totp.qr_code`, `otpauth://...`, access/refresh tokens, capturas del terminal, correo ni contraseñas.

## Barreras de producción
Se mantiene `main` intacta, PR #7 `DRAFT` sin merge, V67 formal `0/32`, OBS-04 pendiente, producción **NO_GO**. La suite es totalmente offline; no se realizaron altas ni borrados mediante automatización del asistente.

Referencias:
- https://supabase.com/docs/reference/javascript/auth-mfa-enroll
- https://supabase.com/docs/reference/javascript/auth-mfa-unenroll
- https://supabase.com/docs/guides/auth/auth-mfa/totp
- https://supabase.com/changelog.md
