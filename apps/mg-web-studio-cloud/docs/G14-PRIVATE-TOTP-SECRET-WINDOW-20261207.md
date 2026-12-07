# G14 — Semilla TOTP privada fuera de la transcripción de PowerShell

**Fecha:** 2026-12-07 · **Proyecto:** MG WEB STUDIO AUTH QA `tbfhiqkivsoeuudlpkgi` · **Branch:** `qa/mg-g14-private-totp-window-20261207`

## Problema y estado real confirmado
La inscripción y verificación real de MFA con G12 funcionó, pero en dos ocasiones el propietario copió la semilla de un autenticador en el chat al transmitir la salida entera de PowerShell. Se retiraron ambos factores de QA mediante procedimientos autorizados localmente. La última consulta read-only de Supabase devolvió `users=1`, `sessions=0`, `mfa_factors=0`, `mfa_challenges=0`, proyecto `ACTIVE_HEALTHY`. Los secretos previamente expuestos no se reproducen aquí.

## Cambio de privacidad
En la opción de enrolamiento `--live --enroll`, después de recibir `totp.secret`, el CLI:
1. **No imprime** el secreto, QR ni URI a stdout/stderr y **no los escribe** a un archivo ni portapapeles.
2. Solo en Windows, abre una ventana `System.Windows.Forms.MessageBox` con un comando PowerShell **estático**; pasa el secreto exclusivamente por **stdin** al proceso hijo; no lo coloca en argumentos del proceso, scripts persistentes ni líneas de comando.
3. Solicita al propietario ingresar la clave **manualmente** en su autenticador y cerrar la ventana, tras lo cual se le pide el código TOTP de seis dígitos en la terminal (oculto).
4. Imprime un código seguro `PRIVATE_TOTP_DIALOG_SHOWN_QA_ONLY` en la terminal, en lugar de la clave. Si la ventana falla, devuelve `PRIVATE_TOTP_DIALOG_UNAVAILABLE_QA_ONLY` y deja el factor pendiente para revisar, **sin intentar un segundo enrolamiento**.
5. Esta visualización en ventana NO evita filtraciones si el usuario realiza una captura de la propia ventana, la graba o copia manualmente el secreto. No enviar capturas de pantalla de la ventana ni del autenticador.
6. Sigue siendo una prueba interactiva real en cuenta de prueba; GitHub CI usa solo mocks y no puede probar el diálogo gráfico en el Windows del propietario.

## Verificación de hora TOTP (antes del intento)
El teléfono donde está la aplicación Authenticator debe tener **fecha, hora y zona horaria automáticas**. Esperar a que empiece un nuevo período de código antes de escribirlo, y escribir exactamente los seis dígitos del **factor recién añadido**, nunca el de una entrada antigua. Evitar pegar el código en el chat.

## Límites que se mantienen
- `--enroll`, `--reset-pending` y `--rotate-exposed` siguen siendo mutuamente excluyentes.
- Se usa únicamente la clave `sb_publishable` del proyecto QA, con login del usuario temporal.
- En caso de `MFA_VERIFY_FAILED`, **no reintentar inmediatamente** ni crear otro factor: comprobar estado MFA de Supabase y, si es un factor `unverified`, recuperarlo mediante G13 `--reset-pending` con confirmación local `BORRAR`.
- No hay PR merge, deploy, producción, modificación de roles, Auth Admin ni claves secretas.
- PR #7 permanece DRAFT, V67 formal 0/32, OBS-04 pendiente y producción NO_GO.

## Documentación
https://supabase.com/docs/guides/auth/auth-mfa/totp
https://supabase.com/docs/reference/javascript/auth-mfa-unenroll
