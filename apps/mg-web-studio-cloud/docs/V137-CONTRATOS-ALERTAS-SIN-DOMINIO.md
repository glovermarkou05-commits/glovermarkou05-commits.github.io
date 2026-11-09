# V137 — Contratos y simulaciones de alertas sin dominio propio

Fecha: 2026-11-09 (Ecuador). Estado: SOLO PRUEBAS OFFLINE; PR #7 DRAFT, no fusionar, no desplegar.

## Restricciones del propietario

- No usar regalado.com.ec para MG Digital Solutions. No modificarlo en Resend.
- No usar bazaronline593.shop, reservado a Bazar Online.
- No existe aún un dominio propio de MG Digital Solutions. Resend queda reservado: sin configuración, DNS ni envíos.
- Se desean avisos por WhatsApp y correo, con pruebas sin envíos reales y protección de WhatsApp personal.
- La aplicación WhatsApp Business con passkey no equivale a tener la API emisora de Meta.
- No contratar, vincular números, mover cuentas, publicar ni incurrir en gastos sin autorización específica.

## Implementación V137

- Simulación determinista que valida un resumen V96 a través de V136.
- Para cada señal A1/A2, estado sintético separado de WHATSAPP_BUSINESS_PLATFORM y TRANSACTIONAL_EMAIL.
- Simulación de éxito, fallo transitorio y permanente, hasta tres intentos por canal. Sin reintentos programados.
- Rechazo de escenarios con datos personales, tokens, canales inesperados o intentos excesivos.
- A3 solo es un escenario sintético: diez minutos sin telemetría Y afirmación de tráfico independiente; no comprueba tráfico real.
- Siempre: sendsPerformed=0, providerConnected=false, liveDeliveryConfirmed=false, durableOutbox=false, deduplicationReady=false, retriesScheduled=false.
- SIMULATED_ACCEPTED no demuestra aceptación de Meta/Resend ni entrega a un destinatario.

## Preparación de Meta WhatsApp Business Platform

- Verificar en Meta la elegibilidad del número empresarial y el mecanismo de coexistencia con la app Business antes de cualquier registro, migración o desconexión.
- No eliminar la cuenta ni compartir códigos OTP, PIN, QR, números o tokens.
- Pendientes: identidad empresarial, número emisor autorizado, plantillas aprobadas, consentimiento, costes y límites, destinatarios y secretos privados de backend.
- La integración final requerirá API oficial, verificación de webhooks, control de acceso y evidencia de entrega; no existe cliente de API operativo en V137.

## Correo transaccional

- Solo tras comprar un dominio propio de MG Digital Solutions y autorizarlo: verificar propiedad, DNS SPF/DKIM/DMARC según proveedor, remitente, destinatarios y pruebas QA.
- No usar dominios de otras marcas.

## Pendientes OBS-04

Proveedores y gastos aprobados, destinatarios verificados, outbox durable, deduplicación e idempotencia, reintentos reales, prueba de entrega y acuse independientes, fuente de tráfico real A3, suplente y escalamiento, revisión de privacidad y dictamen independiente.

V67 formal 0/32 PASS, OBS-04 PENDING, PR #7 DRAFT, producción NO_GO.
