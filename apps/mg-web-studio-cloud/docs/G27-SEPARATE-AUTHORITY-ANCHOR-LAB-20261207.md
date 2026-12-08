# G27 — Testigo de anclas firmado en proceso separado (solo laboratorio)

**Fecha:** 7 de diciembre de 2026, America/Guayaquil. Una ejecución de GitHub Actions puede figurar con fecha 8 de diciembre UTC.
**Proyecto relacionado:** `MG WEB STUDIO AUTH QA`, referencia `tbfhiqkivsoeuudlpkgi`.
**Rama QA aislada:** `qa/mg-g27-separate-authority-anchor-lab-20261207`.
**Restricción:** `DISPOSABLE-ONLY`, `REVIEW_ONLY`, `NO_DEPLOY`, `NO_GO`.

## Evidencia CI confirmada

[**G27 #47987877450**](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47987877450) terminó `completed/success` con **332/332 pruebas PASS, 0 FAIL, 0 omitidas**: 190 regresiones G20 y anteriores, 12 G21, 16 G22, 16 G23, 24 G24, 5 G24/PG17, 24 G25, 5 G25/PG17, 20 G26 y **20 G27**. Las pruebas G27 se ejecutaron con procesos reales Node y SQLite temporales dentro de GitHub Actions; ninguna estuvo conectada a Supabase alojado.

La primera ejecución G27 falló al crear el verificador por una expresión regular de UUID que exigía erróneamente cuatro bloques en lugar de cinco. Tras corregir la validación, la segunda ejecución completa pasó **332/332**, sin relajar controles de firma, autoridad ni denegación. Los resultados siguen siendo **solo de laboratorio** y en ningún caso convierten la autoridad simulada en externa real.

La consulta agregada de solo lectura al proyecto Supabase `MG WEB STUDIO AUTH QA` comprobó `ACTIVE_HEALTHY`, **un usuario de prueba, un TOTP verificado, cero sesiones activas y ningún esquema o rol OWNER instalado**. GitHub PR #7 sigue `DRAFT` y `merged=false`. V98/OBS-04 siguen pendientes; V67 formal `0/32`; producción `NO_GO`.

## 1. Qué demostró G26 y qué buscamos en G27

G26 completó [312/312 pruebas](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47986442151) entre controles anteriores y 20 nuevas sobre archivos SQLite temporales en GitHub Actions. Las pruebas mostraron que es posible recuperar una transacción interrumpida y detectar la restauración antigua de **uno** de los dos archivos, pero restaurar **ambos** a una revisión anterior coherente pasaba inadvertido.

La finalidad de G27 es modelar una **referencia de auditoría conservada fuera de la carpeta G26**, firmada mediante una clave Ed25519 diferente de la del comprobante de acciones G24, y comparar la última revisión local con esa referencia. Si el comprobante del testigo sigue intacto mientras se restauran ambos SQLite G26, G27 debe detectar la revisión antigua y negar aceptación.

**Límite esencial:** el laboratorio continúa en **un solo runner de GitHub Actions con el mismo usuario/administrador**. El hecho de crear otro proceso, una carpeta diferente o una clave privada de prueba no equivale a una autoridad independiente. El trabajador de pruebas guarda la clave privada efímera en el mismo sistema y podría ser comprometida por quien controle el runner. **No hemos instalado un KMS/HSM, WORM, servicio de auditoría fuera de banda, réplica CDC ni control de identidad.**

## 2. Arquitectura y piezas implementadas

### Verificador de solo lectura
`server/g27-separate-authority-anchor-verifier.cjs` acepta un proveedor inyectado `fetchLatestReceipt()` de prueba; no contiene red, base de datos ni firma. Valida una firma Ed25519 con huella SHA-256 SPKI fijada en los argumentos, ID de proyecto y flujo, autoridad esperada y formato exacto del documento.

El mensaje firmado del testigo registra `revision`, `lastDeliverySeq`, `lastChangeId`, `checkpointDigest`, `previousAnchorDigest` y `issuedAtSec`, con prefijo de dominio `MG-G27-SIMULATED-EXTERNAL-ANCHOR-V1`. La firma protege el mensaje recibido, pero **no demuestra que el receptor obtuvo realmente el último mensaje**: una versión anterior legítimamente firmada sigue siendo válida si una fuente maliciosa la presenta como la más reciente.

El verificador distingue de forma conservadora:
- `G27_SIMULATED_ANCHOR_MATCH_NO_GO`: los valores locales coinciden con el comprobante firmado de laboratorio. **No autoriza ninguna operación.**
- `G27_LOCAL_HISTORY_ROLLED_BACK_DENIED`: el comprobante del testigo conservado tiene una revisión o posición superior a la de los dos SQLite G26.
- `G27_LOCAL_COMMITTED_BUT_UNANCHORED_DENIED`: G26 registró un COMMIT que aún no llegó al testigo. Es una transición **no autorizable**; debe reconciliarse con la fuente, no asumirse exitosa.
- `G27_LOCAL_ANCHOR_DIVERGENCE_DENIED`: la misma revisión contiene un digest distinto.
- Rechazos de firma, fuente inalcanzable, estado malformado, clave equivocada, datos añadidos y copia local inválida.

Todos los resultados marcan explícitamente `productionAuthorized=false`, `realV98Pass=false`, `formalV67Pass=0`, `genuineIndependentAuthority=false`, `externalAntiRollbackAnchorVerified=false` y `decision=NO_GO`.

### Testigo simulado en proceso separado
`qa/g27-disposable-anchor-authority.cjs` es un proceso Node efímero limitado a `CI=true` y `G27_DISPOSABLE_ONLY=1`. Su estado está en `RUNNER_TEMP/mg-g27-separate-anchor-...`, fuera del directorio de las bases G26.

Genera un par Ed25519 **solo para pruebas**, conserva la clave privada en un archivo local de acceso restringido y devuelve exclusivamente la clave pública, su huella, el comprobante firmado y códigos sanitizados. No envía la clave privada al verificador ni al usuario. Guarda versiones de comprobantes en archivos locales `anchor-000000.json` y un puntero `latest.json`; rechaza estados faltantes o conteos inconsistentes y cambios repetidos de revisión.

**Importante:** el trabajador acepta un estado proporcionado por el llamador. Por tanto puede firmar un estado **inventado** sin haber consultado una fuente independiente de transacciones confirmadas. Esto se demuestra de manera explícita en las pruebas. Los archivos locales no son WORM: un administrador puede restaurarlos todos y reemplazar la clave o las anclas.

## 3. Pruebas de laboratorio G27

`tests/g27-simulated-external-anchor-pg17-disposable.test.cjs` contiene **20** ensayos con dos SQLite G26 reales y un tercer conjunto de archivos de testigo local simulado, siempre dentro de un runner desechable.

| Escenario | Resultado esperado |
| --- | --- |
| Firma de génesis y primer COMMIT G26 con ancla | Coincidencia condicional `NO_GO` |
| Restaurar conjuntamente ambos archivos G26, conservar ancla G27 | Detecta `G27_LOCAL_HISTORY_ROLLED_BACK_DENIED` |
| COMMIT G26 antes de publicar ancla | Rechaza estado todavía no atestiguado |
| Pérdida de confirmación del COMMIT y reanudación | Reconciliación sin elevación |
| Terminación antes del COMMIT | Génesis y ancla siguen coincidiendo |
| Firma, huella, clave o payload manipulado | Rechazo |
| Eliminar o alterar archivo `latest` sin alterar su archivo histórico | Rechazo por historial incoherente |
| Dos comprobantes sucesivos | Segundo incorpora digest del primero |
| Repetir o saltar revisión en autoridad | Rechazo |
| Estado local inválido, ruta peligrosa o autoridad indisponible | Rechazo |
| **Reproducir una ancla antigua válida** | **Limitación demostrada:** la firma sola no demuestra que sea la última |
| **Restaurar ambos SQLite G26 y también la carpeta completa del testigo** | **Limitación demostrada:** con el mismo administrador, el estado antiguo puede pasar por válido |
| **Firmar un estado nunca confirmado en G26** | **Limitación demostrada:** la firma no acredita origen ni COMMIT real |

La última columna de limitaciones forma parte del diseño de test y **no debe anunciarse como una garantía de anti-rollback de producción**.

## 4. Riesgos, decisiones y siguiente paso

**OBS-G22-02 sigue abierta:** el rol mantenedor de la propuesta G21 puede fabricar asientos de auditoría. G27 no corrige la fuente de verdad de esos eventos.

**OBS-G22-03 sigue abierta:** para evidencias reales se necesita un servicio bajo control administrativo distinto con claves custodiadas fuera del runner, comprobantes inmutables, último digest y posición de CDC/cola preservados, acceso por identidad autenticada de máquina, reconciliación independiente con transacciones confirmadas, retención y recuperación probadas.

**Nueva advertencia G27:** una actualización de datos G26 y la recepción del comprobante externo son dos transacciones distintas. Si hay un fallo entre ambas, no existe COMMIT distribuido; el estado debe quedar bloqueado como **unanchored** y reconciliarse, sin conceder privilegios. El testigo no puede convertir una firma en autorización de OWNER o validación de sesión Auth.

**OBS-04, V98, V67:** siguen pendientes las garantías transaccionales de autorización actual, la revocación de sesión antes del COMMIT empresarial y los 32 controles formales. No usar datos de `user_metadata` como evidencia de propietario ni desbloquear `main` o producción.

**Próximo trabajo G28 sugerido, sin ejecutar todavía:** especificar un diseño revisable de servicio de custodia bajo cuenta/organización separada, contrato de lectura de última ancla y marcas de agua de transacciones COMMITTED, semántica de recuperación, claves no exportables, política WORM/retención, estimación de costos y aprobación independiente DBA/Seguridad. Solo después cabría autorizar una prueba real restringida a Supabase QA.

## 5. Evidencias y pendientes de aprobación

| Puerta | Estado |
| --- | --- |
| G26 | 312/312 PASS en laboratorio |
| G27 | 20 pruebas nuevas en contenedor; confirmar en GitHub CI |
| Supabase QA OWNER real | No instalado |
| V98 real / OBS-04 | `NO_GO` / PENDIENTE |
| V67 | 0/32 controles formales |
| PR #7 | DRAFT sin merge |
| Producción | `NO_GO` |

No hay conexión a Supabase alojado, creación de roles, funciones RLS, cambios de Auth, nuevo factor TOTP, aplicación de migraciones ni publicación.

### Referencias oficiales
- [SQLite: atomic commit](https://www.sqlite.org/atomiccommit.html).
- [Supabase: replication y CDC](https://supabase.com/docs/guides/database/replication).
- [Supabase changelog](https://supabase.com/changelog.md).
