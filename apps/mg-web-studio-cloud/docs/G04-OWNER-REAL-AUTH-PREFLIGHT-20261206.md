# G04 — Preflight del acceso real del propietario (MG Digital Solutions)
**Fecha:** 2026-12-06 · **Base:** G03 `9781394c236c4e8c08f52cc070238eaed4ff82a6` · **Alcance:** auditoría estática, sin tráfico ni credenciales.

## Qué se hace ahora
- Mantener intacto G03 (18/18 HTTP + PostgreSQL 17.11 desechable, MFA simulado) y verificar de forma independiente sus 13 condiciones estáticas de aislamiento y seguridad mínima.
- Ejecutar una suite `node:test` que lee archivos G03, sin conectarse a PostgreSQL, Supabase, internet, WhatsApp, Resend, Meta o Lovable.
- Cerrar únicamente la **preparación técnica de G04**, jamás la autorización de operación real: los tests estáticos no sustituyen pruebas con una cuenta real, prueba de navegador, evaluación de diseño o revisión humana.

## Puertas pendientes ANTES de conectar la identidad real de QA
| Puerta | Evidencia exigida | Estado |
|---|---|---|
| Q1 QA correcto | Identificador y proyecto exacto de Supabase QA autorizados, separados de producción | PENDING |
| Q2 API de sesión | Servidor consulta `getUser(jwt)` y valida sesión activa del propietario; no confía en claims del cliente | PENDING |
| Q3 MFA real | MFA TOTP AAL2 verificado contra fuente autorizada y con frescura comprobada | PENDING |
| Q4 Revocación | Cierre de sesión / invalidación ensayados en QA; dictamen explícito sobre carrera antes de COMMIT | PENDING |
| Q5 Organizaciones | Identidad del propietario y permisos por organización aplicados en servidor y base de datos | PENDING |
| Q6 SQL/TLS | Roles de mínimo privilegio, RLS y CA/hostname TLS verificados, sin credenciales en UI o GitHub | PENDING |
| Q7 Sesión web | Sustituir totalmente bootstrap sintético y cookie fake por sesión real; CSRF, Origin, cookies seguras | PENDING |
| Q8 Auditoría | Persistencia, integridad y retención auditables; no confundir incidentes QA con envíos auténticos | PENDING |
| Q9 Browser E2E | Flujos en navegador con clics, lectura, errores, concurrencia, reautenticación y caducidad | PENDING |
| Q10 Revisión | Revisor independiente asignado; clasificación formal contra V67 y acta de autorización separada | PENDING |

## Prohibiciones
- **No** reutilizar `/qa/demo-bootstrap`, cookies `g03_qa_session` ni callbacks MFA simulados fuera del laboratorio de G03.
- **No** conectar Supabase, Lovable, Meta, WhatsApp, Resend, DNS, correo, datos reales ni producción con este paso.
- **No** fusionar a `main`, editar PR #7, crear entregas, activar automatizaciones de alertas ni enviar avisos.
- **No** asumir que el resultado PASS de la suite estática acredita identidad real, MFA real, revocación atómica o revisión independiente.

## Comprobación reproducible
Desde la raíz del repositorio, con Node 22:
```bash
node --check apps/mg-web-studio-cloud/tests/g04-owner-qa-static-safety.test.cjs
node --test apps/mg-web-studio-cloud/tests/g04-owner-qa-static-safety.test.cjs
```
La suite solo lee archivos del repositorio. Se ejecutará también en GitHub Actions exclusivamente sobre `qa/mg-g04-owner-auth-preflight-20261206`, sin secretos, sin despliegue ni conexiones a servicios.

## Estado canónico conservado
G03: **18/18 PASS** de la suite anterior, sobre PostgreSQL desechable y MFA simulado. OBS-04: **PENDING**. V67: **0/32 PASS formal, 32 PENDING**. PR #7: **DRAFT / NO MERGE**. Producción: **NO_GO**. Solo propietario, sin suplente; canales WhatsApp/correo desactivados (sin envío).

**Siguiente decisión autorizable por separado:** ensayo de Supabase Auth y MFA genuinos en QA con cuenta temporal del propietario, alcance y reversión escritos; primero revisar y aprobar Q1–Q10.
