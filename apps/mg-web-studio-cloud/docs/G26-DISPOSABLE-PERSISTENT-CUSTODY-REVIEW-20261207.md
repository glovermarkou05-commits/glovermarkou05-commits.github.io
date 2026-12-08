# G26 — Custodia persistente desechable con recuperación y límites de anti-rollback

**Fecha de trabajo:** 7 de diciembre de 2026, Ecuador (CI puede figurar 8 de diciembre UTC).
**Proyecto:** MG WEB STUDIO AUTH QA, referencia `tbfhiqkivsoeuudlpkgi`.
**Rama aislada:** `qa/mg-g26-disposable-persistent-custody-20261207`.
**Clasificación:** `CI_DISPOSABLE_ONLY` / `NO_DEPLOY` / producción `NO_GO`.

## Validación G26 ejecutada y revisada

**GitHub Actions [G26 #47986320086](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47986320086): `completed / success`**, con **312/312 pruebas PASS y 0 FAIL**: 190 previas hasta G20, 12 de G21, 16 de G22, 16 de G23, 24 de G24, 5 de G24/PG17, 24 de G25, 5 de G25/PG17 y **20 de G26**. Confirmadas en los logs del job y la etapa final `G26 SQLite two-file disposable persistent CAS crash, replay and rollback tests`.

La prueba G26 reproduce **terminación real de procesos Python** antes y después del COMMIT, recuperación de journals al reiniciar y doble escritor contra revisión CAS; además muestra explícitamente que **restaurar ambos archivos a un mismo estado antiguo no es detectable con este diseño**. La aprobación es solamente del entorno PostgreSQL 17/SQLite local descartable de CI, no de una custodia real bajo otra autoridad.

La comprobación de solo lectura posterior del Supabase `MG WEB STUDIO AUTH QA` confirmó estado `ACTIVE_HEALTHY`, un usuario, un TOTP verificado, cero sesiones y ningún esquema o rol `OWNER` real instalado. PR #7 sigue DRAFT y sin fusión. `V98`, `V67` (0/32) y `OBS-04` no cambian; producción permanece `NO_GO`.

## Resultado que heredamos y no reinterpretamos

G25 [ejecución #47985098671](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47985098671) confirmó **292 de 292 pruebas PASS**: 263 de etapas anteriores, 24 del protocolo de custodia simulado y cinco contra filas ficticias de PostgreSQL 17. G25 verificó firma Ed25519 v2, secuencia de entrega, duplicados, conflictos de compare-and-swap y reclamación de marca de agua **aportada por simulación**. No incorporó un archivo duradero, un CDC real, almacenamiento externo ni prueba de integridad de todos los eventos.

**G26 aborda únicamente la persistencia y recuperación en un entorno desechable**, sin dar por confiable la procedencia de datos ni autorizar ninguna operación.

## Entregables técnicos

- `qa/g26-sqlite-custody-worker.py`: proceso de prueba con SQLite de la biblioteca estándar Python; no requiere servicios, secretos ni acceso a internet.
- `server/g26-disposable-sqlite-custody.cjs`: adaptador mínimo `load()` y `compareAndSwap()` compatible con el contrato de G25, estrictamente limitado a `CI=true`, `G26_DISPOSABLE_ONLY=1`, alcance `G26_DISPOSABLE_SQLITE_ONLY` y referencia del proyecto QA.
- `tests/g26-disposable-sqlite-custody.test.cjs`: **20** ensayos con archivos SQLite reales en el directorio efímero de GitHub Actions.
- `.github/workflows/mg-g26-persistent-custody-disposable.yml`: regresiones G20–G25 y G26 en runner con PostgreSQL 17 temporal; no toca Supabase alojado.

### Arquitectura de laboratorio

Se mantienen **dos bases SQLite locales** en archivos distintos dentro de `RUNNER_TEMP`:

1. `ledger.sqlite3` conserva JSON canónico del estado G25, versión y SHA-256 del contenido.
2. `witness.sqlite3` conserva revisión, hash SHA-256 y digest del checkpoint de G24, para comprobar coherencia.
3. Un tercer archivo `mg-g26-initialized-...` fuera de la carpeta de los dos SQLite previene que el borrado accidental de ambos se interprete como una instalación nueva. El archivo de marcador tampoco está protegido por una autoridad independiente.

Ambos SQLite comparten **el mismo sistema operativo, cuenta y administrador**. Por ello **el segundo archivo NO es un testigo externo auténtico**, y esta arquitectura **NO prueba WORM, retención, custodia fuera del dispositivo, resistencia a la restauración conjunta ni una fuente inmutable de evidencia**.

El proceso utiliza `ATTACH DATABASE`, `BEGIN IMMEDIATE`, dos actualizaciones dentro de **la misma transacción local**, `journal_mode=DELETE` y `synchronous=FULL` en ambas bases. Esto permite ensayar un COMMIT local coherente y la recuperación de journals después de matar el proceso. La garantía de confirmación multiarchivo depende de las características del sistema de archivos del runner, no de un servicio externo real. **No emplea WAL**, que tiene diferentes limitaciones de atomicidad multiarchivo.

Las consultas SQLite usan parámetros y solo contienen metadatos G25 **ficticios**. No se transfieren datos personales ni claves de producción. Las salidas del worker son códigos de estado sin contenido de excepciones ni credenciales. El código limita el tamaño de su entrada y rechaza nombres de laboratorio con rutas o traversal, carpetas enlazadas simbólicamente y conexiones fuera de `RUNNER_TEMP`.

## Pruebas y escenarios

| Escenario | Garantía examinada |
| --- | --- |
| Primer arranque y segundo proceso | Dos archivos persistidos y revisión recuperada |
| Dos procesos compitiendo por una revisión | Una única escritura CAS |
| `os._exit` antes del COMMIT | Rollback por journal, sin actualización parcial |
| `os._exit` después del COMMIT | ACK desconocido; lectura/reintento permiten reconciliar |
| Modificación del JSON sin actualizar hash | Rechazo |
| Cambio de revisión solo en el ledger | Rechazo por inconsistencia con ancla |
| Cambio de digest solo en el ancla | Rechazo |
| Restauración antigua de un único archivo | Rechazo |
| Borrar uno o ambos SQLite, conservar marcador | Rechazo, sin reinicialización silenciosa |
| Borrar marcador de inicialización | Rechazo |
| Daños en archivo, ruta maliciosa o enlace simbólico | Rechazo |
| Dos revisiones sucesivas | Histórico persistido y lectura posterior |
| **Restaurar ambos SQLite conjuntamente a una versión antigua** | **Aceptada por el laboratorio**: contraejemplo deliberado, falta ancla independiente |

**El contraejemplo conjunto es un hallazgo crítico, no un éxito de seguridad externa**: si un atacante controla los dos archivos puede restaurarlos a una revisión coherente más antigua. Un servicio de custodia real necesitará una **autoridad separada** que conserve la última huella firmada, de modo que la restauración conjunta sea detectable. El marcador de inicialización no resuelve esto.

Las pruebas G26 son pruebas de almacenamiento local con archivos físicos, no ensayos de desconexión eléctrica real, crash de disco, replicación, WORM, CDC, infraestructura de producción o revocación de sesión antes del COMMIT empresarial.

## Puertas aún sin resolver

1. **OBS-G22-02:** el rol mantenedor G21 puede fabricar asientos internos; la persistencia de G26 no demuestra legitimidad del origen.
2. **OBS-G22-03:** no existe un servicio testigo externo bajo otra administración con última huella y posición durable, llaves protegidas, reconciliación de eventos COMMITTED, prevención de replay ni retención WORM verificadas.
3. **OBS-04 / V98:** revocación atómica de sesiones Supabase Auth junto con la operación privilegiada sin ventana de carrera; sigue pendiente.
4. **OWNER real:** roles, esquema, lifecycle de autorizaciones, TLS y mecanismo de doble aprobación no instalados en Supabase QA.
5. **V67:** 32 controles formales siguen sin evidencia de autorización de producción (`0/32` formales).
6. **PR #7:** sigue `DRAFT`, sin fusionar. No se modifica `main`, ningún proyecto de producción, FINZY o BAZAR.
7. **Revisión humana:** DBA y Seguridad independientes deben revisar aislamiento, retención, privacidad, restauración, costo y procedimiento de custodia real antes de considerar escrituras a QA alojado.

**Próximo trabajo recomendado:** G27, simular una ancla bajo un dominio administrativo separado y definir el contrato de reconciliación externa sobre una fuente de COMMIT auténtica. Usar proveedores y permisos reales solo tras revisión independiente y autorización expresa limitada a QA.

## Estado de pruebas

La ejecución G26 debe demostrar los **292 casos de G25 y 20 nuevos de persistencia SQLite**, objetivo **312/312**, sin declararlo aprobado hasta consultar el workflow y sus logs. CI no incluye llaves privadas reales, credenciales de Supabase ni variables de conexión de producción.

## Referencias revisadas

- [SQLite — Atomic Commit in SQLite](https://www.sqlite.org/atomiccommit.html), incluyendo super-journal de bases ATTACH.
- [SQLite — PRAGMA journal_mode y synchronous](https://www.sqlite.org/pragma.html).
- [Supabase — Database replication](https://supabase.com/docs/guides/database/replication).
- [Supabase changelog](https://supabase.com/changelog.md).

**Estado inicial y final previsto: `NO_GO` para Supabase QA real y producción.**
