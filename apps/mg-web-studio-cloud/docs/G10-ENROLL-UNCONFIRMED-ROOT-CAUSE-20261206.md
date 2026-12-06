# G10 — Corrección de `ENROLL_UNCONFIRMED` observada en ejecución QA real

**Fecha:** 2026-12-06 · **Proyecto:** MG WEB STUDIO AUTH QA / `tbfhiqkivsoeuudlpkgi`.
**Estado:** Diagnóstico real + corrección de código en rama aislada, no ejecutada contra autenticación real por el asistente.

## Observación real (únicamente códigos recibidos del propietario)
```text
USER_OBSERVED_QA_ONLY
NO_VERIFIED_TOTP_FACTOR
ENROLL_UNCONFIRMED
LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY
```
El propietario ejecutó G09 en PowerShell. Su identidad QA fue verificada; la inscripción no se confirmó y el cierre de sesión fue aceptado. **No solicitar ni recopilar contraseñas, correo, claves publicables, TOTP, secretos MFA ni tokens en el chat.**

## Verificación independiente en Supabase tras el incidente
El proyecto estaba `ACTIVE_HEALTHY`. Una consulta SQL de solo lectura observó `auth.users=1`, `auth.sessions=0`, `auth.mfa_factors=0`, `auth.mfa_challenges=0`. El agrupamiento por estado/tipo de factor no mostró ninguna fila. En consecuencia, **no existen factores MFA pendientes ni verificados** y no se requiere borrar duplicados antes de ensayar otra vez.

## Causa raíz identificada
G09 separó correctamente la consulta de factores (GET `/auth/v1/user`) de su creación (POST `/auth/v1/factors`), pero **el filtro de métodos y rutas de `createG08QaAuthTransport` eliminó por error el permiso para `POST /factors`**. La máquina de estados solicitaba esa ruta y el transporte lanzaba `INVALID_QA_AUTH_REQUEST` antes de contactar a Supabase; el método `call()` atrapaba la excepción y devolvía `null`, por lo que el usuario veía `ENROLL_UNCONFIRMED`. No hay razón para cambiar la contraseña o crear una cuenta nueva.

El problema pasó inadvertido en G09 porque los tests anteriores inyectaban `request()` como *mock* y **no ejercitaban el transporte real** al llamar `enrollTotp()`. Una suite de 28 pruebas sintéticas aprobadas no implicaba que la petición HTTP estuviera correctamente permitida.

## Reparación
- `POST /token?grant_type=password` — permite login.
- `GET /user` — comprueba identidad y consulta factores.
- **`POST /factors` — permite enrolamiento SOLO con JWT de usuario autenticado.**
- `POST /factors/<UUID>/challenge` y `/verify` — desafío y verificación TOTP.
- `POST /logout?scope=local` — sesión local solamente.
- La lista de rutas se vincula al método; se siguen rechazando `GET /factors`, `POST /admin/users`, rutas arbitrarias, cierre de sesión global y diferentes proyectos.
- Añadidas pruebas que combinan la máquina de estados y el transporte real con `fetchImpl` simulado. Sin ellas se habría repetido el incidente.

## Instrucciones cuando el workflow de G10 esté completamente PASS
En Windows, reemplazar **el archivo local antiguo** por el G10 con commit fijo confirmado en el mensaje de entrega. Verificar `node --check`; utilizar la clave **publishable** existente del mismo QA, introducir correo/contraseña únicamente en una terminal local y ejecutar `--live --enroll` cuando no haya ninguna grabación de pantalla. El secreto TOTP de enrolamiento se mostrará localmente para añadirlo en la aplicación autenticadora, luego se introducirá el código de seis cifras. Enviar por chat **solo códigos de resultado**.

Si aparece otro error de inscripción, consultar nuevamente contadores y logs sanitizados antes de reintentar. No duplicar factores ni habilitar proveedor SMS/correo.

## Límites no superados
- El diagnóstico y la reparación no equivalen a factor TOTP real verificado.
- `getUser`, AAL2 y logout local **no** prueban revocación atómica, evento MFA reciente autoritativo, organización OWNER o preparación para producción V98.
- PR #7 `DRAFT`, `main` intacto, OBS-04 pendiente, V67 formal 0/32, producción `NO_GO`.
- No cambiar Supabase, migraciones, usuarios QA, TOTP, RLS, roles, certificados, servicios externos, correos, Meta/Resend, FINZY ni BAZAR.

Referencias oficiales: https://supabase.com/docs/guides/auth/auth-mfa/totp y https://supabase.com/docs/reference/javascript/auth-mfa-enroll.
