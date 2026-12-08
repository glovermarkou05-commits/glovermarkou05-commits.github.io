# G25 — Custodia separada de evidencia OWNER: contrato y laboratorio de entrega

**Fecha de preparación:** 2026-12-07, America/Guayaquil (GitHub Actions puede registrar 2026-12-08 UTC).
**Proyecto:** `MG WEB STUDIO AUTH QA` (`tbfhiqkivsoeuudlpkgi`).
**Rama aislada:** `qa/mg-g25-custody-ledger-synthetic-20261207`.
**Clasificación:** `REVIEW_ONLY / OFFLINE_SYNTHETIC / NO_GO`. No es un despliegue.

## Evidencia G25 — ejecución final revisada

**GitHub Actions:** [G25 #47984974740](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47984974740), `completed/success`. **292/292 tests PASS, 0 FAIL**, comprobados en los logs: 190 regresiones G20 y anteriores, 12 G21, 16 G22, 16 G23, 24 G24 v2, 5 G24/PG17, **24 G25 de contrato de custodia simulado y 5 G25/PG17**. Las dos últimas suites G25 finalizaron con 24/24 y 5/5 respectivamente.

La primera corrida de esta rama obtuvo 287 PASS / 1 FAIL debido a un error en el **test adversarial** que pretendía modificar un objeto congelado por el mapper. Se corrigió el test para usar una copia del evento y la siguiente ejecución completa quedó verde. No se debilitó la inmutabilidad de G24 ni se alteró la lógica de verificación.

**Verificación posterior de Supabase Auth QA solamente con lectura:** proyecto `ACTIVE_HEALTHY`; 1 usuario QA, 1 TOTP verificado y 0 sesiones, sin esquema/roles OWNER. PR #7 conserva estado `DRAFT` y no está fusionada.

**G25 se aprueba exclusivamente como simulación de protocolo y pruebas contra registros PostgreSQL ficticios**, no como custodia externa implementada, garantía de completitud de origen, almacenamiento WORM ni autorización comercial. El `NO_GO` de V98/V67/OBS-04 y producción no se modifica.

## 1. Qué ha sido verificado hasta G24

- G14/G16/G17: Auth QA real con TOTP, JWT AAL2 firmado y rechazo de `GET /user` después del logout; **no acredita revocación atómica de operaciones de negocio**.
- G18/G19: contratos sintéticos de JWT, sesión, MFA y permisos OWNER con controles fail-closed. No hay backend OWNER real.
- G20–G23: migraciones y registros ficticios de PostgreSQL 17 **solo en CI desechable**, no aplicados a Supabase real; G23 cubre acciones/fechas y bloquea identidad mutable. El mantenedor sigue pudiendo fabricar asientos de auditoría si se compromete.
- G24: [GitHub Actions #47983505290](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47983505290) obtuvo **263/263 PASS**. El comprobante Ed25519 v2 cubre 21 campos de identidad, acciones, vigencia y revocación, y permite encadenar lotes por huella. **Un lote válido puede seguir omitiendo eventos originales**.

## 2. Entregables G25

Se añadió `server/g25-synthetic-external-custody.cjs`, contrato JavaScript de **simulación de custodia fuera de la aplicación**. El código no contiene red, conexiones a Supabase, almacenamiento físico, firmador, claves privadas, acceso a GitHub ni modificación de Auth. Se inyecta un almacenamiento ficticio con dos métodos: `load()` y `compareAndSwap(expectedRevision,newState)`.

Cada mensaje de laboratorio tiene:
- `deliverySeq`: índice entero consecutivo de la **fuente de entregas simulada**, no es `auth.sessions` ni el `change_id` PostgreSQL. Este número no demuestra por sí solo que el origen reportó todos los cambios.
- `sourceCommitRef`, `sourceCommitAsserted`: referencia y afirmación de COMMIT **aportadas por el emisor simulado**, sin cadena de confianza real. No se interpretan como evidencia de transacción confirmada.
- `batchId` y `receipt`: comprobante G24 v2 firmado, con eventos y checkpoint. Se verifican contra un testigo y clave pública cuya huella se fija en la configuración inyectada, no en el mensaje.

Antes de avanzar se exige coincidencia de `batchId`, firma válida v2, mismo `streamId`, huella de clave, `witnessId`, ancla del checkpoint anterior, y `lastChangeId` progresivo. Después se usa una comparación y escritura simulada `CAS`: solo el registro que conserve la versión esperada puede avanzar.

**Estados probados:** aceptación inicial, duplicado idéntico sin segunda escritura, repetición con cambios rechazada, salto de `deliverySeq` rechazado, checkpoint anterior erróneo, firma alterada, pérdida de ACK después de guardar, caída previa a guardar, reanudación simulada con el mismo almacén inyectado, conflicto de CAS, estado de almacén corrupto, comparación con marca de agua sintética y capacidad agotada sin borrado automático.

**Advertencia sobre almacén:** el fixture de tests usa un objeto JavaScript en memoria. Conserva estado entre instancias durante un proceso **solo para probar la API**. **NO es almacenamiento duradero, externo, WORM, replicado ni resistente a rollback o pérdida del equipo.** El `readiness` de G25 marca explícitamente como falsos la fuente CDC real, testigo real, custodia duradera, integridad WORM, antirrollback externo, completitud y producción.

`tests/g25-synthetic-external-custody.test.cjs` implementa 24 pruebas del protocolo y fallos simulados. `tests/g25-pg17-disposable-custody.test.cjs` añade 5 pruebas contra los registros ficticios creados de verdad por PostgreSQL 17 en CI, usando el exportador de solo lectura de G24. Valida integridad del comprobante v2, duplicados, modificaciones, historial G21 incompleto y detección de una fuente ficticia más adelantada. Aunque el origen de los registros sea SQL real, sus personas y permisos son completamente inventados y **su transporte es un mock**.

La salida positiva nunca representa autorización comercial. Se llama `G25_SYNTHETIC_CUSTODY_ADVANCED_NO_GO` y conserva `productionAuthorized=false`, `sourceCompletenessVerified=false`, `realCDCConnected=false`, `durableExternalStorageVerified=false`, `immutableWORMVerified=false`, `realV98Pass=false` y `formalV67Pass=0`.

## 3. Evaluación de arquitectura externa, sin instalar nada

| Arquitectura considerada | Ventaja conceptual | Restricciones y dependencia |
| --- | --- | --- |
| **Transactional outbox / cola durable (p. ej., Supabase Queues / pgmq)** | Un mensaje insertado dentro de la misma transacción que el cambio empresarial no queda confirmado si la transacción revierte | Requiere diseño y revisión DBA/RLS/ACL, worker con ACK/reintentos, administración de claves y autenticidad del escritor; no convierte por sí solo una auditoría fabricable en fuente independiente |
| **CDC de cambios confirmados (replicación lógica / Supabase Pipelines)** | Permite transportar cambios después del COMMIT y mantener una posición de lectura | Pipelines figura como alpha en documentación; su disponibilidad, precio, destinos, retención de WAL, continuidad, replay, fallos y orden se deben comprobar antes de adoptarlo |
| **Realtime Postgres Changes** | Útil para UI y notificaciones inmediatas | No garantiza entrega completa; **no utilizarlo como único canal de auditoría forense** |
| **Servicio testigo externo + almacén con retención inmutable/WORM** | Separa firmador, custodia y administrador del origen | Sin proveedor escogido, sin coste aprobado, sin clave externa, sin demostración de no alteración, sin reconciliación con eventos confirmados |

No se ha instalado Supabase Queues, Pipelines, replicación lógica, webhook, cola, almacenamiento WORM ni un firmador externo real. El proyecto no debe asumir que alguna opción está habilitada o es gratuita.

## 4. Riesgos y bloqueos explícitos

1. **Proveniencia:** el rol mantenedor G21 puede crear eventos internos que parezcan legítimos. G25 **no prueba** que un evento provenga de una operación comercial autorizada. Sigue abierto `OBS-G22-02`.
2. **Completitud:** un emisor puede omitir un evento y numerar coherentemente los siguientes. Comparar índices o verificar la firma no detecta un evento que no llegó a la fuente; requiere una segunda fuente autoritativa de transacciones y reconciliación independiente.
3. **Persistencia:** `CAS` se ensaya con un stub. Para custodia real habría que probar atomicidad de actualización, durabilidad, WORM, failover, retención, integridad de claves y rollback en un proveedor fuera del entorno del mantenedor.
4. **Ancla:** `previousCheckpointDigest` requiere continuidad en un almacén de Seguridad con control de versiones; si el mismo atacante puede rebobinar almacén y ancla no hay garantía de anti-rollback.
5. **Privacidad y costos:** los eventos pueden contener identificadores de cuentas y permisos. Definir minimización, retención y borrado conforme a política y ley aplicable; no transmitir secretos TOTP, JWT, contraseñas ni correos sin motivo y autorización.
6. **V98 y revocación atómica:** la firma externa del audit no sustituye la validación primaria de sesión, el evento MFA reciente ligado a sesión, permisos OWNER actuales, ni un bloqueo antes de COMMIT de una operación comercial.
7. **QA real:** requiere aprobación específica de escritura, revisión independiente DBA/Seguridad y migración legítima; ningún script actual de G20–G25 está listo para aplicar a Supabase real.

## 5. Pruebas en GitHub y criterios de finalización

El workflow `.github/workflows/mg-g25-custody-ledger-disposable.yml` está limitado a esta rama QA: reutiliza **263** controles aprobados hasta G24 y añade **29** casos G25 (24 de simulación y 5 de integración con datos PostgreSQL ficticios). **Objetivo: 292/292 PASS**; verificar resultados reales en GitHub antes de afirmar el total. No usa credenciales Supabase de producción ni llama a un destino externo.

Para avanzar a G26 se recomienda diseñar primero un mecanismo externo de anclaje y recibos durables **sin conexión al entorno real**, ensayar pérdida/corrupción/recuperación y elaborar una decisión técnica de CDC o outbox con evidencias de costo/viabilidad y límites. Solo tras la aprobación DBA/Seguridad podrá plantearse un cambio real de QA.

**Estado de liberación:** PR #7 DRAFT sin fusionar, V98 real PENDING, V67 formal 0/32, OBS-04 PENDING, producción NO_GO.

## Documentación oficial revisada
- https://supabase.com/changelog.md
- https://supabase.com/docs/guides/database/replication/pipelines
- https://supabase.com/docs/guides/queues
- https://supabase.com/docs/guides/database/webhooks
- https://supabase.com/blog/realtime-or-pipelines-how-to-choose-the-right-tool
