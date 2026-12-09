# G33 — Diseño para autorizar cambios de OWNER

**Fecha** 8 de diciembre de 2026 · **Proyecto** MG Web Studio Auth QA · **Estado** Borrador para revisión Q1 · **Despliegue** NO_GO

[G32](G32-BACKEND-IDENTITY-QA-HANDOFF-20261208.md) registró 448/448 pruebas en PostgreSQL 17 desechable y confirmó que el modelo candidato permite cambios de OWNER sin verificar la autorización de negocio. Este diseño propone cerrar G32-F01 y atribuir el cambio al actor correcto en G32-F02. G32-F04 queda abierto hasta demostrar cómo se coordina la revocación con la confirmación de la transacción. La [decisión de aprobación G32](../qa/g32-qa-implementation-approval-hold.json) sigue vigente.

## Límite de confianza

El servidor recibe la operación solicitada, el beneficiario, la organización, el sitio y un identificador de solicitud. Deriva el actor y la sesión del JWT verificado y comprueba su correspondencia con la fuente de sesión activa. El beneficiario y el alcance se resuelven contra datos privados del producto. La identidad de conexión PostgreSQL se conserva como dato de auditoría independiente del sujeto Auth.

El backend habitual carece de escritura sobre los vínculos OWNER y de membresía en los roles que los escriben. La única ruta de negocio para conceder, modificar o revocar OWNER es un comando privado con permisos limitados, accesible únicamente a un ejecutor dedicado. La frontera de base de datos acepta una autorización verificable emitida por un componente de confianza separado del ejecutor SQL. Esa autorización vincula emisor, destinatario, actor, sesión, evento MFA, operación, beneficiario, organización, sitio, identificador y vencimiento, junto con la versión esperada del vínculo cuando aplique. El ejecutor carece del material que permite emitirla. La revisión DBA debe resolver el mecanismo de verificación, la custodia de claves, la rotación y el inventario de privilegios efectivos antes de preparar una migración.

| Actor o componente | Acceso necesario | Límite que debe verificar DBA |
| --- | --- | --- |
| Cliente y Data API | Solicitar una operación por el servidor | Sin acceso al comando privado ni escritura o delegación sobre vínculos |
| Backend habitual | Procesar flujos ordinarios | Sin escritura ni membresía directa o transitiva en roles escritores |
| Verificador de identidad y MFA | Consultar evidencias confiables y emitir autorización limitada | Sin escritura de vínculos ni acceso general a esquemas Auth |
| Ejecutor dedicado | Invocar el comando delimitado | Sin escritura directa, emisión de autorizaciones, DDL ni delegación |
| Rol interno sin LOGIN | Efectuar únicamente los cambios previstos por el comando | Propiedad y permisos acotados, objetos calificados, ruta de búsqueda fija y revisión de RLS y ACL efectivas |
| Escritor de auditoría G31 | Registrar el cambio confirmado mediante el mecanismo privado | Sin capacidad de conceder OWNER ni acceso desde roles de aplicación |

## Decisión de autorización

1. Validar firma y claims del JWT, incluidos emisor, audiencia, expiración, sujeto y sesión. Requerir estado activo de la misma sesión y un evento MFA reciente, verificado por el servidor, ligado al actor y a esa sesión. La propuesta conserva como máximo inicial los 300 segundos de G18, pendiente de aprobación. Un factor inscrito por sí solo es insuficiente.
2. Resolver la pertenencia del beneficiario y la autoridad vigente del actor para delegar en la organización y el sitio concretos. La operación y las acciones delegadas quedan dentro del permiso explícito de delegación que apruebe el propietario del producto. Solo el propietario del proyecto autoriza estos cambios. Q1 debe evaluar cómo se verifica esa autoridad y cómo se gestiona la recuperación del último OWNER. Los casos sin regla aprobada se deniegan.
3. Dentro de una sola transacción, validar la vigencia y el alcance exacto de la autorización, comprobar el permiso y el estado actual bajo las reglas de concurrencia revisadas, consumir la autorización y guardar el cambio con su auditoría. La ausencia de vínculo se serializa mediante una clave estable del ámbito y una restricción de unicidad. La protección contra repetición y la deduplicación de solicitudes deben cubrir también llamadas simultáneas.
4. Registrar un identificador de correlación, actor Auth, principal técnico, alcance, operación, resultado y referencias de auditoría según la política de privacidad. Excluir JWT, secretos MFA, contraseñas y el comprobante completo de los registros. Ante confirmación desconocida, conciliar con el resultado persistido de la solicitud antes de reintentar. Una solicitud repetida con parámetros distintos se rechaza.

