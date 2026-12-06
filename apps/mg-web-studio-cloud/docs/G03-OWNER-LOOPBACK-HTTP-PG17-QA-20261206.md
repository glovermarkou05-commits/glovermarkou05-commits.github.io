# G03 / OBS-04 — Integración HTTP privada del panel del propietario en QA
**Fecha:** 2026-12-06 · **Proyecto:** MG Web Studio Cloud · **Estado:** `LOOPBACK_HTTP_PG17_MOCK_MFA_QA_PASS`.
**Evidencia:** [GitHub Actions #47702500083](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47702500083) — `completed/success`, **18/18 PASS, 0 FAIL**.

## Avance real
Se añadió, en una **rama QA separada**, una interfaz web estática de MG Digital Solutions conectada a un servidor HTTP que escucha **exclusivamente en `127.0.0.1`** y utiliza el adaptador privado QA del propietario y PostgreSQL **17.11 desechable**.

Recursos:
- `qa/g03-connected-owner-panel/index.html` — interfaz estática (aviso permanente `DEMO QA`).
- `qa/g03-connected-owner-panel/panel.js` y `panel.css` — UI para lectura filtrada, revisar, resolver, reabrir y exportar JSON **sintético**.
- `qa/g03-owner-loopback-handler.cjs` — handler sin listener propio; solo se une al listener loopback de prueba; expone `GET /`, CSS/JS, `GET /qa/csrf`, `GET /qa/incidents`, `POST /qa/actions` y bootstrap **exclusivamente sintético** `POST /qa/demo-bootstrap` protegido por secreto de test fuera de banda.
- `tests/g03-owner-loopback-http-pg17-qa.test.cjs` — prueba por HTTP real a loopback con rol SQL mínimo, 4 incidentes ficticios, cookie de sesión fake, MFA V98 simulada e incidencias auditadas.
- `.github/workflows/mg-g03-owner-loopback-http-qa.yml` — CI en branch QA con Node 22 y PostgreSQL 17.11 temporal.

El handler **no recibe credenciales de Supabase ni contiene un flujo de login real**, no ofrece CORS, verifica host local/origen, limita payload JSON, bloquea cabeceras externas, exige cookie sintética `HttpOnly; SameSite=Strict; Path=/qa` y token CSRF para escritura, establece cabeceras de no caché, CSP sin recursos externos, protección de embedding, y delega la autorización por sesión/MFA reciente al adaptador V98 (proveedor **mock**). Los secretos son aleatorios del ensayo y no se incluyen en HTML/JS ni se escriben en GitHub.

## Verificación (18 pruebas PASS)
1. HTML servido con avisos de QA y cabeceras de seguridad.
2. Recursos JS/CSS sin secretos y sin recuperación del modelo viejo.
3. Denegación sin sesión para leer/actuar.
4. Bootstrap ficticio con secreto de test; cookie marcada HttpOnly/Strict.
5. Token CSRF accesible solo con sesión QA.
6. Lectura de 4 incidentes desde PostgreSQL de prueba.
7. Filtros de señal/estado con validación backend.
8. Rechazo de Host falsificado por cliente HTTP crudo, origen o sitio externo.
9. Rechazo sin CSRF o Content-Type válido.
10. Revisar/resolver/reabrir con transacciones y auditoría SQL.
11. Conflicto HTTP 409 por versión obsoleta.
12. Seis POST concurrentes: una mutación y cinco conflictos.
13. Rechazo por sesión de autenticación simulada revocada, sin escribir.
14. Rechazo por AAL1, factor faltante o afirmación inválida.
15. Rechazo de JSON inválido y rol/propietario pasado por cliente.
16. Límite de cuerpo y no reflejo de payload potencialmente sensible.
17. Ausencia de rutas públicas no previstas o secretos filtrados.
18. Estado de QA/no producción sin envío real, con servidor solo loopback.

## Limitaciones que NO deben omitirse
- **No se usó Supabase real**. Los callbacks V98 para JWT, sesión y factor son dobles de prueba. No se acreditó la identidad del propietario, MFA TOTP real, autorización multiempresa ni revocación atómica frente a COMMIT.
- El bootstrap sintético y la sesión fake **nunca deben desplegarse**. Sirven exclusivamente para ensayos aislados con datos ficticios y no son una solución de login.
- El panel integrado depende de este backend QA y **no funciona abriendo `index.html` desde disco**. El ZIP offline anterior continúa siendo una demostración separada.
- Se probaron peticiones HTTP y contenidos servidos, **no** una ejecución de la interfaz en un navegador con clics automatizados en esta suite.
- PostgreSQL 17 se inicializó en un contenedor de GitHub Actions y desaparece al finalizar. Sus datos no son reales.
- Un cambio `RESUELTO_QA` no es un acuse auténtico ni evidencia de reparación productiva.
- No se habilitaron Meta WhatsApp, Resend, correo, DNS, Supabase, Lovable ni otro servicio externo.
- El registro de auditoría no es un journal inmutable e independientemente verificado.

## Siguiente puerta necesaria
Preparar autorización específica para conectar un proyecto **Supabase QA real**, sin credenciales en frontend, con autenticación Supabase Auth, MFA real de propietario y roles SQL de mínimo privilegio. Antes de conectar servicios, validar control de acceso por propietario/organización, rotación/revocación, CSRF/sesiones seguras y privacidad. Los controles V67 requieren revisión independiente.

**Estado canónico inalterado:** OBS-04 PENDING; V67 formal **0/32**; PR #7 `DRAFT`; producción `NO_GO`; propietario único sin suplente; canales de notificación sin envíos.
