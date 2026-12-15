-- Licencia de ChatbotProIA para conectar WhatsApp, Messenger e Instagram con la app de Meta de ChatbotProIA, sin
-- crear una app de Meta propia. Se activa en Ajustes → Integraciones → Licencia de ChatbotProIA.
-- Una sola fila (id = 1). Solo el servidor la lee (src/lib/licencia.ts): RLS sin políticas, nadie la ve desde el
-- navegador. Guarda la clave y la firma con la que ChatbotProIA le reenvía a este sistema los mensajes de Meta.
create table if not exists public.instalacion_licencia (
  id smallint primary key default 1 check (id = 1),
  license_key text not null,
  license_id text not null,
  install_secret text not null,
  install_url text not null,
  hub_url text not null,
  buyer_name text,
  meta_app_id text,
  whatsapp_signup boolean not null default false,
  activos_registrados text not null default '',
  activated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.instalacion_licencia enable row level security;
comment on table public.instalacion_licencia is 'Licencia de ChatbotProIA de esta instalación (conexión con Meta a través de ChatbotProIA).';
