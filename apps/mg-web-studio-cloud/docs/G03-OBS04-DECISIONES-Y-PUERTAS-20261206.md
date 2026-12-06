# G03 / OBS-04 — Plan de resolución y límites de activación
**Revisión:** 2026-12-06. **Proyecto:** MG Web Studio Cloud / MG Digital Solutions.
**Destino:** solo rama QA; NO implementar en Supabase, main, Lovable ni producción.
**Decisión:** `NO_GO`; OBS-01 a OBS-04 permanecen `PENDING`, V67 formal `0/32`.

## Evidencia ya obtenida
1. PostgreSQL 17 desechable: outbox de dos canales, transacciones atómicas, antirreplay de leases, máximo tres reintentos simulados. Run [47541911589](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47541911589) — 14/14 PASS.
2. Dos PostgreSQL 17 desechables: volcado en fuente, detención de origen, restauración en destino, 3 incidentes y 6 avisos recuperados; duplicados suprimidos, claims anteriores rechazados. Run [47542639967](https://github.com/glovermarkou05-commits/glovermarkou05-commits.github.io/actions/runs/47542639967) — SUCCESS. El respaldo de ese run NO fue cifrado y NO acreditó PITR.
3. OBS-02: prueba local HTTPS NGINX↔backend y OBS-03: cifrado/retención en QA documentados en Issue #8. NO autorizan infraestructura real.
4. Se añadió `qa/g03-backup-aesgcm-disposable-only.cjs` en esta rama como borrador para cifrar respaldos QA mediante AES-256-GCM; **NO tiene ejecución GitHub Actions acreditada**. La creación del workflow de recuperación cifrada no se completó. NO declarar PASS de cifrado aplicado a `pg_dump`.

## Decisiones operativas actualmente resueltas como diseño (no operativas)
- Responsable principal: propietario MG Digital Solutions, coordinación de registros e incidentes.
- Suplente: **NO ASIGNADO**. Nunca reemplazar por persona ficticia; si falta respuesta, registrar `NO_BACKUP_ASSIGNED_MANUAL_INTERVENTION_REQUIRED`.
- Severidad A1/A3 ALTA; A2 MEDIA. A1 ≥5% 5xx / 5 min (≥20 solicitudes), A2 ≥10% 429 / 5 min (≥20 solicitudes), A3 ≥10 min sin telemetría y tráfico independiente confirmado.
- WhatsApp Business Platform y correo transaccional: **NO CONFIGURADOS, NO ENVIAR**. La aceptación simulada no es entrega y un lease vencido no prueba que el proveedor no haya transmitido el mensaje.
- Manejo de incidentes: confirmar fuente, registrar evento sanitizado, clasificar, deduplicar por ventana+señal, asignar responsable, buscar acuse autenticado, escalar conforme a una política *por aprobar*, conservar evidencias y cerrar con decisión humana.
- Reconocimiento humano: pendiente de mecanismo de identidad/acuse real, trazabilidad e integridad.
- Supuesta entrega: NO derivar de `SIMULATED_ACCEPTED`, `SETTLED_SIMULATED` o aceptación HTTP sin callback verificado.

## Dominio y proveedores
Consulta de solo lectura de Resend del 2026-12-06: únicamente apareció `regalado.com.ec` con estado `not_started`; **no hay dominio MG Digital Solutions validado en esa cuenta**. Está prohibido usar el dominio Regalado o Bazar Online como emisor sin una decisión y titularidad independientes. WhatsApp Business App no implica API oficial WhatsApp Business Platform. No se modificó Resend.

## Propuestas de operación (no son SLA/RPO/RTO aprobados)
- **SLA propuesto para acuse humano:** A1/A3 15 minutos y A2 60 minutos dentro del horario de cobertura que el responsable defina. Sin suplente/horarios, no es un SLA ejecutable.
- **RPO objetivo propuesto:** ≤15 min para incidentes y outbox; **RTO objetivo propuesto:** ≤60 min. Son aspiraciones sin justificación de capacidad aún; deberán acordarse y medirse con backups reales/ejercicios de fallos representativos.
- **Prueba de DR requerida:** backup cifrado autentificado fuera de dominio de fallo, rotación de claves KMS, prueba de restauración en otra zona y evaluación de snapshots + WAL/PITR. Retener evidencia de pérdida de escrituras posteriores al último respaldo; definir qué se reconcilia tras recuperación.
- **Seguridad:** acceso IAM de privilegio mínimo, auditoría de lecturas/restauraciones, separación operador/KMS, eliminación en backups según política revisada y cifrado en tránsito. Retención 30 días solo como propuesta, pendiente revisión legal.
- **Outbox:** idempotencia por proveedor, dedupe persistente y reconciliación del estado `ENVIO_DESCONOCIDO`. No reutilizar automáticamente claim expirado en canal real sin comprobar si ya se envió.

## Puertas que requieren decisión/acción humana específica
1. Designar **nombre y aceptación del suplente**, horario de atención y cadena de escalamiento.
2. Confirmar dominio de MG Digital Solutions adquirido y propiedad; después verificar DNS/identidad con Resend, sin tocar dominios ajenos.
3. Autorizar cuenta/plantillas/remitente de WhatsApp Business Platform, número corporativo y costes/consentimiento, preservando WhatsApp personal.
4. Seleccionar proveedor/región de respaldos, KMS, calendario de copias y presupuesto.
5. Aprobar política legal de conservación y objetivos RPO/RTO, obtener revisión independiente y plan de prueba controlada.
6. Autorizar por separado QA con destinatarios de prueba y comprobación de entrega/acuse; una autorización general para avanzar **NO equivale a esta**.

## Resultado
Se han eliminado ambigüedades del procedimiento y hay evidencia técnica de persistencia/restauración sintética, pero **NO están resueltas** las dependencias humanas, dominio/proveedores, KMS, entrega real, PITR ni validación independiente.
**OBS-04 PENDING / V67 0/32 formal / PR #7 DRAFT / producción NO_GO.**