# G08 — Herramienta local para probar Auth + TOTP real de MG Web Studio QA

**Fecha:** 2026-12-06 · **Proyecto exacto:** MG WEB STUDIO AUTH QA (`tbfhiqkivsoeuudlpkgi`) · **Código en rama QA aislada**. Ningún despliegue ni publicación.

## Verificaciones en vivo antes de preparar el ensayo
- Proyecto Supabase `ACTIVE_HEALTHY`, PostgreSQL 17.11.
- Tablas `auth.users`, `auth.sessions`, `auth.mfa_factors` y `auth.mfa_challenges`: **0 registros cada una** al comprobarlas. Es **imposible** afirmar que se probó TOTP real sin una cuenta de prueba.
- `get_publishable_keys` mostró una clave moderna `default` de tipo `publishable` y una clave legado `anon`. No se copiaron sus valores a GitHub ni a este expediente. No se usa nunca `service_role`.
- Rama precedente G07: 19/19 tests de respuestas simuladas PASS; eso no constituye autenticación real.

## Nueva herramienta G08 (preparada, NO ejecutada sobre Auth real)
`qa/g08-qa-totp-local-trial.cjs` usa Node.js 22 y únicamente APIs HTTP estándar de Supabase Auth. **No requiere npm, paquetes externos, SDK importado, scripts PowerShell que desactiven seguridad, ni un servidor expuesto**. Exige ejecución local explícita mediante `--live`; importa el módulo sin hacer solicitudes. No se ejecuta en GitHub Actions.

La herramienta:
1. Pide el correo y contraseña de **una cuenta Auth temporal ya existente en ESTE proyecto QA**, dentro de una terminal local, con contraseña oculta. **Nunca registra ni muestra la contraseña**, token ni correo. No crea cuentas.
2. Verifica la identidad autenticada mediante `POST /auth/v1/token?grant_type=password` y `GET /auth/v1/user` contra el origen HTTPS fijado `https://tbfhiqkivsoeuudlpkgi.supabase.co`. Un resultado no coincidente bloquea la prueba.
3. Consulta los factores mediante `GET /auth/v1/factors`, comprueba si existe un único factor TOTP verificado. No lee factores de otra cuenta.
4. **Solo con el argumento adicional `--enroll`**, si falta factor, solicita el alta TOTP en la cuenta de QA y presenta **una sola vez en la terminal local** la clave de inscripción TOTP. El propietario debe añadirla manualmente a su aplicación autenticadora; no compartir el secreto ni tomar capturas. La cuenta queda modificada por esta opción *solo cuando se ejecute localmente*, no en CI.
5. Envía el desafío TOTP (`/factors/{id}/challenge`) y el código de 6 dígitos ingresado localmente (`/factors/{id}/verify`). En caso afirmativo, comprueba nuevamente con `/user` que el token de sesión devuelto corresponde a la misma identidad.
6. Solicita `POST /auth/v1/logout` y elimina sus referencias locales a la sesión incluso si falla la red. **Salir de la sesión puede revocar refresh tokens sin revocar inmediatamente los JWT de acceso**; no presentarlo como revocación atómica.

**No mostrar mensajes completos de excepción, headers, códigos TOTP, tokens, claves ni emails en consola; solo códigos de resultado.** El secreto de inscripción TOTP es la única excepción explícita: el dueño tiene que introducirlo en su autenticador en su propio equipo. Si graba o comparte pantalla o el terminal guarda un registro, no debe usar la opción `--enroll`.

## Cómo ejecutar en Windows, solo cuando haya una cuenta temporal autorizada

1. Desde <https://supabase.com/dashboard/project/tbfhiqkivsoeuudlpkgi/auth/users> revisar el apartado **Authentication → Users**. No crear ni invitar usuarios ni provocar correo automático hasta autorizar por separado la identidad temporal y su eliminación posterior.
2. Consultar la clave pública **default / publishable** en **Settings → API Keys** del mismo proyecto. No usar una clave `secret` ni `service_role`, y verificar el nombre del proyecto.
3. En PowerShell local, abrir el repositorio en una copia separada de la rama G08 e introducir:

```powershell
$env:MG_QA_PUBLISHABLE_KEY = Read-Host "Clave publishable del proyecto Auth QA"
node .\apps\mg-web-studio-cloud\qa\g08-qa-totp-local-trial.cjs --live
Remove-Item Env:\MG_QA_PUBLISHABLE_KEY -ErrorAction SilentlyContinue
```

4. Si la cuenta QA no tiene factor TOTP, la opción `--live` **no lo creará**. Solo después de la autorización específica de enrolamiento y con la pantalla libre de grabaciones, usar `--live --enroll` y registrar la clave localmente en Google Authenticator, Microsoft Authenticator u otra app compatible.
5. Revisar los códigos de salida. `AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY` indica un desafío real aceptado **solo si efectivamente se ejecutó el script contra el servidor QA**. No significa que la aplicación tenga rol OWNER ni que se hayan aprobado controles V98/V67.
6. Tras la prueba, revisar la sesión y el factor en QA, revocar y eliminar la cuenta temporal desde el panel de Supabase con controles acordados, y verificar que los contadores vuelvan a su línea base (la eliminación es explícita, no automática).

La terminal necesita ser interactiva (`stdin.isTTY`); no funciona en CI ni mediante redirección de entradas. El código escrito en GitHub es público y debería revisarse antes de emplearlo con cualquier cuenta real. **No utilizar cuentas personales ni credenciales de producción**.

## Pendientes que mantienen producción bloqueada
- No hay cuenta QA temporal ni TOTP real verificados todavía.
- La herramienta comprueba un desafío de Supabase, pero no provee una prueba de autorización de la organización ni garantía de revocación inmediata del JWT.
- El contrato V98 sigue exigiendo un evento MFA autoritativo reciente, revalidación primaria de sesión y protección transaccional antes de COMMIT; el CLI no exporta `readTrustedAssurance` ni conecta operaciones privilegiadas.
- Revisión independiente de seguridad V67: **0/32 formal**. `OBS-04` PENDING, PR #7 DRAFT/NO MERGE y **producción NO_GO**.
- No se modifica `main`, PR #7, Supabase Auth (en esta entrega), Lovable, BAZAR-ONLINE, FINZY, Meta, correo/Resend, DNS, datos reales o producción.

## Seguridad y fuentes
- <https://supabase.com/docs/guides/auth/passwords>
- <https://supabase.com/docs/guides/auth/auth-mfa/totp>
- <https://supabase.com/docs/guides/auth/sessions>
- <https://supabase.com/docs/reference/javascript/auth-getuser>
- <https://supabase.com/docs/reference/javascript/auth-signout>
- <https://github.com/supabase/auth/blob/master/openapi.yaml>

**Ejecución de QA en GitHub:** `node --check` y `node --test apps/mg-web-studio-cloud/tests/g08-qa-totp-local-trial.test.cjs` con mocks 100 % en memoria. Los tests no llaman a Supabase ni crean usuarios/factores.
