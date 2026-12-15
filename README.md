# ChatbotProIA

Panel para atender clientes por WhatsApp, Messenger, Instagram, Telegram, correo y llamadas, con
flujos visuales, respuestas con IA (OpenAI, Claude, Gemini o DeepSeek), bandeja de entrada en
vivo, agenda de citas, cotizaciones, difusiones, secuencias de seguimiento e integraciones
(Google Calendar y Sheets, PrestaShop, Skydropx).

Se instala en tu propia cuenta de **Vercel** y tu propio proyecto de **Supabase**: tus datos y
los de tus clientes se quedan en tus cuentas. WhatsApp, Messenger e Instagram se conectan con tu
**licencia de ChatbotProIA** (usa la app de Meta de ChatbotProIA) o con una app de Meta propia.

## Instalar

Sigue **[INSTALL.md](INSTALL.md)**. Si usas Claude Code, basta con pedirle: *"instala este proyecto
siguiendo INSTALL.md"*.

## Correr en tu computadora

Requiere Node.js 20 o superior.

```bash
npm install
cp .env.example .env.local   # llena los valores
npm run dev
```

## Estructura

| Ruta | Contenido |
| --- | --- |
| `src/app/` | Páginas del panel y rutas de API (`src/app/api/`) |
| `src/app/api/webhooks/meta/` | Recepción de mensajes de WhatsApp, Messenger e Instagram |
| `src/lib/licencia.ts`, `src/app/api/licencia/` | Licencia de ChatbotProIA: conexión con Meta a través de ChatbotProIA |
| `src/app/api/cron/` | Tareas programadas |
| `src/lib/flowEngine.ts` | Motor de flujos del servidor (conversaciones reales) |
| `src/lib/store.ts` | Estado del panel y motor del simulador (debe mantenerse igual a `flowEngine.ts`) |
| `src/lib/aiProviders.ts` | Capa común para los proveedores de IA |
| `supabase/migrations/` | Esquema de la base de datos |
| `supabase/setup/configuracion.sql` | Configuración propia de cada instalación (super admin y tareas programadas) |

## Seguridad

- Nunca subas `.env.local` ni `supabase/setup/configuracion.sql` con tus valores reales.
- La llave `service_role` de Supabase y las claves `*_SECRET` solo van en las variables de entorno
  de Vercel.