## Revocación y confirmación

| Evento | Comportamiento exigido | Evidencia pendiente |
| --- | --- | --- |
| Retiro de OWNER en el almacén de negocio | El retiro y las operaciones que dependen del mismo permiso comparten la coordinación transaccional. Si el retiro se confirma primero, la operación se deniega. | Demostrar ambos órdenes con el almacén candidato y verificar que todas las rutas de escritura respetan la misma regla |
| Invalidez detectada antes de confirmar | Abortar y mantener el vínculo, el consumo de autorización y el historial de cambios confirmados consistentes | Comprobar rollback y política de reintentos |
| Revocación en Supabase Auth durante la confirmación de negocio | Mantener deshabilitada la escritura privilegiada mientras falte una garantía de coordinación o una decisión de riesgo formal sobre la ventana residual | Identificar una interfaz soportada y demostrar las rutas relevantes de revocación. Una consulta Auth previa y un bloqueo local protegen ámbitos distintos |

El orden verificable de retiro interno y cambio debe expresarse por una propiedad de concurrencia, con criterios de confirmación y reintento documentados. Si Q1 prefiere un mecanismo compensatorio para Auth externo, deberá aprobar por separado qué efectos son reversibles, cómo se identifica y mide la ventana residual y cuándo se detiene la operación. La aceptación de compensación no acredita atomicidad distribuida.

## Criterios de revisión y aceptación

| Control | Resultado esperado para el candidato | Revisión |
| --- | --- | --- |
| G32-F01 · Privilegios efectivos | La operación autorizada solo es accesible por el comando delimitado. El backend habitual, la Data API y el ejecutor carecen de escritura directa y de membresías que la permitan. | DBA |
| G32-F02 · Identidad y ámbito | El actor auditado coincide con el sujeto autenticado, con comprobante vigente de esa sesión y con permiso de delegación aplicable al cambio. Las solicitudes incompletas, vencidas o fuera del ámbito se deniegan sin efecto. | Seguridad y producto |
| G32-F03 · Controles privilegiados | El catálogo confirma la propiedad, ACL, RLS, ruta de búsqueda, membresías y roles dedicados esperados. El cambio y la auditoría confirmada se guardan juntos. | DBA y Seguridad |
| G32-F04 · Revocación, rollback y repetición | Un fallo revierte los efectos de negocio y auditoría confirmada. La concurrencia, el retiro de permisos y la confirmación desconocida respetan la política aprobada. La revocación Auth se acepta solo con evidencia y decisión explícitas. | Seguridad y DBA |

