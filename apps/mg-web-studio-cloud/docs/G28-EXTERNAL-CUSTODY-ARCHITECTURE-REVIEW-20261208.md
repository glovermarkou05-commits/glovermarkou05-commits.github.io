# G28 — Arquitectura revisable de custodia externa e independencia de auditoría OWNER

**Fecha de corte:** 8 de diciembre de 2026 (America/Guayaquil).
**Proyecto:** MG WEB STUDIO AUTH QA; referencia `tbfhiqkivsoeuudlpkgi`.
**Rama aislada:** `qa/mg-g28-external-custody-design-review-20261208`.
**Alcance:** diseño + verificación offline de completitud de documentación, **sin activar servicios, sin costos, sin migraciones y sin cambios reales de Supabase**.
**Decisión:** `REVIEW_ONLY / NO_GO / NO_DEPLOY`.

## Validación G28 ejecutada el 8 de diciembre de 2026

**GitHub Actions [G28 #48050637172](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48050637172) `completed/success`**, con **356 pruebas PASS / 0 FAIL**: 190 previas G20, 12 G21, 16 G22, 16 G23, 24 G24 offline, 5 G24/PG17, 24 G25, 5 G25/PG17, 20 G26 SQLite, 20 G27 testigo simulado, **24 G28 validación documental estricta**. Todas se ejecutaron sin desplegar a Supabase alojado ni contratar servicios externos.

**Corte Supabase QA (solo SELECT):** `MG WEB STUDIO AUTH QA` sigue `ACTIVE_HEALTHY`; un usuario QA, un factor TOTP verificado, cero sesiones y ausencia de esquema/roles OWNER. La PR #7 permanece en borrador, sin merge. El número de pruebas supera 350, pero ninguna de ellas acredita que exista una autoridad independiente real ni habilita producción.

**Resultado formal:** `G28_DOCUMENTATION_REVIEW_ONLY` puede informar `G28_DESIGN_CHECKLIST_COMPLETE_NOT_APPROVED`, nunca `QA_MIGRATION_APPROVED` o `PRODUCTION_GO`. Se requiere revisión de DBA y Seguridad ajenos al administrador OWNER, retención y presupuesto expresamente aprobados, además de pruebas de CDC/COMMIT reales y V98/V67/OBS-04.

## A. Evidencia de origen y límites

- G27 fue probado [332/332 PASS](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47987996490) en un único runner de CI. Al conservar el ancla G27, detectó retroceso conjunto de los dos SQLite G26; al permitir retroceso también del custodio, demostró que **no tiene separación administrativa real**. Reproducir un recibo antiguo firmado como último sigue siendo un ataque viable.
- G23 registra todos los deltas OWNER en laboratorio; G21 permite al mantenedor fabricar eventos de auditoría interna. Ninguna firma o custodia posterior corrige la autenticidad de un evento que pudo falsificarse en su origen.
- Supabase `MG WEB STUDIO AUTH QA` sigue separado de los ambientes reales. El lector y mantenedor OWNER no están instalados. V98 real, OBS-04 y V67 formal (0/32) **siguen pendientes**. La PR #7 permanece `DRAFT`.
- G28 **no genera un documento de aprobación humana**, no asigna gasto ni elige una cuenta de cloud real. Probar que un formulario está completo no demuestra que existan las salvaguardas indicadas en sus campos.

## B. Diseño objetivo (NO instalado)

Flujo conceptual para evaluación independiente:

```mermaid
flowchart LR
  A["Aplicación / cambio OWNER"] --> B["PostgreSQL: COMMIT real"]
  B --> C["Outbox transaccional o CDC confirmado"]
  C --> D["Colector idempotente separado"]
  D --> E["Reconciliación con fuente autoritativa"]
  E --> F["Servicio testigo y firmador en otro dominio"]
  F --> G["Anclas versionadas y retención inmutable"]
  G --> H["Auditor independiente de solo lectura"]
  F --> I["Verificador G24/G27: lectura última ancla"]
  I --> J["En discrepancia: cuarentena NO_GO"]
```

**Modelo de separación administrativa propuesto:**

| Plano | Identidad responsable requerida | No puede administrar |
| --- | --- | --- |
| Fuente de cambios y permisos OWNER | Operaciones/DBA de origen, mínimo privilegio | Clave privada del testigo, anclas externas o su retención |
| Colector de cambios confirmados | Servicio de transporte con identidad técnica propia | Autorizarse como OWNER, aprobar WORM o modificar anclas antiguas |
| Testigo/firmador | Seguridad independiente; cuenta/organización distinta | Roles OWNER, datos comerciales de origen, alteración del WAL |
| Almacén WORM/ancla última | Cuenta/bucket controlada por Seguridad y política de retención | Borrado temprano o sustitución del último comprobante sin señal de auditoría |
| Auditor de solo lectura | Auditor distinto del firmador y del DBA | Firmar, escribir, actualizar, borrar o autorizar sesiones |

**No basta que los nombres de las cuentas sean diferentes.** DBA y Seguridad deben comprobar cuentas principales, grupos, permisos heredados, administradores de facturación, impersonación, claves API de recuperación, políticas de organización, proveedores, acceso a logs y restauración. Si un mismo usuario raíz administra todos los planos, la separación falla.

**Eventos:** transportar solo el conjunto minimizado de diffs G23 (sin contraseñas, tokens ni códigos TOTP) con `commit_id`/LSN verificable, `transaction_id` y marca de agua publicada independientemente. El proveedor de CDC/outbox debe garantizar información de transacciones confirmadas y reinicio de consumidores; se deberán probar duplicados, cambios perdidos, retención de WAL, reorganización, expansión de particiones, restauración y errores de replay. Una simple secuencia asignada por el colector no prueba completitud de eventos de origen. Un trigger de G21 que el mantenedor puede alimentar con asientos falsos no es suficiente.

**Recepción:** ACK solo después de almacenar de modo duradero el evento, actualizar la posición y dejar comprobante firmado. Si la operación origen fue confirmada pero la custodia externa no, usar estado `UNANCHORED` y no liberar acciones privilegiadas ni considerar el evento probado. La política de reintentos, errores irreparables y cuarentena requerirá revisión de DBA/Seguridad. No se asume atomicidad entre Supabase Auth y un servicio tercero.

**Última ancla:** el testigo publica revisión monotónica, `lastChangeId`, última posición LSN confirmada, hash G24 v2 y referencia SHA-256 del comprobante anterior. El verificador necesita obtener un valor de «última ancla» bajo un canal autenticado y separado; **una firma válida antigua no demuestra actualidad**. Registrar y alertar divergencias entre posiciones de fuente, colector, testigo y el estado local. No avanzar durante una caída del testigo.

## C. Alternativas de infraestructura

| Opción documentada | Ventaja | Riesgo / condición |
| --- | --- | --- |
| **AWS S3 Object Lock — Compliance Mode**, en cuenta bajo Seguridad independiente | Retención de versiones protegidas durante el período configurado | No habilitar un período irreversible sin revisión de privacidad/retención y consentimiento específico. Requiere arquitectura real de identidad, KMS, API, costos y prueba. **Candidata para evaluación**, no seleccionada ni activada |
| **Google Cloud Storage — Bucket Lock**, en proyecto/organización independiente | Política de retención bloqueada para el bucket | El bloqueo impone restricciones irreversibles; requiere definir retención, permisos, costos, restauración y jurisdicción antes de activarlo. **Alternativa**, no seleccionada |
| **Supabase Storage Object Versioning — Public Alpha (2026-12-01)** | Ayuda a recuperar versiones de objetos dentro del mismo servicio | **No equivale a WORM ni a custodia bajo otra administración**; no usarla como única protección forense. Es una función alpha susceptible a cambios |

**No se recomienda contratar o habilitar ninguna opción por ahora.** AWS y Google Cloud son ejemplos técnicos de controles de retención; proveedor, región, residencia de datos, condiciones legales y presupuesto están **pendientes**. También está pendiente confirmar soporte real, límites y costos de Supabase Queues, CDC/replicación y potenciales workers.

Documentación original consultada en el diseño: https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html ; https://docs.cloud.google.com/storage/docs/bucket-lock ; https://supabase.com/changelog.md ; https://supabase.com/docs/guides/database/replication ; https://supabase.com/docs/guides/queues .

## D. Costos: estructura de estimación sin gasto autorizado

`approvedSpendUSD=0` significa **presupuesto autorizado para activar servicios en G28: cero**, no que el despliegue sea gratis. No hay información de volúmenes reales ni tarifas regionales aprobadas; sería engañoso dar un costo mensual cerrado.

**Variables que DBA/Seguridad/propietario deben suministrar:** cambios OWNER/día, bytes/evento, periodo de retención en días/meses, región del almacenaje y el testigo, número de escrituras/lecturas/firmas, volumen de auditoría/monitorización, transferencia de salida, KMS, respaldo/replicación, horas del worker y cotas de llamadas.

Modelo mensual para presupuestar cuando existan datos: `almacenamiento GB-mes × tarifa de región + PUT/GET × tarifa + KMS firmar/descifrar × tarifa + transferencia + cola/CDC + compute del colector + logs + backup + alarmas + recuperación`. Retener archivos por meses acumula volumen; probar cálculos con escenario alto antes de bloquear una retención irreversible. Solicitar cotización y aprobación antes de crear recursos facturables.

## E. Protección, privacidad y recuperación — criterio de aceptación

1. **Identidades reales separadas:** demostrar que el DBA del origen no puede eliminar/reescribir anclas ni administrar llaves, ni que Seguridad puede cambiar permisos OWNER.
2. **Claves:** firmador no exportable bajo custodia independiente, rotación con historia de llaves públicas y huellas verificables, plan de recuperación sin reutilizar/filtrar secretos; probar que comprometer fuente no permite falsificar firmas.
3. **Actualidad:** lectura autenticada de última revisión bajo autoridad distinta, con antirreplay/antirrollback que resista restauración de toda la infraestructura de origen.
4. **WORM:** pruebas concretas de intentar sobrescribir/borrar, verificar negativa hasta vencimiento; verificar políticas de retención y excepciones legales, y evitar activación irreversible antes de aprobar su duración.
5. **Completitud:** reconciliar cambios confirmados del origen con eventos del colector y anclas sin depender exclusivamente de IDs emitidos por el propio colector.
6. **Recuperación:** simulacro de backup/restore, caída de cola, pérdida de ACK, desorden/replay, daño de llave, destrucción de máquina y pérdida regional; establecer objetivos RPO/RTO con el propietario y medirlos.
7. **Privacidad:** minimización de datos, acceso y auditoría de lectura, plazos de retención y respuesta a solicitudes legales aplicables; revisarlo antes de inmovilizar información personal.
8. **Autorización comercial independiente:** V98 requiere sesión actual, MFA reciente realmente ligado a la sesión y privilegio OWNER actual, con garantía transaccional de revocación pre-COMMIT; un comprobante WORM no sustituye esa comprobación.

## F. Archivo ejecutable de control documental G28

`server/g28-external-custody-design-gate.cjs` evalúa exactamente **18 controles de diseño**: separación administrativa; firma/clave; procedencia de eventos COMMITTED; identificador de transacción/marca de agua; reconciliación; idempotencia; anti-replay del último ancla; WORM; retención y borrado; privacidad; acceso/mfa; rotación/recuperación; cuarentena; simulacro DR; costos/cuotas; aprobación DBA+Seguridad; sesión/OWNER real; y revocación atómica antes de COMMIT.

`tests/g28-external-custody-design-gate.test.cjs` cubre **24 casos** contra campos adicionales, secretos, presupuesto inventado, falsos estados de aprobación, cuentas compartidas, checklist incompleto y nombres inseguros. `G28_DESIGN_CHECKLIST_COMPLETE_NOT_APPROVED` solo indica que **se redactaron los 18 apartados**, no que un auditor verificó los hechos. Un campo `DOCUMENTED_NOT_VERIFIED` es explícitamente una declaración no confiable. Si falta un requisito, el evaluador devuelve `G28_BLOCKING_REQUIREMENTS_UNRESOLVED`.

Los resultados, incluso si el documento está completo, siempre contienen `productionAuthorized=false`, `qaMigrationAuthorized=false`, `designVerifiedByThirdParty=false`, `trueCDCConnected=false`, `externalWORMVerified=false`, `realRevocationAtomic=false`, `v98RealPass=false`, `v67FormalPass=0` y `decision=NO_GO`. No hay una vía de aprobación de producción dentro de este módulo.

## G. Puertas antes del siguiente trabajo

| Puerta | Responsable | Situación |
| --- | --- | --- |
| Selección de proveedor y región | Propietario/Seguridad | SIN SELECCIONAR |
| Presupuesto y volumen esperado | Propietario/Operaciones | NO APROBADO; $0 autorizado |
| Período legal de retención y política WORM | Seguridad/Privacidad | SIN APROBAR |
| Aislamiento efectivo de cuentas y KMS | Seguridad/DBA | NO DEMOSTRADO |
| Fuente COMMITTED, comprobantes y reconciliación | DBA | NO DEMOSTRADO |
| Pruebas failover/restore y marca de agua | Auditor independiente | NO DEMOSTRADO |
| Permisos OWNER reales en Supabase QA | DBA con autorización específica | NO INSTALADOS |
| V98, OBS-04, V67 | Seguridad/QA formal | PENDIENTES, 0/32 |
| PR #7 / producción | Propietario + revisión independiente | DRAFT / NO_GO |

**Próximo G29 sugerido:** preparar una matriz de decisión de proveedor y un procedimiento de QA externo SIN desplegar nada, o ensayar sin red un protocolo de reconciliación de marcas de agua que distinga COMMIT confirmado de mensajes duplicados. Su ejecución no equivale a autorización de producción.

**Queda expresamente prohibido en G28:** instalar DDL/GRANT/ROLE en Supabase QA, contratar AWS/GCP, crear retención irreversible, introducir contraseñas, publicar o fusionar PR, alterar usuarios/MFA/sesiones reales, invocar APIs de producción, o tocar otros proyectos.
