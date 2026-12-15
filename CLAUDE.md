# ChatbotProIA

- Si te piden instalar, desplegar o configurar este proyecto, sigue `INSTALL.md` paso a paso,
  incluidas sus verificaciones.
- Responde en el idioma de la persona (normalmente español).
- Nunca escribas llaves, contraseñas ni tokens en archivos que se suban a git ni los repitas en el
  chat; van en las variables de entorno de Vercel o en el SQL Editor de Supabase.
- Comprobación de tipos: `npx tsc --noEmit -p .`
- Cambios al esquema de base de datos: crea un archivo nuevo en `supabase/migrations/`; no edites
  la migración inicial.
