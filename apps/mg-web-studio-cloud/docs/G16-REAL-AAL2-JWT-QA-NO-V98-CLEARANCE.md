# G16 — Observación de identidad Auth, JWT AAL2 y cierre de sesión en QA, sin autorización V98

**Fecha:** 7 de diciembre de 2026 (Ecuador). **Proyecto único:** `MG WEB STUDIO AUTH QA`, ref `tbfhiqkivsoeuudlpkgi`. **Rama aislada:** `qa/mg-g16-real-jwt-aal2-observation-20261207`. **Estado producción:** `NO_GO`.

## Evidencia heredada y límites
- G14: inscripción TOTP y challenge/verify **reales** ejecutados por el propietario; secreto presentado en ventana privada, no en la transcripción de PowerShell; sign-out aceptado. SQL de solo lectura posterior: 1 factor `totp/verified`, 1 desafío verificado, 0 sesiones y 0 filas AMR activas.
- G15: 130/130 pruebas offline aprobadas, incluido V98; la fuente actual solo documenta **evidencia histórica** de TOTP. Sesión activa, comprobación de revocación atómica, rol OWNER y evento MFA reciente asociado a la sesión de una futura operación permanecen sin acreditar.
- V98 existente exige `verifyBoundJwt`, `readPrimarySession`, `readAuthoritativeFactor` de fuentes autoritativas. G16 NO conecta dichos proveedores ni modifica sus contratos.

## Implementación G16 en rama QA
1. `server/g16-qa-aal2-jwt-observation.cjs` implementa inspección LOCAL sin secretos y verificación criptográfica del JWT obtenido después de Auth challenge/verify, **si** el proveedor usa una clave pública ES256 o RS256 publicada en JWKS. Valida `iss` exacto, `aud=authenticated`, `sub`, `role=authenticated`, `aal=aal2`, `session_id` UUID, `iat` y `exp`. Verifica firma con `node:crypto` y una sola JWK `kid/alg` compatible. Si el proyecto usa HS256 legacy o no hay JWK pública compatible, informa `JWT_PUBLIC_SIGNATURE_UNAVAILABLE_QA_ONLY` y **no** considera verificada la firma. Si hay firma incompatible, informa `JWT_PUBLIC_SIGNATURE_REJECTED_QA_ONLY`.
2. `qa/g16-qa-aal2-existing-factor-live.cjs` es un CLI **opt-in** `--live --observe`. Importa solo el transporte fijo, autenticado y allowlisted de G14. Solicita correo, contraseña y **un** código TOTP en consola con eco oculto; exige exactamente un factor `totp/verified` ya existente. **Nunca inscribe ni elimina factores**, no requiere nuevos usuarios, ni imprime semilla, JWT, `session_id`, correo, contraseña, TOTP o respuestas brutas.
3. El CLI utiliza `POST /token?grant_type=password`, `GET /user`, `POST /factors/<id>/challenge`, `POST /factors/<id>/verify`, `GET /user` con el token MFA nuevo, `GET /auth/v1/.well-known/jwks.json` con origen fijo (solo lectura y sin credenciales) si JWT es ES256/RS256, y finalmente `POST /logout?scope=local`. No se consulta `auth.sessions` desde el cliente, no se expone `service_role` ni contraseñas privadas.
4. Etiquetas posibles: `USER_OBSERVED_QA_ONLY`, `VERIFIED_TOTP_FACTOR_FOUND_QA_ONLY`, `AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY`, `JWT_AAL2_PUBLIC_SIGNATURE_VERIFIED_QA_ONLY` (solo si verificó firma de forma independiente), o `JWT_PUBLIC_SIGNATURE_UNAVAILABLE_QA_ONLY` si falta una fuente pública para verificarla. También puede fallar cerrado con un código específico, sin volcar datos.
5. Se solicita cierre de sesión local al salir. Supabase puede mantener JWT de acceso válido hasta `exp` aunque se revoque refresh token, de modo que `LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY` **NO acredita revocación de JWT ni operación atómica antes del COMMIT**.

## Qué se puede afirmar y qué no
- Una ejecución local exitosa podrá confirmar que un usuario autenticado QA realizó nuevo MFA, y, si hay JWK pública, que el JWT recibido contiene un `aal2` firmado válido. No se declara éxito real G16 hasta que el propietario ejecute y comunique SOLO códigos de estado.
- **NO** acredita que una fila `auth.sessions` esté vigente en ese instante ni que la aplicación vaya a rechazar una operación concurrente tras revocación; tampoco aporta evento MFA autoritativo independiente para V98. El `session_id` del JWT no constituye verificación de su existencia en servidor.
- No acredita propietario `OWNER` en un almacén privado ni permisos actuales por organización. `getUser`, `aal2` y JWT firmado no son decisiones de autorización comercial.
- No se han ejecutado llamadas Auth reales desde GitHub Actions: las pruebas usan pares de claves y respuestas inventadas y no descargan archivos externos.

## Prueba local (solo después de CI PASS)
1. En el equipo Windows del propietario, descargar la ruta completa del archivo de G16 y el verificador de G16, **así como el transporte G14** en la estructura de carpetas esperada. Las descargas deben fijarse a un commit G16 aprobado por GitHub Actions; no descargar desde HEAD móvil ni usar los archivos de otros proyectos.
2. Validar los tres archivos mediante `node --check`.
3. Ingresar la `sb_publishable_` de QA como variable de entorno temporal `MG_QA_PUBLISHABLE_KEY` mediante `Read-Host`.
4. Ejecutar `node qa/g16-qa-aal2-existing-factor-live.cjs --live --observe`. Introducir las credenciales QA y **un solo código actual** de la aplicación autenticadora. No compartir pantalla/capturas, contraseña, claves, JWT ni códigos TOTP.
5. Enviar exclusivamente las etiquetas de resultado. Si no aparece `LOGOUT_ACCEPTED...`, consultar sesiones agregadas en Supabase QA antes de otro intento. **No repetir la ejecución a ciegas**.

## Auditoría de seguridad
- Scope QA fijo en URL HTTPS; el JWKS no se carga desde URLs indicadas por JWT ni de usuario.
- `@supabase/supabase-js` NO se instala, ya que se usan REST Auth v1 fijo y `node:crypto` para prueba observacional; cualquier integración productiva futura deberá usar las APIs y librerías compatibles aprobadas y revisadas.
- No hacer SQL DELETE, no tocar roles, RLS, migraciones, main, PR #7, entornos BAZAR-ONLINE, FINZY ni cuentas reales.
- Sin publicación, sin deploy, sin envíos WhatsApp/Meta/Resend, sin nuevas credenciales persistentes.
- **V98 fuentes de revocación/MFA/OWNER: PENDING; V67 formal 0/32; OBS-04 PENDING; PR #7 DRAFT; producción NO_GO.**

### Fuentes oficiales revisadas
- https://supabase.com/docs/guides/auth/jwts
- https://supabase.com/docs/guides/auth/signing-keys
- https://supabase.com/docs/guides/auth/auth-mfa
- https://supabase.com/docs/reference/javascript/auth-getclaims
- https://supabase.com/docs/reference/javascript/auth-mfa-getauthenticatorassurancelevel
- https://supabase.com/changelog.md
