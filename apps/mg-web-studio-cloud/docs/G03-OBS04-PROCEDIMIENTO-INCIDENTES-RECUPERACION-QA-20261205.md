# MG Web Studio — G03 / OBS-04: procedimiento operativo de incidentes (QA, borrador)
**Fecha:** 2026-12-05 · **Clasificación:** `DRAFT_FOR_REVIEW` · **Producción:** `NO_GO`

## 1. Alcance y estado real
Este documento consolida el diseño OBS-04; **NO está desplegado, NO hay alertas ni acuses reales**.
La persona propietaria de MG Digital Solutions asumió la coordinación operativa. **El suplente continúa SIN DESIGNAR.** No asignar automáticamente a ninguna persona ni simular su aprobación.

Módulos existentes de prueba: V96 (recuentos efímeros), V136 (vista previa de dos canales), V137 (fallos/reintentos simulados), G03 (QA offline de incidentes), G03 PG17 (outbox sintético). Se ha probado PostgreSQL 17 temporal, no Supabase ni un almacenamiento autorizado.

## 2. Detección y severidad — umbrales aprobados solo como diseño
| Alerta | Condición | Gravedad | Situación |
| --- | --- | --- | --- |
| A1 | HTTP 5xx ≥5% en ventana 5 min, mínimo 20 solicitudes | ALTA | Observación de laboratorio |
| A2 | HTTP 429 ≥10% en ventana 5 min, mínimo 20 solicitudes | MEDIA | Observación de laboratorio |
| A3 | ≥10 min sin telemetría **y** tráfico real confirmado por fuente independiente | ALTA | NO OPERATIVA; solo simulación |

La fuente V96 es local al proceso y puede subcontar errores; no usarla como única evidencia de una incidencia de ingreso real. Correlación de proxy/backend y telemetría independiente **pendientes** en infraestructura definitiva.

## 3. Procedimiento propuesto para el responsable (NO automatizado)
1. **Detectar:** comprobar la señal con fuentes de entrada y backend autorizadas. Antes de abrir incidente real, verificar integridad y ventanas; no confiar en cabeceras o identidades proporcionadas por clientes.
2. **Registrar:** asignar un identificador generado por el servidor y un estado inicial `PENDIENTE_DE_REVISION`, con código, severidad, hora, origen técnico y evidencia **sanitizada**, sin contraseñas, tokens, IP, rutas privadas, nombre, correo ni contenido comercial.
3. **Clasificar:** A1/A3 ALTA; A2 MEDIA. No silenciar una ausencia de datos: A3 exige tráfico independiente y reloj confiable.
4. **Notificar:** únicamente después de configurar y autorizar canales. Antes de eso, `NOT_CONFIGURED_NOT_SENT`, nunca `DELIVERED`.
5. **Reconocer:** exigir identidad autorizada verificable, sello de tiempo, ID del incidente y recibo auditable; el `SIMULATED_ACK` de QA **NO** es reconocimiento de una persona.
6. **Investigar y recuperar:** aplicar cambios operativos solo en entorno autorizado, conservar evidencia de antes/después, registrar revisión y cierre con decisión humana.
7. **Escalar:** si el responsable no está disponible, el estado correcto ahora es `NO_BACKUP_ASSIGNED_MANUAL_INTERVENTION_REQUIRED`. No inventar suplente, SLA o envío de emergencia.

**Por acordar antes de activar:** nombre y consentimiento del suplente; horario de cobertura; tiempo máximo de acuse por severidad; tiempos de escalamiento; destinatarios y legitimidad/privacidad; prueba de caída de ambos proveedores y canal alternativo de contingencia.

## 4. Doble canal, cola y deduplicación
- WhatsApp Business Platform y correo transaccional siguen **SIN CONFIGURAR/SIN ENVÍOS**. No reutilizar el número personal ni los dominios de Bazar Online o Regalado.
- Un incidente debe tener clave única de ventana+señal y hasta dos filas de aviso, una por canal. Separar: `EN_COLA`, `EN_PROCESO`, `ACEPTADO_POR_PROVEEDOR`, `ENTREGADO`, `ACUSADO_POR_PERSONA`, `FALLO_TERMINAL`.
- El laboratorio usa exclusivamente estados `*_SIMULATED`. No mapear `SIMULATED_ACCEPTED` a aceptación/entrega real.
- En el futuro se requerirá mecanismo duradero, exclusión de trabajadores, idempotencia por proveedor, límite de reintentos, prueba de recepción y **reconciliación cuando no se sepa si se envió**.
- Una concesión de trabajo vencida no garantiza que el mensaje NO haya salido: no reintentar una operación real sin idempotencia de proveedor o reconciliación segura. Ninguna prueba del laboratorio demuestra entrega exactamente una vez.

## 5. Respaldo, restauración y pérdida del servidor
**Solo QA (dos PostgreSQL 17 sintéticos):** respaldar el esquema de incidentes con `pg_dump -Fc`, comprobar SHA-256, impedir restauración con checksum incorrecto, detener el servidor origen, restaurar en otro con `pg_restore --single-transaction --no-owner --no-acl`, recrear exclusivamente el rol mínimo de ensayo y revisar restricciones, recuentos, claves y estados.

**Criterios de aceptación del ensayo QA:**
- Los datos lógicos coinciden con el respaldo, sin perder registros; 3 incidentes y 6 filas sintéticas.
- Un evento duplicado tras restaurar no crea nuevas filas.
- Un aviso previamente `ACCEPTED_SIMULATED` no vuelve a encolarse; una concesión antigua no puede confirmar otra.
- No se envía ningún WhatsApp o correo, no hay acceso a Supabase, main ni producción.
- Se valida `DELETE` denegado al rol limitado.

**Limitaciones y acciones pendientes:** el volcado del ensayo es sintético y **NO cifra el backup**; su integridad SHA-256 no sustituye autenticidad, firma ni protección frente a actor con acceso al dump+hash. Para producción: seleccionar almacenamiento, KMS/vault y rotación, copias cifradas fuera del dominio de fallo, roles y audit logs, pruebas de recuperación periódicas, recuperación puntual (PITR), respaldos y borrado por política legal revisada, RPO/RTO medidos, retención de 30 días solo después de aprobación, controles de acceso, continuidad operativa y revisión independiente.

## 6. Aprobaciones para activar OBS-04
Sin aprobaciones explícitas de responsable/suplente, proveedores, dominio de MG Digital Solutions, número corporativo/consentimiento, costos, usuarios de prueba y política de protección de datos, **NO activar envíos ni persistencia comercial**. No fusionar PR #7 ni modificar main/Supabase/Lovable/producción.

**Estado inalterado:** OBS-01/02/03/04 `PENDING`, V67 formal **0/32**, PR #7 `DRAFT`, producción **NO_GO**.
