# G09 — Endurecimiento del ensayo real de Supabase Auth / TOTP en QA

**6 de diciembre de 2026.** Rama aislada `qa/mg-g09-totp-factor-endpoint-hardening-20261206`; base G08 `169c793bee22c6bc6c3f70a3e9d849e6a963619d`.

## Problema corregido
La herramienta G08 intentaba descubrir factores con un supuesto `GET /auth/v1/factors`. La implementación oficial de `mfa.listFactors()` deriva sus resultados de `getUser()`, y el contrato de `POST /factors` pertenece a **enrolamiento**, no al listado. Un ensayo real con la ruta anterior podía fallar con 404 y bloquear el registro TOTP, a pesar de 22/22 pruebas con mocks. **Un test simulado aprobado no sustituye la validación de la API oficial.**

## Correcciones G09
1. Se consulta `GET /auth/v1/user` **con el JWT del usuario autenticado** y se valida que `user.id` coincida con la identidad inicial antes de inspeccionar `user.factors`.
2. Los factores ausentes o `null` se interpretan como lista vacía (comportamiento equivalente al SDK); los valores no-array generan `FACTORS_UNAVAILABLE` y bloquean la inscripción.
3. Un TOTP ya inscrito pero **unverified** genera `PENDING_TOTP_FACTOR_REQUIRES_MANUAL_REVIEW` en lugar de crear otro factor de manera silenciosa. Si hay varios factores verificados, se pide revisión manual.
4. Se descarta `GET /auth/v1/factors` de los endpoints permitidos. `POST /auth/v1/factors` queda disponible **solo** con el modo local `--live --enroll` y usuario QA ya identificado.
5. El cierre de sesión apunta a `POST /auth/v1/logout?scope=local`, no al cierre global que puede afectar otros dispositivos. La expiración de JWT sigue sin probarse como inmediata.
6. Se añadieron pruebas sintéticas para respuestas `user.factors` válidas/vacías/malformadas, cambio de usuario entre solicitudes, TOTP pendiente y limitación de cierre de sesión.

## Evidencia real y estado del alcance
El conector Supabase verificó que `MG WEB STUDIO AUTH QA` / `tbfhiqkivsoeuudlpkgi` sigue `ACTIVE_HEALTHY`, con `auth.users=0`, `auth.sessions=0`, `auth.mfa_factors=0`. PR #7 sigue abierta `DRAFT` sin fusionar. No se crearon usuarios de Auth ni sesiones, ni se activaron correos de prueba.

Las pruebas GitHub Actions de esta rama son **solamente en memoria, sin credenciales ni llamadas externas**. Incluso después de completar el futuro ensayo manual de TOTP, el resultado de la herramienta deja `ownerAuthorized:false`: no constituye prueba de propiedad, acceso transaccional, revocación atómica, ni evento reciente verificado por V98. V67 formal `0/32`, OBS-04 pendiente, producción `NO_GO`.

## Ejecución futura con autorización y cuenta temporal
Debe existir una **identidad temporal real de aplicación** en `Authentication → Users` del proyecto exacto, no solo la cuenta del Dashboard de Supabase. El alta de esa identidad y su posterior limpieza necesitan consentimiento específico. **No creamos una identidad inventando correo personal, ni usamos cuentas de producción.**

Una vez que el propietario la cree conscientemente en el panel y conserve en su equipo sus datos:
- Revisar `Settings → API Keys`, copiar solo la clave **publishable** (nunca secret/service_role) de **AUTH QA**.
- Usar Node.js 22 en terminal interactiva local y `qa/g08-qa-totp-local-trial.cjs` desde **esta rama G09 corregida**, NO la versión G08 antigua.
- Establecer localmente `MG_QA_PUBLISHABLE_KEY` con `Read-Host`, ejecutar `node .\apps\mg-web-studio-cloud\qa\g08-qa-totp-local-trial.cjs --live --enroll` **únicamente** cuando autorice explícitamente el enrolamiento; la clave TOTP se muestra una vez en la consola local y nunca debe grabarse ni subirse al chat.
- Sin autorización de inscripción, solo `--live` para pruebas de una cuenta con factor TOTP ya inscrito. La CLI no manda correos, invitaciones ni SMS.
- Borrar la variable `Remove-Item Env:\MG_QA_PUBLISHABLE_KEY -ErrorAction SilentlyContinue`, revisar cierre de sesión y **limpiar manualmente** la cuenta QA de ensayo de forma acordada.
- Comparar contadores de solo lectura y recoger exclusivamente códigos de resultado no sensibles.

## Referencias oficiales
- SDK MFA List Factors: https://supabase.com/docs/reference/javascript/auth-mfa-listfactors
- Implementación SDK `_list_factors()` (Auth Python): https://github.com/supabase/auth-py/blob/main/supabase_auth/_async/gotrue_client.py
- API REST de Auth: https://github.com/supabase/auth/blob/master/openapi.yaml
- TOTP: https://supabase.com/docs/guides/auth/auth-mfa/totp
- Cierre local: https://supabase.com/docs/reference/javascript/auth-signout

## Controles de seguridad retenidos
Sin nuevas funciones de Supabase, cambios SQL, usuarios, contraseñas, cambios de MFA reales, despliegues, correo, WhatsApp/Meta, Resend, Lovable, DNS, `main`, PR #7 ni producción. **NO_GO** hasta V67/OBS-04 resueltos e integración autorizada.
