# G07 — Ensayo aislado del contrato `getUser(jwt)` + MFA AAL2 en QA

**Fecha:** 2026-12-06 · **Base:** G06 `089fbf4f0e7cec8ab757c925d66cbb59cf1493d7`
**Proyecto objetivo:** MG WEB STUDIO AUTH QA / `tbfhiqkivsoeuudlpkgi` / `sa-east-1`  
**Estado:** **CONTRATO OFFLINE SIN CUENTAS NI LOGIN REAL. PRODUCCIÓN NO_GO.**

## Qué se preparó
El módulo `server/g07-supabase-auth-aal-qa-probe.cjs` sirve exclusivamente para ensayar en Node, con un objeto cliente **inyectado y simulado**, cómo llamar de forma explícita a dos métodos oficiales del SDK:

1. `supabase.auth.getUser(jwt)`: comprobación de identidad del token específico contra Auth, comparando `data.user.id` con el propietario esperado.
2. `supabase.auth.mfa.getAuthenticatorAssuranceLevel(jwt)`: consulta de nivel MFA para **ese** token con `jwt` como argumento; exige `currentLevel === 'aal2'`.
3. Falla cerrado ante proyecto distinto, usuario distinto, error, respuesta ausente, `aal1` o solicitud abortada. Nunca usa `getSession()`, `user_metadata` para roles, JWT decodificado sin validar, claves de servicio ni cookies de demostración.

La referencia exacta `tbfhiqkivsoeuudlpkgi` y la URL `https://tbfhiqkivsoeuudlpkgi.supabase.co` se verifican contra la configuración expuesta por el objeto cliente. **Eso no certifica la URL real de transporte ni crea una conexión**: un objeto mock puede declarar esa URL. Solo la prueba de red posterior con cliente de servidor correctamente configurado puede verificarla de verdad.

### Límite de seguridad fundamental
Aunque ambas observaciones sean afirmativas, el resultado del módulo dice **`authorized:false`**. Esta consulta **NO** demuestra:
- revocación inmediata del JWT después de `signOut`; los access tokens siguen siendo utilizables hasta su caducidad según el comportamiento documentado,
- lectura primaria autoritativa de sesión y revocación ligada a `session_id` según V98,
- fecha exacta de challenge/verificación de factor TOTP ligada a la misma sesión con antigüedad máxima de 300 segundos,
- pertenencia a una organización y rol de propietario en una fuente privada,
- garantías atómicas entre revalidación y `COMMIT`,
- cookies seguras, CSRF/origin del servidor, navegador E2E ni cierre de V67.

El módulo no exporta `readTrustedAssurance` y **no puede** sustituir el adaptador V98/G05 que autoriza operaciones sensibles. `aal2` es solo una observación, nunca evidencia suficiente de un evento MFA reciente.

## Evidencia reproducible
Desde la raíz del repositorio con Node 22:

```bash
node --check apps/mg-web-studio-cloud/server/g07-supabase-auth-aal-qa-probe.cjs
node --check apps/mg-web-studio-cloud/tests/g07-supabase-auth-aal-qa-probe.test.cjs
node --test apps/mg-web-studio-cloud/tests/g07-supabase-auth-aal-qa-probe.test.cjs
```

`tests/g07-supabase-auth-aal-qa-probe.test.cjs` cubre 19 pruebas offline: identidad correcta/falsa, `aal1`/`aal2`, faltantes, errores de Auth, `user_metadata` manipulable, token incorrecto, cancelación y prueba expresa de **no autorizar** operaciones reales. Workflow limitado a rama QA, permisos de GitHub de solo lectura, sin secretos, sin servicios ni despliegue.

## Última evidencia real conservada
G06 consultó Supabase Auth QA real: `ACTIVE_HEALTHY`, PostgreSQL 17.11, `0` usuarios actuales, `0` sesiones, `0` factores MFA y `0` desafíos actuales; los registros privados QA históricos permanecen intactos. Nada de eso equivale a prueba real de TOTP. PR #7 se conserva `DRAFT` y sin fusionar.

## Plan condicionado para ensayo real G07
**Requiere autorización específica y controles previos; no se ejecuta en este cambio:**
1. Definir una identidad temporal nueva para **QA solamente** y consentimiento para su ciclo de alta, TOTP y destrucción; evitar correos o números personales y mantener secretos fuera del repositorio/chat.
2. Confirmar el método de autenticación habilitado en el proyecto y los costes reales aplicables; nunca activar un proveedor externo ni un servicio de correo/sms por defecto.
3. Desde un cliente de servidor, comprobar TLS y URL de QA, ejecutar `getUser(jwt)` y `mfa.getAuthenticatorAssuranceLevel(jwt)` con token de prueba protegido. Negar `aal1` y, después de una verificación TOTP interactiva, observar `aal2`.
4. Diseñar un origen realmente autoritativo del evento reciente de MFA y consulta de sesión/revocación. Los callbacks anteriores no bastan para V98. No otorgar permisos a `auth.sessions`, no desplegar `SECURITY DEFINER` como atajo.
5. Probar cierre de sesión/caducidad, RBAC privado, RLS, navegador, respuestas HTTP, auditoría, limpieza verificable y revisión independiente. Documentar expresamente las carreras imposibles de resolver sin un mecanismo consistente antes de COMMIT.
6. Cualquier activación de funciones de correo, WhatsApp/Meta, Resend, publicación y acceso a producción queda **prohibida**.

## Referencias oficiales, consultadas 2026-12-06
- Supabase JS `getUser(jwt)`: https://supabase.com/docs/reference/javascript/auth-getuser
- Supabase JS `mfa.getAuthenticatorAssuranceLevel(jwt)`: https://supabase.com/docs/reference/javascript/auth-mfa-getauthenticatorassurancelevel
- `challengeAndVerify` (código introducido por el usuario, no el chatbot): https://supabase.com/docs/reference/javascript/auth-mfa-challengeandverify
- Sesiones, expiración, controles avanzados condicionados al plan: https://supabase.com/docs/guides/auth/sessions
- `signOut` y caducidad de JWT: https://supabase.com/docs/reference/javascript/auth-signout
- Changelog y compatibilidad de SDK: https://supabase.com/changelog.md

## Barreras de entrega
- **G07:** solo preparación y tests simulados; no Auth real conectado ni usuarios creados.
- **V67 formal:** 0/32. **OBS-04:** PENDING. **PR #7:** DRAFT, NO MERGE. **Producción:** NO_GO.
- No modificar `main`, PR #7, proyectos Supabase (ni esquema ni datos), BAZAR-ONLINE, FINZY, Lovable, DNS, servicios externos o credenciales.
