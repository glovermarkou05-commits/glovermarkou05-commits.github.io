# G24 — Comprobante Ed25519 v2 para cambios completos de OWNER (solo QA/laboratorio)

**Fecha:** 2026-12-07, Ecuador (la ejecución CI en UTC puede registrar 2026-12-08).
**Proyecto asociado:** `MG WEB STUDIO AUTH QA`, `tbfhiqkivsoeuudlpkgi`.
**Rama aislada:** `qa/mg-g24-owner-audit-v2-witness-20261207`.
**Clasificación:** `REVIEW_ONLY / DISPOSABLE_ONLY / NO_GO / NO_DEPLOY`.

## Evidencia de ejecución G24 verificada

**GitHub Actions [#47983343865](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47983343865): completed / success**, con **263/263 tests PASS, 0 FAIL**. Desglose comprobado en logs: 190 regresiones G20 y anteriores, 12 G21, 16 G22, 16 G23, 24 pruebas Ed25519 v2 nuevas y 5 pruebas contra filas G23 sintéticas reales en el PostgreSQL 17 desechable. Todos los pasos de CI finalizaron correctamente. El verificador **no** recibe claves privadas ni conecta con Supabase.

**Verificación independiente del proyecto Supabase AUTH QA mediante conector y SELECT agregados:** estado `ACTIVE_HEALTHY`; 1 usuario QA, 1 factor TOTP verificado, 0 factores pendientes, 0 sesiones, y **ningún** esquema `mg_qa_owner_permissions` o rol `mg_qa_owner_reader` / `mg_qa_owner_maintainer`. La PR #7 continúa abierta como borrador no fusionado.

**Resultado formal G24: PASS de contrato offline y mapping sobre PG17 sintético. NO_GO para OWNER real, auditoría externa, pruebas V98 y producción.** El checkpoint está verificado criptográficamente, pero no existe testigo externo real, ancla almacenada bajo otra autoridad ni evidencia de completitud/entrega de transacciones confirmadas.

## 1. Resultado de fases anteriores que sí consta

- G14/G16/G17: autenticación temporal real con MFA TOTP, JWT AAL2 firmado y rechazo observado de `GET /user` después de logout. No acredita revocación atómica antes de un COMMIT de negocio.
- G18/G19: contratos sintéticos de sesión, MFA y OWNER; el rol y la fuente OWNER no están implementados en Supabase QA.
- G20/G21/G22/G23: última ejecución verificada de G23, [GitHub Actions #47980706729](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47980706729), **234/234 pruebas PASS** en PG17 desechable y controles offline. G23 registra diffs de `allowed_actions`, fechas e identidades de vínculo. La fuente interna de auditoría sigue siendo vulnerable a asientos fabricados por su mantenedor.
- Supabase QA hasta G23: 1 usuario, 1 factor TOTP verificado, 0 sesiones activas; no existe esquema ni lector/mantenedor OWNER real.

## 2. Implementación de G24 — evidencia sintética V2

Se añadió `server/g24-owner-full-delta-witness.cjs` como verificador **exclusivamente offline y puro**, sin conexión, lectura de secretos, JWT, claves privadas o dependencias externas.

**Evento obligatorio de 21 campos**: ordinal y `changeId`, sujeto, organización y sitio actuales y originales, actor/operación, estado activo previo/nuevo, listas de acciones previas/nuevas, fechas `not_before`/`not_after` previas/nuevas, marcas de revocación previas/nuevas, y momento de observación. Usa tiempo Unix en **microsegundos enteros seguros**, en lugar de reducir fechas a segundos; rechaza cambios de formato, campos extra, fechas imposibles, listas no ordenadas, duplicados de acciones, identidad original diferente o actualización de una relación revocada.

**Firma de comprobante**: cadena SHA-256 con dominio `MG-G24-OWNER-EVENT-V2`; checkpoint canónico con esquema/proyecto QA fijo, `streamId`, `batchId`, `witnessId`, referencia al checkpoint anterior, cantidad de eventos, primer/último `changeId`, raíz y tiempo de firma. Verifica una firma **Ed25519** con clave pública y huella SHA-256 pinneada del formato SPKI. La clave privada de las pruebas solo se genera **en memoria del proceso de test**, nunca en el verificador o repositorio.

**Protección anti-sustitución, solo condicional:** solicita valores esperados que **deberán** provenir de un registro externo confiable: `expectedPreviousCheckpointDigest`, `expectedPreviousLastChangeId`, `expectedBatchId`, `expectedStreamId`, identidad y huella de testigo. Sin un almacén real que conserve y actualice dichos valores, no existe protección contra replay. Los saltos de secuencias PostgreSQL pueden deberse a rollback, por lo que exigir `changeId+1` tampoco demostraría completitud.

El resultado positivo únicamente informa `G24_OFFLINE_FULL_DELTA_RECEIPT_VERIFIED_NOT_AUTHORIZED`. **Nunca emite permisos OWNER, autorización V98, aceptación V67, prueba de fuente externa ni autorización de producción**. Propiedades de integridad externa/completitud y revocación atómica permanecen `false` incluso en caso positivo.

## 3. Conexión con G23 real pero únicamente en PG17 desechable

Para evitar probar solo estructuras de datos inventadas se añadió:

- `qa/g24-disposable-audit-export-readonly.sql`: SELECT local de registros OWNER **sintéticos G23** con todas las columnas de auditoría, exportando timestamps como microsegundos de epoch y sin escribir nada.
- `qa/g24-disposable-audit-row-mapper.cjs`: normaliza los 20 campos del SQL y añade `ordinal`. Ordena las listas de acciones para una representación canónica, rechaza tipos inesperados, nulos indebidos y cambios duplicados.
- `tests/g24-pg17-owner-audit-mapping.test.cjs`: 5 pruebas desde PostgreSQL 17 efímero creado por GitHub Actions. Verifica que cinco registros G23 se pueden representar y firmar sintéticamente y que las cuatro entradas **históricas G21**, sin `old/new_allowed_actions`, **no se puedan acreditar** con este comprobante v2.

`tests/g24-owner-full-delta-witness.test.cjs`: 24 casos sintéticos adversariales; altera acciones, fechas, identidad, orden, firma, clave, lote, checkpoint previo y secuencias; muestra un **contraejemplo explícito**: un firmante podría deliberadamente omitir un evento de origen, firmar un lote menor coherente y conseguir una firma correcta. El verificador preserva siempre `sourceEventCompletenessVerified=false`.

Los scripts de G24 no son una migración Supabase, no crean ni cambian schemas, RLS, roles, cuentas o factores. Los scripts G20–G23 se instalan **solo** en contenedor Docker PostgreSQL 17 desechable en GitHub Actions.

## 4. Hallazgos y bloqueos abiertos

| Hallazgo | Estado después de G24 |
| --- | --- |
| OBS-G22-01 · Registro de acciones y fechas incompleto | Corregido **en laboratorio G23**, no instalado en QA real |
| OBS-G22-02 · Mantenedor puede fabricar asientos de auditoría | **ABIERTO**, falta separación de poderes y protección real |
| OBS-G22-03 · Servicio testigo externo, custodia y completitud de eventos confirmados | **ABIERTO**, solo firma sintética offline |
| Contrato de evidencia v2 que cubre acciones y fechas | Preparado offline en G24, falta ingesta/testigo real |
| Control de continuidad entre lotes | Contrato de ancla esperada diseñado, **sin estado externo persistente** |
| Datos históricos G21 sin diffs | NO convertibles en pruebas completas sin datos originalmente capturados |
| OBS-G22-04 / OBS-04 · Revocación antes de COMMIT empresarial | **ABIERTO**, Supabase Auth y BD no están coordinadas |
| V98 real y V67 formal 32/32 | PENDIENTES, producción `NO_GO` |
| Supabase OWNER real, QA roles, TLS y autorizador de cambios | **No instalados** y pendientes de revisión humana |

**Plan para una siguiente fase G25, aún NO ejecutada:** especificar un testigo que reciba únicamente eventos COMMITTED de un canal de solo lectura, escriba en un almacén inmutable/controlado por Seguridad, firme lotes completos v2, conserve anclas independientes y rechace replays. Evaluar con DBA el mecanismo de replicación/WAL/CDC, la viabilidad y costes del almacenamiento, retención/privacidad, recuperación y prueba de pérdida/duplicados. Probar primero simulaciones de colas e interrupciones; jamás instalar permisos reales sin autorización concreta sobre Supabase QA.

## 5. Revisión requerida antes de migración real

1. **Propietario funcional:** aprobar identidad y organización/sitio del OWNER, altas/revocaciones y recuperaciones.
2. **DBA independiente:** revisar G23, ACL/RLS y la correspondencia microsegundos PostgreSQL → comprobante; evaluar rollback y pruebas TLS.
3. **Seguridad independiente:** aprobar testigo externo, firmas/huellas, llaves, rotación, política WORM, custodia y reconciliación de eventos.
4. **Auditoría:** definir completitud respecto a fuente independiente, secuencia durable, retención y acceso mínimo.
5. **QA:** autorización escrita y específica para cualquier DDL/GRANT/ROLE solo en QA real tras los pasos anteriores.
6. **Salida:** pruebas completas V98, 32/32 V67, OBS-04 y revisión de PR #7 antes de merge.

## 6. Entregables

- `server/g24-owner-full-delta-witness.cjs` — verificador Ed25519 v2 sin estado, conexiones o claves privadas.
- `tests/g24-owner-full-delta-witness.test.cjs` — 24 pruebas de seguridad/contraejemplo de completitud.
- `qa/g24-disposable-audit-export-readonly.sql` — SELECT de 5 registros sintéticos G23.
- `qa/g24-disposable-audit-row-mapper.cjs` — transformación estricta.
- `tests/g24-pg17-owner-audit-mapping.test.cjs` — 5 pruebas de SQL PostgreSQL temporal.
- `.github/workflows/mg-g24-full-delta-witness-disposable.yml` — regresión G20–G24.
- Este informe `docs/G24-OWNER-AUDIT-V2-WITNESS-REVIEW-20261207.md`.

**PR #7 DRAFT, sin fusión; entorno real Supabase intacto; producción `NO_GO`.** No ejecutar ningún paso de estos SQL en proyectos alojados.

Referencias oficiales consultadas: [Supabase Changelog](https://supabase.com/changelog.md), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase Auth Sessions](https://supabase.com/docs/guides/auth/sessions).
