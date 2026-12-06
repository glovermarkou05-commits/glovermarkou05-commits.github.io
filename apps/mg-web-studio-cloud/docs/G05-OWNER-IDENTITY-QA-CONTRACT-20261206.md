# G05 — Contrato QA aislado para identidad real, rol OWNER y MFA
**Fecha:** 2026-12-06 · **Proyecto:** MG Digital Solutions / MG WEB STUDIO CLOUD · **Estado:** CONTRATO SIMULADO, sin conexión real.

## Inventario confirmado (solo metadatos; no se reactivó)
- Proyecto que corresponde a la autenticación privada QA: `MG WEB STUDIO AUTH QA` / ref `tbfhiqkivsoeuudlpkgi`.
- Al consultar el inventario de proyectos Supabase el **6 de diciembre de 2026**, la API devolvió `INACTIVE` para este proyecto. **No se autorizó ni realizó la reactivación** y no se ejecutó SQL, edición de cuentas o lectura de sesiones.
- Otros proyectos, incluido BAZAR-ONLINE, tienen referencias diferentes. El gate de G05 rechaza conexiones cruzadas por `projectRef` y organización.

## Contrato de seguridad implementado
Se creó `server/g05-owner-identity-qa-contract.cjs`. Es un **módulo de política sin E/S** con tres callbacks sintéticos obligatorios (inyectados solo en tests). Exige:
1. Identificador exacto del proyecto de Auth QA (no Bazar, no producción).
2. `getUserWithJwt(jwt)`: contrato de respuesta del SDK `supabase.auth.getUser(jwt)` para verificar la identidad del usuario en el servidor; nunca un `getSession()` de almacenamiento local.
3. `readOwnerBinding()`: pertenencia a la organización, rol `OWNER`, propietario esperado y lectura reciente de una fuente de roles privada, independientes de `user_metadata`.
4. `assurance.readTrustedAssurance()`: contrato de V98 sobre firma/audiencia/issuer/sesión activa/comprobación de revocación/MFA AAL2 reciente. Rechaza MFA enrolado solamente, JWT AAL2 aislado, respuestas caducadas y propiedades adicionales.
5. Las 3 condiciones deben cumplirse sin errores ni abortos. La salida, si pasa, es **un objeto de atestación contractual solamente**; no concede autorización real ni despliega servicio.

## Evidencia reproducible
```bash
node --check apps/mg-web-studio-cloud/server/g05-owner-identity-qa-contract.cjs
node --check apps/mg-web-studio-cloud/tests/g05-owner-identity-qa-contract.test.cjs
node --test apps/mg-web-studio-cloud/tests/g05-owner-identity-qa-contract.test.cjs
```
`tests/g05-owner-identity-qa-contract.test.cjs` prueba **18 escenarios simulados**: camino positivo artificial, proyectos incorrectos, identidades cambiadas, payloads manipulados, privilegios de cliente falsos, membresía inválida o caducada, MFA AAL1, sesión revocada simulada, error de proveedor y abortos.

El workflow `.github/workflows/mg-g05-owner-identity-contract-qa.yml` solamente se ejecuta en esta rama QA, sin servicios, credenciales ni despliegue.

## Referencias de diseño (consultadas 2026-12-06)
- Supabase `getUser(jwt)` realiza consulta de red al servicio Auth, pero no sustituye control transaccional de revocación:
  https://supabase.com/docs/reference/javascript/auth-getuser
- Advertencia oficial sobre `getSession()` local vs `getUser()`, verificación de claims, caducidad y revocación:
  https://supabase.com/docs/guides/auth/server-side/advanced-guide
- MFA debe exigirse en backend/DB, no solo con vista de UI:
  https://supabase.com/docs/guides/auth/auth-mfa
- Supabase changelog: verificar compatibilidad antes de instalar SDK:
  https://supabase.com/changelog.md

## Lo que G05 NO demuestra
- No hay sesión ni usuario real, no se llamó al API de Auth, no hubo conexión al proyecto Supabase (inactivo).
- `getUserWithJwt`, `readOwnerBinding` y `assurance` son solo **funciones inyectadas para ensayos**. Las pruebas no validan que los futuros adaptadores de red o SQL sean seguros.
- No existe prueba end-to-end real en navegador, evidencia de revocación atómica antes de COMMIT, auditoría inmutable, ni certificado independiente V67.
- G03 mantiene su bootstrap y cookie sintéticos **solo** para su propio laboratorio; G05 no los conecta ni los habilita.
- Estado formal inalterado: **OBS-04 PENDING, V67 0/32, PR #7 DRAFT / NO MERGE, producción NO_GO**.

## Próxima puerta (autorización por separado)
1. Comprobar disponibilidad y condiciones de reactivación del Supabase QA exacto, sin asumir gratuidad.
2. Aprobar alcance, datos sintéticos/usuario temporal, caducidad, cierre de sesión, retención y cleanup.
3. Implementar **adaptadores reales** de `getUser(jwt)`, lectura confiable de sesión y factor y control privado por organización, sin exponer secretos ni usar rutas fake.
4. Validar MFA AAL2/TOTP real, revocación, roles SQL/RLS, TLS/CA y navegador; revisión independiente antes de cualquier evaluación de producción.

**No modificar** main, PR #7, Supabase real, datos privados, Lovable, Resend, Meta, DNS, despliegues, publicaciones ni canales de envío en G05.
