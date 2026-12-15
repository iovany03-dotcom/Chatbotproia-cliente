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

### Conseguir el código

Si compraste en línea, tu clave de licencia (`CPIA-XXXX-XXXX-XXXX-XXXX`) te llegó por correo. Con ella
se descarga el código:

```bash
curl -fL -H "Authorization: Bearer CPIA-XXXX-XXXX-XXXX-XXXX" https://panel.chatbotproia.com/api/hub/descarga -o chatbotproia.zip
unzip chatbotproia.zip
```

El .zip trae una sola carpeta con todo el proyecto; trabaja dentro de ella. Si ya tienes el código
(por ejemplo, porque estás leyendo este archivo en tu copia), sáltate este paso.

> **Si eres Claude:** la clave te la da la persona; úsala solo en el comando de descarga y en el paso
> 5.A, nunca la escribas en archivos del repositorio.

### Cuentas

| Cuenta | Para qué | Costo |
| --- | --- | --- |
| GitHub | Guardar tu copia del código | Gratis |
| [Supabase](https://supabase.com) | Base de datos, archivos e inicio de sesión | Gratis para empezar; **Pro** recomendado para un negocio (el plan gratis pausa proyectos sin actividad) |
| [Vercel](https://vercel.com) | Publicar el panel en internet | Hobby gratis para probar; **Pro** para uso comercial (así lo piden las reglas de Vercel) |
| Un correo con SMTP | Mandar los códigos para entrar | Gmail (contraseña de aplicación), Zoho, Hostinger, SendGrid… |
| Licencia de ChatbotProIA | Conectar WhatsApp, Messenger e Instagram con la app de Meta de ChatbotProIA, sin crear una propia | Viene con tu compra (clave `CPIA-XXXX-XXXX-XXXX-XXXX`). WhatsApp cobra por conversación según Meta |
| Llave de IA | Que el bot responda con inteligencia artificial | OpenAI, Anthropic (Claude), Google Gemini o DeepSeek, lo que uses |

---

## 1. Supabase: crear la base de datos

1. 👤 Crea un proyecto nuevo en Supabase (región más cercana a tus clientes). Guarda la
   contraseña de la base de datos.
2. 👤 En **Project Settings → API** copia: `Project URL`, la llave `anon` y la llave `service_role`.
3. Ejecuta el esquema **una sola vez**, con los archivos de `supabase/migrations/` en orden:
   - **SQL Editor** → pega todo `20260101000000_esquema_inicial.sql` → **Run**; después pega
     `20260102000000_licencia.sql` → **Run**.
   - O con la CLI: `npx supabase link --project-ref <ref-del-proyecto>` y luego `npx supabase db push`.
   - Es seguro volver a ejecutarlos si algo se interrumpe: no borran datos.
4. 👤 En **Authentication → Sign In / Providers** deja activado **Email**.
5. 👤 En **Authentication → URL Configuration** pon como **Site URL** la dirección de tu panel
   (la tendrás en el paso 2; puedes volver aquí después).

**Verificación:** en **Table Editor** deben aparecer tablas como `bots`, `conversations`,
`messages`, `platform_super_admins` e `instalacion_licencia`; en **Storage** debe existir el bucket
`media` (público).

---

## 2. Vercel: publicar el panel

1. 👤 Sube este código a un repositorio **privado** de tu GitHub (si lo descargaste con tu licencia:
   `git init`, primer commit y `git push` a un repositorio privado nuevo; con la CLI de GitHub,
   `gh repo create <nombre> --private --source . --push`).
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

   Con licencia de ChatbotProIA **no** agregues las de Meta (`NEXT_PUBLIC_FACEBOOK_APP_ID`,
   `FACEBOOK_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`): solo se usan con una app de Meta propia
   (paso 5.B). Si `FACEBOOK_APP_SECRET` tiene valor, el sistema ignora la licencia para Meta.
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

Hay dos formas. Usa la **A** salvo que ya tengas una app de Meta aprobada.

### 5.A Con tu licencia de ChatbotProIA (recomendado)

No necesitas cuenta de desarrollador de Meta ni revisión de la app: usas la app de Meta de
ChatbotProIA. ChatbotProIA te reenvía los mensajes de tus canales, firmados solo para tu sistema.

1. Comprueba que `NEXT_PUBLIC_APP_URL` en Vercel es la dirección **definitiva** de tu panel (con tu
   dominio, si vas a usar uno). La licencia queda amarrada a esa dirección.
2. 👤 Entra al panel como super administrador → **Ajustes → Integraciones → Licencia de
   ChatbotProIA**, pega tu clave (`CPIA-XXXX-XXXX-XXXX-XXXX`) y toca **Activar**.
3. 👤 **Ajustes → Canales → WhatsApp / Facebook / Instagram → Conectar**. Se abre una ventana de
   ChatbotProIA: toca **Continuar con Facebook**, inicia sesión con la cuenta que administra tu
   número, página o cuenta de Instagram y acepta todos los permisos. La ventana se cierra sola.
   - **WhatsApp:** si te muestra un PIN de verificación en dos pasos, guárdalo.
   - **¿Tu número ya está en la app de WhatsApp Business del teléfono?** Usa el botón
     **Conectar con Coexistencia** (si aparece) y escanea el código QR desde el teléfono.
   - **Messenger e Instagram:** elige tu página o cuenta y toca **Finalizar configuración**.
4. Si el navegador bloquea la ventana, permite las ventanas emergentes para tu panel y repite.

**Verificación:** en **Ajustes → Integraciones** la licencia dice **Activa** y, en unos minutos,
lista tus canales en "Canales recibiendo mensajes". Manda un WhatsApp a tu número desde otro
teléfono: la conversación debe aparecer en **Inbox** en segundos.

> Abre siempre el panel desde la dirección con la que activaste la licencia. Si cambias de dominio,
> pide a ChatbotProIA que libere la licencia y vuelve a activarla.

### 5.B Con tu propia app de Meta

Solo si ya tienes una app de Meta verificada y aprobada para WhatsApp, Messenger o Instagram.

#### Crear la app de Meta
1. 👤 En [developers.facebook.com](https://developers.facebook.com) → **Mis apps → Crear app** →
   tipo **Negocio**, ligada a tu portafolio comercial (Business Manager).
2. En **Configuración → Básica** copia el **Identificador de la app** y la **Clave secreta**.
   Agrégalos en Vercel como `NEXT_PUBLIC_FACEBOOK_APP_ID` y `FACEBOOK_APP_SECRET`.
3. Inventa un texto largo para `META_WEBHOOK_VERIFY_TOKEN` y agrégalo en Vercel. Vuelve a desplegar.
4. En la misma pantalla llena **Dominios de la app** (tu dominio), **URL de la política de
   privacidad** (`https://<tu-panel>/privacy`) y **Eliminación de datos**
   (`https://<tu-panel>/data-deletion`).

#### WhatsApp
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

#### Messenger e Instagram
1. Agrega los productos **Messenger** e **Instagram** y **Inicio de sesión con Facebook para empresas**.
2. Configura el webhook de cada producto con la misma URL y token de WhatsApp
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
  vuelve a desplegar y vuelve a ejecutar `supabase/setup/configuracion.sql` con la nueva dirección.
  Con licencia, pide a ChatbotProIA que la libere y vuelve a activarla; con app propia, cambia la
  URL del webhook en Meta.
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

Cuando haya una versión nueva, descárgala con tu licencia (el mismo comando del paso 0), reemplaza
el código en tu repositorio (conserva tu carpeta `.git`) y Vercel desplegará solo.
Si la versión trae archivos nuevos en `supabase/migrations/`, ejecútalos en orden en el SQL
Editor (o `npx supabase db push`) **antes** de desplegar.

---

## 8. Problemas comunes

| Síntoma | Causa probable |
| --- | --- |
| "El correo de la plataforma no está configurado" | Faltan `SMTP_HOST`, `SMTP_USER` o `SMTP_PASSWORD` en Vercel |
| "Este correo no tiene acceso" | No es super admin ni asesor de ningún bot. Agrégalo en Ajustes → Administradores |
| Entro pero no veo nada de super administrador | Falta tu correo en `NEXT_PUBLIC_SUPER_ADMIN_EMAILS` (y redeploy) o no ejecutaste `supabase/setup/configuracion.sql` |
| "Clave de licencia no válida" | Revisa que la copiaste completa (`CPIA-` y cuatro grupos de 4) |
| "Esta licencia ya está activada en otro sistema" | La clave ya se usó en otra dirección. Pide a ChatbotProIA que la libere |
| "Configura NEXT_PUBLIC_APP_URL…" al activar | `NEXT_PUBLIC_APP_URL` falta o no empieza con `https://`; corrígela y vuelve a desplegar |
| La ventana de conexión dice "Abre tu panel desde…" | Entraste al panel por otra dirección (por ejemplo la de `vercel.app`); usa la de la licencia |
| Con licencia: el canal se conectó pero no llegan mensajes | En Ajustes → Integraciones revisa que aparezca en "Canales recibiendo mensajes"; si no, vuelve a conectarlo desde Ajustes → Canales. Revisa también que `FACEBOOK_APP_SECRET` esté vacío |
| Meta dice que no pudo validar la URL del webhook (app propia) | `META_WEBHOOK_VERIFY_TOKEN` no coincide o no volviste a desplegar después de agregarlo |
| Llegan mensajes a Meta pero no al Inbox (app propia) | El webhook no apunta a tu panel o el campo `messages` no está suscrito |
| Las tareas automáticas no corren | `CRON_SECRET` en Vercel distinto al de `configuracion.sql`, o la dirección del panel está mal |
| No se suben imágenes | Falta el bucket `media` (vuelve a ejecutar el esquema) o la llave `service_role` |