Q1 queda pendiente de revisión independiente. Para avanzar a Q3, Q2 debe aportar recuperación específica de MG Web Studio Auth QA, restauración aislada y rollback revisado. G32-F05 a F08 conservan seguimiento en G32. V67 formal permanece en 0/32 y el [PR #7](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/pull/7) sigue en borrador.

## Evidencia de simulación local

La [simulación G33](../qa/g33-owner-authorization-simulator.cjs) verifica un comprobante Ed25519 con una clave pública fijada en la configuración y exige coincidencia exacta con la identidad y el alcance de la solicitud. Las identidades, la sesión, el evento MFA y la autoridad vigente proceden de fixtures. La clave privada se genera para las pruebas. El límite de 30 segundos del comprobante es un parámetro del laboratorio, pendiente de revisión Q1. Para Ed25519 se usa la [API criptográfica de Node.js](https://nodejs.org/api/crypto.html#cryptoverifyalgorithm-data-key-signature-callback).

Las [30 pruebas locales](../tests/g33-owner-authorization-simulator.test.cjs) pasaron con Node.js 24.22.3. Se reproducen desde el directorio de esta aplicación con `node --test tests/g33-owner-authorization-simulator.test.cjs`. Las primeras 25 usan el registro en memoria. Cinco casos adicionales usan un archivo SQLite desechable y el [registrador de comprobantes](../qa/g33-sqlite-fixture-receipts.cjs).

| Caso SQLite | Resultado observado |
| --- | --- |
| Cerrar y volver a abrir el archivo | El simulador rechaza el comprobante ya registrado, incluso si la misma solicitud presenta otro evento |
| Autoridad denegada | El rechazo deja disponible el comprobante para un intento que sí cumpla las verificaciones |
| Conflicto por evento o solicitud | La colisión en cualquiera de los dos identificadores deja libre el otro |
| Archivo bloqueado para escritura | El simulador devuelve denegación al vencer el tiempo de espera y admite el intento válido después de liberar el bloqueo |
| Dos procesos con conexiones independientes | Una sola fila queda registrada para el evento compartido y ambos procesos terminan correctamente |

SQLite guarda únicamente los identificadores ficticios de evento y solicitud, con una restricción de unicidad por cada identificador. Ambos se insertan en una sola fila. La concurrencia comprobada corresponde al registro de consumo en el laboratorio. Q1 sigue pendiente de revisión independiente.

## Evidencia PostgreSQL 17 desechable

[GitHub Actions G33](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48198830795) terminó correctamente en el commit `cfc8958150bb`. Los registros confirman 30/30 pruebas Node.js y 6/6 comprobaciones del [fixture PostgreSQL](../qa/g33-pg17-owner-atomicity-fixture.sql). El fixture usa datos ficticios y tablas temporales de una sola sesión en un contenedor exclusivo de la ejecución.

| Comprobación PostgreSQL | Resultado observado |
| --- | --- |
| Confirmación | Quedaron el comprobante, el cambio ficticio y el registro de auditoría con valores anterior y nuevo |
| Duplicado | Se rechazaron tanto el evento reutilizado como la solicitud reutilizada |
| Versión vencida | Se rechazó una actualización con una versión previa del vínculo |
| Fallo de auditoría | La restricción de auditoría revirtió el comprobante y el cambio dentro del bloque transaccional |
| Reversión explícita | `ROLLBACK` descartó los tres cambios |
| Reintento | La misma solicitud pudo confirmarse tras la reversión y conservó el historial previo |

Las comprobaciones PostgreSQL y las de firma y sesión del simulador se ejecutan por separado.

## Concurrencia entre sesiones PostgreSQL

La [ejecución de concurrencia G33](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48208086056) sobre `91e5334591ad` reutiliza el fixture anterior en un esquema compartido dentro de la base desechable de CI. El resto de las pruebas conserva los mismos datos sintéticos. El [cliente de prueba](../qa/g33-pg17-owner-concurrency.py) abre dos sesiones de escritura y una de observación. La tercera usa [`pg_blocking_pids`](https://www.postgresql.org/docs/17/functions-info.html) para exigir evidencia del bloqueo antes de liberar la primera sesión. También comprueba que el vínculo, los comprobantes y la auditoría sin confirmar todavía no son visibles.

| Resultado de la primera sesión | Resultado de la segunda sesión y del registro |
| --- | --- |
| `COMMIT` | La segunda sesión se desbloquea y deniega el cambio porque la versión esperada quedó desactualizada. Solo se conservan el comprobante y la auditoría de la primera. |
| `ROLLBACK` | La segunda sesión se desbloquea y confirma su cambio con la versión aún vigente. Solo se conservan su comprobante y su auditoría. |

Esta evidencia cubre coordinación entre sesiones sobre el mismo vínculo ficticio. Siguen pendientes la integración con el almacén real y la revocación de Supabase Auth frente a la transacción. Se mantiene Q1 pendiente de revisión independiente y despliegue en NO_GO.

## Recuperación del resultado y revisión Q1

La [ejecución G33 del commit 8ddafc17](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/48208407441) descartó la respuesta de la operación en el cliente de prueba. Una conexión posterior recuperó el resultado por solicitud, evento y auditoría. El reintento conservó la versión 5 y un solo registro de auditoría. Se simuló el descarte de la respuesta en la aplicación después de una ejecución exitosa. La interrupción de red durante COMMIT queda fuera de la evidencia.

Para emitir el dictamen Q1, el revisor independiente de bases de datos y seguridad debe identificar la versión revisada, evaluar las facultades de delegación, la procedencia de la identidad y del MFA, y el tratamiento de la revocación concurrente. Debe registrar la decisión, los hallazgos abiertos y las condiciones para pasar a recuperación y migración de QA. El [seguimiento formal](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/issues/8) mantiene pendiente la designación del revisor.

## Revisión integral del propietario

El propietario da el visto bueno al diseño G33 y autoriza la revisión técnica independiente Q1. Solo el propietario del proyecto podrá autorizar concesiones, modificaciones o retiros de OWNER. Los cambios de OWNER siguen deshabilitados y el despliegue permanece en NO_GO.

Las 39 comprobaciones de laboratorio respaldan el avance. G32-F04 permanece abierto y el propietario no acepta el riesgo residual. Para cerrar el hallazgo se requiere evidencia del resultado cuando se revoca la sesión mientras se confirma un cambio de OWNER.

Se solicita designar a un revisor de bases de datos y seguridad ajeno a la implementación. Su dictamen en el seguimiento formal debe identificar la versión revisada, la evidencia examinada, los hallazgos pendientes y la conclusión de Q1. El propietario evaluará la migración a QA cuando disponga del dictamen favorable de Q1 y de la evidencia de restauración y reversión de Q2. Producción continúa en NO_GO.

## Evidencia para la revisión de Q2 por el propietario

El [ensayo V94B](V94B-RESULTADO-ENSAYO-PG17-MG-COMPLETO-20261101.md) restauró el esquema sintético V45 entre dos clústeres aislados de PostgreSQL 17.11. Pasaron 17 comprobaciones de contrato y 56 de pgTAP. G33 comprobó la reversión de una transacción ficticia. El [registro G32-F06](../qa/g32-qa-implementation-approval-hold.json) mantiene pendiente la recuperación del proyecto alojado MG WEB STUDIO AUTH QA y la reversión de la migración candidata de OWNER.

| Punto que debe poder verificar el propietario | Evidencia pendiente para Q2 |
| --- | --- |
| Origen y alcance del respaldo | Identificador del proyecto QA, fecha, versión, alcance, exclusiones y referencia privada del respaldo verificable. |
| Recuperación en un destino aislado | Identificador del destino, resultado de restauración y comparación de tablas, datos, restricciones, privilegios, RLS y auditoría con el inventario de origen. Registrar diferencias y su resolución. |
| Reversión de la migración candidata | Versión exacta de la migración y de la CLI utilizada, estado previo del destino restaurado, resultado de aplicar y revertir el cambio en esa copia, y comparación final que compruebe la conservación de los datos y el historial. |

El propietario completó la revisión documental del expediente G33 y manifestó su conformidad con los criterios de Q2 recogidos en la revisión `b5b08fca3d5a`. La ejecución del ensayo de respaldo, restauración y reversión de Q2 queda pendiente de autorización. Q1 conserva su propio dictamen pendiente y G32-F04 continúa abierto.

## Referencias

- [G18 · Revocación y permisos OWNER](G18-OWNER-REVOCATION-PRECOMMIT-QA-20261207.md)
- [Supabase · Sesiones de usuario](https://supabase.com/docs/guides/auth/sessions)
- [PostgreSQL 17 · Bloqueos explícitos](https://www.postgresql.org/docs/17/explicit-locking.html)
