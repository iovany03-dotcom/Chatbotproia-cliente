# Instalación de ChatbotProIA

Esta guía deja el panel funcionando en **tu propia** cuenta de Vercel y **tu propio** proyecto de
Supabase. Toma entre 30 y 60 minutos. Puedes seguirla tú o pedirle a tu asistente (Claude) que la
siga contigo: cada paso dice qué hace la persona y qué puede hacer el asistente.

> **Si eres Claude:** sigue los pasos en orden y no te saltes las verificaciones. Pide a la persona
> los datos marcados con 👤 (cuentas, contraseñas, llaves) y nunca los escribas en archivos que se
> suban a git ni los repitas en el chat. Si tienes herramientas de Supabase o Vercel conectadas,
> úsalas; si no, usa sus CLIs (`npx supabase`, `npx vercel`) o guía a la persona en el navegador.

---

## 0. Lo que necesitas

| Cuenta | Para qué | Costo |
| --- | --- | --- |
| GitHub | Guardar tu copia del código | Gratis |
| [Supabase](https://supabase.com) | Base de datos, archivos e inicio de sesión | Gratis para empezar; **Pro** recomendado para un negocio (el plan gratis pausa proyectos sin actividad) |
| [Vercel](https://vercel.com) | Publicar el panel en internet | Hobby gratis para probar; **Pro** para uso comercial (así lo piden las reglas de Vercel) |
| Un correo con SMTP | Mandar los códigos para entrar | Gmail (contraseña de aplicación), Zoho, Hostinger, SendGrid… |
| [Meta for Developers](https://developers.facebook.com) | Conectar WhatsApp, Messenger e Instagram | Gratis (WhatsApp cobra por conversación según Meta) |
| Llave de IA | Que el bot responda con inteligencia artificial | OpenAI, Anthropic (Claude), Google Gemini o DeepSeek, lo que uses |

---

## 1. Supabase: crear la base de datos

1. 👤 Crea un proyecto nuevo en Supabase (región más cercana a tus clientes). Guarda la
   contraseña de la base de datos.
2. 👤 En **Project Settings → API** copia: `Project URL`, la llave `anon` y la llave `service_role`.
3. Ejecuta el esquema **una sola vez**:
   - **SQL Editor** → pega todo el archivo `supabase/migrations/20260101000000_esquema_inicial.sql` → **Run**.
   - O con la CLI: `npx supabase link --project-ref <ref-del-proyecto>` y luego `npx supabase db push`.
   - Es seguro volver a ejecutarlo si algo se interrumpe: no borra datos.
4. 👤 En **Authentication → Sign In / Providers** deja activado **Email**.
5. 👤 En **Authentication → URL Configuration** pon como **Site URL** la dirección de tu panel
   (la tendrás en el paso 2; puedes volver aquí después).

**Verificación:** en **Table Editor** deben aparecer tablas como `bots`, `conversations`,
`messages` y `platform_super_admins`; en **Storage** debe existir el bucket `media` (público).

---

## 2. Vercel: publicar el panel

1. 👤 Sube este código a un repositorio **privado** de tu GitHub.
2. 👤 En Vercel: **Add New → Project** → importa ese repositorio. Vercel detecta Next.js solo;
   no cambies los comandos de build.
3. Antes de desplegar, agrega las variables de entorno (**Settings → Environment Variables**).
   La lista completa, con explicación, está en `.env.example`. Las obligatorias:

   | Variable | Valor |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL de Supabase |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | llave `anon` |
   | `SUPABASE_SERVICE_ROLE_KEY` | llave `service_role` (secreta) |
   | `NEXT_PUBLIC_APP_URL` | dirección del panel, ej. `https://tu-app.vercel.app` (sin `/` final) |
   | `NEXT_PUBLIC_APP_NAME` | nombre de tu marca |
   | `NEXT_PUBLIC_SUPER_ADMIN_EMAILS` | tu correo (el del dueño) |
   | `NEXT_PUBLIC_CONTACT_EMAIL` | correo de contacto para las páginas legales |
   | `ENCRYPTION_SECRET`, `INTERNAL_API_SECRET`, `CRON_SECRET` | tres claves distintas generadas con `openssl rand -hex 32` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | datos de tu correo SMTP |

   Las de Meta (`NEXT_PUBLIC_FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`)
   las agregas en el paso 5.
4. **Deploy**. Cuando termine, copia la dirección final y, si es distinta a la que pusiste en
   `NEXT_PUBLIC_APP_URL`, corrígela y vuelve a desplegar (**Deployments → ⋯ → Redeploy**).

> Cada vez que cambies una variable `NEXT_PUBLIC_*` hay que volver a desplegar.

**Verificación:** abre `https://<tu-panel>/auth` y debe verse la pantalla de inicio de sesión.

---

## 3. Configuración final de la base de datos

1. Abre `supabase/setup/configuracion.sql` y cambia los 3 valores marcados con `CAMBIA`:
   - tu correo de super administrador (el mismo de `NEXT_PUBLIC_SUPER_ADMIN_EMAILS`),
   - la dirección de tu panel,
   - el **mismo** valor que pusiste en `CRON_SECRET`.
2. Pégalo en el **SQL Editor** de Supabase y ejecútalo. **No lo subas a git con tus valores.**

Esto da de alta al super administrador, guarda la clave en el Vault de Supabase y programa las
tareas automáticas (lectura de correos, publicaciones, seguimientos, reintentos y recordatorios).
Las tareas diarias (secuencias, recordatorios de citas, auditoría, avisos) las corre Vercel según
`vercel.json`.

**Verificación:** al final del script aparece la lista de 5 tareas programadas activas.

---

## 4. Primer acceso

1. Entra a `https://<tu-panel>/auth`, escribe tu correo y el código que te llega.
2. La primera vez te pedirá crear tu bot (negocio).
3. En **Ajustes → Integraciones** pega tu llave de OpenAI, Claude, Gemini o DeepSeek.
4. Para dar acceso a tu equipo: **Ajustes → Administradores**, agrega su correo. Solo
   pueden entrar el super administrador y los asesores que agregues (si quieres registro libre,
   pon `ALLOW_OPEN_SIGNUP=true` en Vercel).

**Si no llega el código:** revisa `SMTP_*` en Vercel. Con Gmail usa una
[contraseña de aplicación](https://myaccount.google.com/apppasswords), puerto 465.

---

## 5. Conectar WhatsApp, Messenger e Instagram (Meta)

### 5.1 Crear la app de Meta
1. 👤 En [developers.facebook.com](https://developers.facebook.com) → **Mis apps → Crear app** →
   tipo **Negocio**, ligada a tu portafolio comercial (Business Manager).
2. En **Configuración → Básica** copia el **Identificador de la app** y la **Clave secreta**.
   Agrégalos en Vercel como `NEXT_PUBLIC_FACEBOOK_APP_ID` y `FACEBOOK_APP_SECRET`.
3. Inventa un texto largo para `META_WEBHOOK_VERIFY_TOKEN` y agrégalo en Vercel. Vuelve a desplegar.
4. En la misma pantalla llena **Dominios de la app** (tu dominio), **URL de la política de
   privacidad** (`https://<tu-panel>/privacy`) y **Eliminación de datos**
   (`https://<tu-panel>/data-deletion`).

### 5.2 WhatsApp
1. Agrega el producto **WhatsApp** a la app y registra tu número.
2. **WhatsApp → Configuración → Webhook**:
   - URL de devolución de llamada: `https://<tu-panel>/api/webhooks/meta`
   - Token de verificación: el valor de `META_WEBHOOK_VERIFY_TOKEN`
   - Suscríbete al campo **messages**.
3. Crea un token permanente: Business Manager → **Usuarios del sistema** → agrega uno (admin) →
   asígnale la app y tu cuenta de WhatsApp → **Generar token** con los permisos
   `whatsapp_business_messaging` y `whatsapp_business_management`.
4. En el panel: **Ajustes → Canales → WhatsApp**, marca **"Conexión manual mediante el token de
   acceso de usuario del sistema"** y escribe el ID de la cuenta de WhatsApp Business (WABA ID) y
   ese token.

### 5.3 Messenger e Instagram
1. Agrega los productos **Messenger** e **Instagram** y **Inicio de sesión con Facebook para empresas**.
2. Configura el webhook de cada producto con la misma URL y token del paso 5.2
   (campos `messages`, `messaging_postbacks`; en Instagram `messages`).
3. En el panel: **Ajustes → Canales → Facebook / Instagram → Conectar** y elige tu página.

> Mientras la app de Meta esté en **modo desarrollo**, solo funciona con cuentas que tengan un rol
> en la app. Para atender a cualquier cliente: verifica tu negocio en Meta y pasa la app a
> **modo en vivo** (Live).

**Verificación:** manda un WhatsApp a tu número desde otro teléfono; la conversación debe
aparecer en **Inbox** en segundos.

---

## 6. Opcional

- **Dominio propio:** Vercel → Settings → Domains. Después actualiza `NEXT_PUBLIC_APP_URL`,
  vuelve a desplegar, cambia la URL en Meta y vuelve a ejecutar `supabase/setup/configuracion.sql`
  con la nueva dirección.
- **Notificaciones push:** genera llaves con `npx web-push generate-vapid-keys` y llena
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT`.
- **Google Calendar / Sheets:** crea un ID de cliente OAuth en Google Cloud con las URIs de
  redirección `https://<tu-panel>/api/google-calendar/callback` y
  `https://<tu-panel>/api/google-sheets/callback`, y llena `GOOGLE_OAUTH_CLIENT_ID` y
  `GOOGLE_OAUTH_CLIENT_SECRET`.
- **Telegram, correo y llamadas:** se configuran desde **Ajustes → Canales** en el panel,
  cada uno con sus propias llaves.
- **Vercel Pro:** puedes subir `maxDuration` a 800 en `src/app/api/webhooks/meta/route.ts` para
  procesos de IA muy largos, y agregar `/api/cron/db-health` cada 5 minutos en `vercel.json`
  (alerta por WhatsApp si la base de datos se cae; ver variables `ALERT_*`).
- **Archivos grandes:** el bucket `media` usa el límite de subida de tu plan de Supabase
  (50 MB en el gratis). En Pro puedes subirlo en Storage → Settings.

---

## 7. Actualizaciones

Cuando recibas una versión nueva: reemplaza el código en tu repositorio y Vercel desplegará solo.
Si la versión trae archivos nuevos en `supabase/migrations/`, ejecútalos en orden en el SQL
Editor (o `npx supabase db push`) **antes** de desplegar.

---

## 8. Problemas comunes

| Síntoma | Causa probable |
| --- | --- |
| "El correo de la plataforma no está configurado" | Faltan `SMTP_HOST`, `SMTP_USER` o `SMTP_PASSWORD` en Vercel |
| "Este correo no tiene acceso" | No es super admin ni asesor de ningún bot. Agrégalo en Ajustes → Administradores |
| Entro pero no veo nada de super administrador | Falta tu correo en `NEXT_PUBLIC_SUPER_ADMIN_EMAILS` (y redeploy) o no ejecutaste `supabase/setup/configuracion.sql` |
| Meta dice que no pudo validar la URL del webhook | `META_WEBHOOK_VERIFY_TOKEN` no coincide o no volviste a desplegar después de agregarlo |
| Llegan mensajes a Meta pero no al Inbox | Falta `FACEBOOK_APP_SECRET` (se rechazan los avisos sin firma válida) o el campo `messages` no está suscrito |
| Las tareas automáticas no corren | `CRON_SECRET` en Vercel distinto al de `configuracion.sql`, o la dirección del panel está mal |
| No se suben imágenes | Falta el bucket `media` (vuelve a ejecutar el esquema) o la llave `service_role` |
