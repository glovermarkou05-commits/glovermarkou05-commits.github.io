# G29 — Reconciliación de cambios confirmados y selección económica de custodia independiente

**Corte:** 8 de diciembre de 2026, America/Guayaquil.
**Proyecto exclusivamente asociado:** `MG WEB STUDIO AUTH QA`, referencia `tbfhiqkivsoeuudlpkgi`.
**Rama aislada:** `qa/mg-g29-committed-source-reconciliation-20261208`.
**Clasificación:** `OFFLINE_REVIEW_ONLY / NO_DEPLOY / NO_GO`.
**Gasto autorizado para G29:** **USD 0**. No se contrataron ni configuraron servicios.

## Validación ejecutada G29 — 8 de diciembre de 2026

**GitHub Actions [ejecución #48052371611](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48052371611) terminó `completed/success`**, **388/388 pruebas PASS, 0 FAIL y 0 omitidas**. Desglose: 356 pruebas previas hasta G28, **24 casos G29 de reconciliación de tres manifestaciones ficticias y 8 casos G29 de capacidad/cero gasto**. No se ejecutó código contra una instancia PostgreSQL alojada ni se activaron recursos de proveedores.

**Lectura real de Supabase AUTH QA (metadatos agregados, sin escrituras):** `ACTIVE_HEALTHY`, 1 usuario QA, 1 factor TOTP verificado, 0 sesiones activas; esquema y roles `mg_qa_owner_permissions`, `mg_qa_owner_reader` y `mg_qa_owner_maintainer` **no instalados**. La PR #7 sigue `DRAFT`, `merged=false`.

El PASS solo certifica **contratos offline, comprobaciones de documentación y ensayos en contenedores desechables**. `V98` real, `OBS-04`, `V67` (0/32 formales), integridad de COMMIT independiente y producción siguen `NO_GO`. Presupuesto de G29: USD 0 autorizado; sin facturas ni servicios nuevos contratados.

## 1. Estado anterior y finalidad

G28 [ejecución definitiva #48050794233](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48050794233) cerró **356/356 pruebas PASS**, sin validación de custodia externa verdadera. Sus 18 requisitos son controles documentales que ningún usuario ni programa puede convertir unilateralmente en autorización de despliegue.

G29 aporta un **protocolo de comparación estricta de tres manifestaciones sintéticas**: cambios declarados confirmados por la fuente, eventos declarados persistidos en custodia y un indicador declaradamente independiente de última posición confirmada. Este laboratorio no usa Supabase Auth, PostgreSQL real, roles, sesiones, CDC, colas, AWS, GCP ni credenciales. **Las entradas siguen siendo declaraciones y no son confiables**.

## 2. Arquitectura de reconciliación G29, solo simulación

`server/g29-committed-source-reconciliation.cjs` compara tres objetos bajo nombres de dominios administrativos distintos (lo cual **no verifica** que exista separación verdadera):

- **Fuente simulada:** `ASSERTED_COMMITTED_SOURCE`. Registros ordenados con índice consecutivo ficticio, UUID de transacción, posición creciente de COMMIT expresada como cadena decimal, SHA-256 de evento suministrado por la fuente y `claimedCommitted=true`. Ni el hash ni el booleano acreditan la fuente.
- **Custodia simulada:** `ASSERTED_CUSTODY_RECEIPTS`. Los mismos campos por evento, para cotejo uno a uno. El código detecta duplicados, huecos de índice, divergencia de hash, transacción/posición conflictiva y eventos adicionales.
- **Marca de agua simulada:** `ASSERTED_INDEPENDENT_WATERMARK`. Último índice declarado, posición COMMIT declarada y digest declarado, para detectar rezagos en fuente y custodia.

Los índices ficticios son consecutivos por diseño del contrato de laboratorio; **el LSN real de PostgreSQL no es consecutivo, puede reflejar múltiples eventos en una transacción y no debe usarse como si fuera un contador `+1`**. El `commitPosition` decimal usado en esta prueba no es un LSN de WAL real. Para llevar G29 a un entorno real, definir contrato de LSN/identidad de transacción (incluidas particiones, transacciones compuestas, failover y cambios de timeline), captura únicamente después de COMMIT y secuencia de publicación independiente auditada.

**Respuestas fail-closed:**

| Código | Significado en laboratorio | ¿Autoriza? |
| --- | --- | --- |
| `G29_SIMULATED_MANIFESTS_MATCH_NOT_AUTHORIZED` | Los tres reportes ficticios coinciden | NO |
| `G29_SOURCE_BEHIND_ASSERTED_WATERMARK` | La marca de agua dice que faltan eventos en el origen reportado | NO |
| `G29_SOURCE_AHEAD_OF_ASSERTED_WATERMARK` | El origen reporta cambios que la supuesta autoridad no conoce | NO |
| `G29_CUSTODY_BEHIND_ASSERTED_SOURCE` | La custodia no contiene toda la serie informada | NO |
| `G29_CUSTODY_AHEAD_OF_SOURCE` | La custodia presenta cambios no informados por fuente | NO |
| `G29_EVENT_OR_TRANSACTION_FORK` | Igual índice, transacción/posición/hash divergente | NO |
| `G29_WATERMARK_LAST_EVENT_CONFLICT` | El último digest/posición discrepa | NO |
| `G29_EVENT_SEQUENCE_INVALID` | Duplicados, desorden, campos extra, COMMIT no declarado, posición inválida | NO |

**Contraejemplo obligatorio:** si alguien omite un evento, renumera los restantes y logra que los tres simuladores presenten exactamente el mismo resumen, **G29 puede aceptar la coincidencia**. Su resultado siempre lleva `globalEventCompletenessVerified=false`, `originCommitVerified=false`, `authenticatedWatermarkVerified=false`, `genuineExternalCustody=false`, `productionAuthorized=false` y `decision=NO_GO`. La autenticidad y completitud solo podrían evaluarse con lecturas independientes de una fuente transaccional de confianza.

## 3. Propuesta técnica de transporte: outbox o CDC (ninguno instalado)

**Alternativa A — outbox transaccional en PostgreSQL:** insertar el evento de negocio y el mensaje de outbox en la **misma transacción** permite que ambos aparezcan confirmados o ninguno. Un worker podría consumir con reintentos/ACK e idempotencia, pero necesita autoridad de identidad, reglas que impidan que el mantenedor fabrique registros y reconciliación con la fuente de COMMIT. Supabase Queues emplea PGMQ y almacena mensajes en Postgres; la documentación distingue entre mecanismos de lectura y extracción destructiva, por lo que no se debe asumir que todas las APIs ofrecen idéntica semántica de entrega.

**Alternativa B — CDC/replicación lógica:** transportar eventos **confirmados** y guardar la posición en WAL/slot independiente; requiere revisión de orden, slot, pérdida de WAL, lag, retención, reinicios y costos. En diciembre de 2026, Supabase Pipelines se documenta como **public alpha**, con efectos de instalación sobre esquema `etl` y mecanismos de replicación. Su disponibilidad concreta y su facturación deben confirmarse antes de crear pipelines. No se debe usar Realtime como único registro forense.

**Recomendación de diseño para revisión DBA:** priorizar la **definición de un outbox transaccional privado con identidad mínima y reconciliación independiente**, sin habilitarlo aún. CDC queda como candidato si el DBA confirma recursos, garantías y destinos adecuados. La arquitectura final puede combinar ambos, pero no se justifica habilitar dos sistemas de facturación/ingesta antes de conocer volúmenes y responsabilidades.

Fuentes oficiales:
- https://supabase.com/docs/guides/queues
- https://supabase.com/docs/guides/queues/pgmq
- https://supabase.com/docs/guides/database/replication/pipelines
- https://supabase.com/docs/guides/database/replication/pipelines-faq
- https://supabase.com/changelog.md

## 4. Matriz comparativa de proveedores WORM, sin selección ni compra

| Criterio | AWS S3 Object Lock Compliance | Google Cloud Storage Bucket Lock |
| --- | --- | --- |
| Retención protegida | A nivel de versión protegida, según período y modo | Política de retención bloqueada a nivel de bucket |
| Borrado prematuro | Fuertemente restringido durante retención Compliance | El bloqueo de la política de retención impide acortar/eliminar la política durante su vigencia |
| Separación administrativa | Requiere cuenta AWS segregada, IAM/KMS y revisión de recuperación | Requiere proyecto/organización segregada, IAM/KMS y revisión de recuperación |
| Riesgo de irreversibilidad | Alto: no crear retención sin período aprobado | Alto: no bloquear política sin período aprobado |
| Costo | Depende de región, almacenamiento, operaciones, KMS, transferencia, replicación y retención | Depende de región/clase, almacenamiento, operaciones, KMS, transferencia, replicación y retención |
| Viabilidad comprobada en este proyecto | **NO PROBADA** | **NO PROBADA** |
| Selección | **NO SELECCIONADO** | **NO SELECCIONADO** |

Fuentes:
- https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html
- https://aws.amazon.com/s3/pricing/
- https://docs.cloud.google.com/storage/docs/bucket-lock
- https://cloud.google.com/storage/pricing

No se puede recomendar responsablemente contratar un servicio sin región, volumen, retención legal, patrón de acceso, claves y separación de administradores definidos. La cotización no debe presuponer que usar un proveedor tiene costo cero. Los recursos con retención Compliance/Bucket Lock pueden generar compromisos difíciles de revertir.

## 5. Dimensionamiento económico sin tarifas inventadas

`server/g29-custody-capacity-estimator.cjs` recibe solo **cargas hipotéticas**, calcula cantidad de operaciones mensuales y volumen retenido en GiB, y **nunca** calcula un precio o autoriza una compra. Modelo:
- `eventos_mes = eventos_día × 30` (mes normalizado para comparación).
- `GiB_retenidos_estacionario = eventos_día × bytes_evento × días_retención × copias / 1.073.741.824`.
- Lecturas mensuales introducidas por analista, no estimadas de tarifas.
- Estos números **no incluyen** versiones extra, metadatos, índices, escrituras de checkpoints, reintentos, headers, KMS, logs, backups, tráfico entre regiones ni costo de worker. El almacenamiento facturable **GB-mes medio** depende de la curva de crecimiento y clase elegida, no debe confundirse con el volumen de fin de retención.

**Ejemplo estrictamente hipotético, no observación del proyecto:** 100 cambios por día, 1.024 bytes/evento, 365 días de retención y 1 copia darían aproximadamente **0,0348 GiB** de datos retenidos y 3.000 escrituras en 30 días. Esto no incluye los costos fijos ni demuestra que la factura mensual sea baja o nula. No refleja tráfico real.

Para cotización hace falta que el propietario/DBA confirme cambios por día reales, tamaño medido de comprobantes y anclas, retención autorizada, país/región, tasas de PUT/GET, solicitudes de firma, número de copias, transferencia, plazo de recuperación, monitoreo, disponibilidad y cuotas. Después pedir cotizaciones **sin contratar** y elevarlas a aprobación humana.

## 6. Requisitos de seguridad antes de habilitar QA real

1. Probar fuente autoritativa de COMMIT con lectura independiente y separación real de su administrador respecto a testigo y almacén.
2. Resolver `OBS-G22-02`: hoy el mantenedor G21 puede insertar auditoría falsa; cerrar ese hueco antes de firmar eventos verdaderos.
3. Probar reintentos/ACK duraderos, recuperaciones, cortes, duplicados, reordenamientos y reconciliación por LSN/txID reales; obtener logs verificables.
4. Asegurar que última ancla firmada no sea reproducible a una versión anterior por el mismo usuario y que la política de retención WORM se haya revisado legalmente.
5. Separar identidades/roles de DBA, Seguridad, auditor, operador comercial y facturación; revisar acceso raíz, impersonación y custodia de KMS.
6. Revisar privacidad y plazos legales de retención; **no activar bloqueos irreversibles** sin aprobación.
7. Aprobar gasto, cuotas, región y plan de recuperación con responsables humanos; G29 dispone de **USD 0 de gasto autorizado**, sin proveedores creados.
8. Autorizar por escrito cambios acotados a Supabase QA y ejecutar prueba con respaldos y rollback. No emplear migraciones ficticias de laboratorio como scripts de producción.
9. Completar V98 y **OBS-04** (revocación real antes de COMMIT de negocio) y **32/32 V67** antes de fusión PR/liberación.

## 7. Entregables G29 y criterio objetivo de cierre

- `server/g29-committed-source-reconciliation.cjs`: evaluador offline de 3 reportes simulados.
- `tests/g29-committed-source-reconciliation.test.cjs`: 24 pruebas adversariales.
- `server/g29-custody-capacity-estimator.cjs`: dimensionamiento no monetario, sin tarifas.
- `tests/g29-custody-capacity-estimator.test.cjs`: 8 pruebas de límites y gasto `NO_GO`.
- `.github/workflows/mg-g29-custody-reconciliation-review.yml`: repite G20–G28 y ejecuta 32 pruebas nuevas G29 en GitHub Actions.
- Este expediente de seguridad, costes y opciones técnicas para **revisión**, no aprobación.

**Objetivo de regresión: 356 anteriores + 32 G29 = 388/388.** Afirmar PASS únicamente cuando GitHub Actions confirme el resultado. Ninguno de estos controles autoriza Auth, Supabase QA real, proveedores ni producción. PR #7 seguirá DRAFT, V67 0/32, V98/OBS-04 PENDING y producción `NO_GO`.

**Recomendación para etapa siguiente:** en lugar de nuevas simulaciones sin fin, preparar una **revisión consolidada de riesgos G20–G29** y un plan de integración QA real limitado, con evidencia de controles que el DBA y el propietario deben aprobar. No ejecutar DDL hasta esa autorización.
