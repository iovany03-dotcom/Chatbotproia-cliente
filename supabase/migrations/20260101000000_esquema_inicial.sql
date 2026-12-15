-- ChatbotProIA · esquema inicial de base de datos
-- Ejecuta este archivo una sola vez en un proyecto nuevo de Supabase
-- (SQL Editor, `supabase db push` o la herramienta apply_migration).
-- Es seguro volver a ejecutarlo: no borra datos.

create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create or replace function pg_temp.intentar(sql text) returns void language plpgsql as $f$
begin
  execute sql;
exception when duplicate_object or duplicate_table or invalid_table_definition then
  null;
end $f$;


-- 1. Tablas

create table if not exists public.bots (
  id uuid default gen_random_uuid() not null,
  business_account_id uuid,
  name text not null,
  description text,
  avatar_url text,
  status text default 'draft'::text,
  ai_enabled boolean default false,
  ai_system_prompt text,
  ai_temperature numeric(3,2) default 0.7,
  ai_max_tokens integer default 500,
  session_timeout_minutes integer default 1440,
  session_expired_message text default 'Tu sesión ha expirado. ¡Hola de nuevo!'::text,
  welcome_message text,
  active_channel_ids uuid[] default '{}'::uuid[],
  published_flow_version integer default 0,
  settings jsonb default '{}'::jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.channels (
  id uuid default gen_random_uuid() not null,
  business_account_id uuid,
  type text not null,
  name text not null,
  status text default 'active'::text,
  access_token_encrypted text,
  refresh_token_encrypted text,
  page_id text,
  phone_number_id text,
  waba_id text,
  bot_token_encrypted text,
  webhook_verify_token text,
  config jsonb default '{}'::jsonb,
  error_message text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  credentials jsonb default '{}'::jsonb,
  bot_id uuid
);

create table if not exists public.contacts (
  id uuid default gen_random_uuid() not null,
  business_account_id uuid,
  whatsapp_id text,
  facebook_psid text,
  instagram_id text,
  telegram_id text,
  email text,
  phone text,
  first_name text,
  last_name text,
  avatar_url text,
  language text default 'es'::text,
  timezone text default 'America/Mexico_City'::text,
  tags text[] default '{}'::text[],
  custom_variables jsonb default '{}'::jsonb,
  source_channel text,
  is_blocked boolean default false,
  last_interaction_at timestamp with time zone,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  variables jsonb default '{}'::jsonb,
  bot_id uuid
);

create table if not exists public.conversations (
  id uuid default gen_random_uuid() not null,
  business_account_id uuid,
  contact_id uuid not null,
  channel_id uuid,
  bot_id uuid,
  assigned_agent_id uuid,
  status text default 'open'::text,
  current_node_id text,
  flow_version integer,
  session_data jsonb default '{}'::jsonb,
  session_expires_at timestamp with time zone,
  unread_count integer default 0,
  last_message_at timestamp with time zone default now(),
  last_message_preview text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  pending_response_at timestamp with time zone,
  assigned_admin_id text,
  retry_pending_at timestamp with time zone,
  followup_next_at timestamp with time zone,
  followup_step integer default 0 not null,
  assigned_admin_ids jsonb default '[]'::jsonb not null
);

create table if not exists public.messages (
  id uuid default gen_random_uuid() not null,
  conversation_id uuid not null,
  business_account_id uuid,
  direction text,
  sender_type text,
  sender_id uuid,
  type text default 'text'::text,
  content text not null,
  status text default 'sent'::text,
  external_id text,
  error_message text,
  node_id text,
  is_internal_note boolean default false,
  created_at timestamp with time zone default now(),
  sender character varying(50),
  attachments jsonb,
  buttons jsonb,
  payload jsonb default '{}'::jsonb not null,
  bot_id uuid,
  subject text,
  html_body text
);

create table if not exists public.account_subscriptions (
  bot_id uuid not null,
  plan_id text default 'start'::text not null,
  grandfathered boolean default false not null,
  status text default 'pending'::text not null,
  current_period_start timestamp with time zone,
  current_period_end timestamp with time zone,
  cancel_at_period_end boolean default false not null,
  stripe_customer_id text,
  stripe_subscription_id text,
  stripe_price_id text,
  notes text,
  updated_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.admin_action_claims (
  key text not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.ai_usage_log (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  provider text not null,
  model text,
  input_tokens integer,
  output_tokens integer,
  source text default 'flow'::text not null,
  created_at timestamp with time zone default now() not null,
  cache_read_tokens integer,
  cache_write_tokens integer,
  tool_rounds integer,
  tools_used text[],
  conversation_id uuid,
  image_count integer
);

create table if not exists public.assistant_goals (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  conversation_id uuid not null,
  goal text not null,
  context text,
  status text default 'active'::text not null,
  max_turns integer default 8 not null,
  turns_used integer default 0 not null,
  created_by text,
  result text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  finished_at timestamp with time zone
);

create table if not exists public.billing_config (
  key text not null,
  value jsonb default '{}'::jsonb not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.bookings (
  id uuid default gen_random_uuid() not null,
  bot_id uuid,
  event_type_id text not null,
  event_type_name text,
  contact_id uuid,
  contact_name text,
  contact_phone text,
  start_time timestamp with time zone not null,
  duration_minutes integer default 30,
  calendar_connection_id uuid,
  calendar_event_id text,
  status text default 'confirmed'::text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  reminders_sent jsonb default '[]'::jsonb not null
);

create table if not exists public.bot_admin_identities (
  bot_id uuid not null,
  user_id text,
  email text
);

create table if not exists public.bot_error_log (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  conversation_id uuid,
  source text not null,
  category text default 'general'::text not null,
  node_name text,
  error_message text not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.bot_mirrors (
  id uuid default gen_random_uuid() not null,
  master_bot_id uuid not null,
  mirror_bot_id uuid not null,
  enabled boolean default true not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.broadcasts (
  id uuid default gen_random_uuid() not null,
  business_account_id uuid not null,
  channel_id uuid not null,
  name text not null,
  status text default 'draft'::text,
  message_content jsonb not null,
  target_tags text[] default '{}'::text[],
  target_contact_ids uuid[] default '{}'::uuid[],
  scheduled_at timestamp with time zone,
  started_at timestamp with time zone,
  completed_at timestamp with time zone,
  total_recipients integer default 0,
  sent_count integer default 0,
  delivered_count integer default 0,
  read_count integer default 0,
  failed_count integer default 0,
  replied_count integer default 0,
  created_by uuid,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.broadcast_recipients (
  id uuid default gen_random_uuid() not null,
  broadcast_id uuid not null,
  contact_id uuid not null,
  status text default 'pending'::text,
  external_message_id text,
  error_message text,
  sent_at timestamp with time zone,
  delivered_at timestamp with time zone,
  read_at timestamp with time zone,
  replied_at timestamp with time zone
);

create table if not exists public.calls (
  id uuid default gen_random_uuid() not null,
  bot_id uuid,
  channel_id uuid,
  contact_id uuid,
  direction text not null,
  from_number text,
  to_number text,
  status text default 'initiated'::text not null,
  twilio_call_sid text,
  twilio_parent_call_sid text,
  answered_by_admin_id text,
  recording_sid text,
  recording_url text,
  recording_duration_seconds integer,
  duration_seconds integer,
  started_at timestamp with time zone default timezone('utc'::text, now()) not null,
  answered_at timestamp with time zone,
  ended_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.conversation_drafts (
  conversation_id uuid not null,
  bot_id uuid not null,
  channel text default 'chat'::text not null,
  subject text,
  body text default ''::text not null,
  attachments jsonb default '[]'::jsonb not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.cufs (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  key text not null,
  type text default 'text'::text not null,
  description text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.flows (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  nodes jsonb default '[]'::jsonb not null,
  edges jsonb default '[]'::jsonb not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.google_calendar_connections (
  id uuid default gen_random_uuid() not null,
  bot_id uuid,
  email text,
  calendar_id text default 'primary'::text,
  access_token text,
  refresh_token text,
  expires_at timestamp with time zone,
  connected_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.google_sheets_connections (
  id uuid default gen_random_uuid() not null,
  bot_id uuid,
  email text,
  access_token text,
  refresh_token text,
  expires_at timestamp with time zone,
  connected_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.image_proposals (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  conversation_id uuid,
  contact_id uuid,
  source_image_url text,
  instructions text default ''::text not null,
  image_url text,
  status text default 'draft'::text not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.mcp_idempotency (
  key text not null,
  bot_id uuid not null,
  tool text not null,
  response jsonb,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.media_folders (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  name text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.media_items (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  folder_id uuid,
  name text,
  description text default ''::text not null,
  url text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  send_once_smart boolean default false not null,
  file_type text default 'image'::text not null,
  security_rules jsonb,
  document_kind text
);

create table if not exists public.message_sequences (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  name text not null,
  active boolean default true not null,
  trigger_type text default 'tag'::text not null,
  trigger_tag text,
  steps jsonb default '[]'::jsonb not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.sequence_enrollments (
  id uuid default gen_random_uuid() not null,
  sequence_id uuid not null,
  bot_id uuid not null,
  contact_id uuid not null,
  conversation_id uuid,
  current_step integer default 0 not null,
  next_send_at timestamp with time zone,
  status text default 'active'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.push_subscriptions (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  admin_id text not null,
  endpoint text not null,
  subscription jsonb not null,
  created_at timestamp with time zone default now()
);

create table if not exists public.quote_audits (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  conversation_id uuid,
  quote_id uuid not null,
  status text default 'pendiente'::text not null,
  previous_status text,
  quote_updated_at timestamp with time zone,
  last_audited_at timestamp with time zone,
  audited_quote_version integer,
  audited_client_message_at timestamp with time zone,
  missing_products jsonb default '[]'::jsonb not null,
  pending_info jsonb default '[]'::jsonb not null,
  errors_found jsonb default '[]'::jsonb not null,
  analysis text,
  next_action text,
  block_reason text,
  event_date date,
  event_time text,
  event_address text,
  arrangements integer,
  attempts integer default 0 not null,
  last_error text,
  history jsonb default '[]'::jsonb not null,
  proposal_ids jsonb default '[]'::jsonb not null,
  review_request_ids jsonb default '[]'::jsonb not null,
  lock_token text,
  locked_until timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.quote_review_requests (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  quote_id uuid,
  conversation_id uuid,
  kind text not null,
  proposal_id uuid,
  recipient_name text,
  recipient_phone text,
  quote_version integer,
  total numeric,
  tentative_total numeric,
  with_send_button boolean,
  status text default 'sending'::text not null,
  wamid text,
  error text,
  requested_by text,
  idempotency_key text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.quote_send_log (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  conversation_id uuid,
  kind text not null,
  sent_by text,
  sent_by_email text,
  via text,
  recipient text,
  total numeric,
  currency text,
  quote_id uuid,
  file_name text,
  file_url text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.quoter_product_proposals (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  conversation_id uuid,
  draft_id uuid,
  name text not null,
  unit text,
  category text,
  description text,
  hints text,
  image_url text,
  supplier_url text,
  cost_price numeric,
  sale_price numeric not null,
  quantity numeric default 1 not null,
  replaces_not_found text,
  admin_name text,
  admin_phone text,
  status text default 'pending'::text not null,
  correction_note text,
  result_note text,
  created_by text,
  approved_by text,
  approved_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  usage_type text,
  approved_draft_version integer
);

create table if not exists public.quoter_quotes (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  conversation_id uuid,
  contact_id uuid,
  currency text default '$'::text not null,
  total numeric default 0 not null,
  items jsonb default '[]'::jsonb not null,
  not_found jsonb default '[]'::jsonb not null,
  note text,
  created_at timestamp with time zone default now() not null,
  is_test boolean default false not null,
  tested_by text,
  status text default 'sent'::text not null,
  image_url text,
  chat_history jsonb default '[]'::jsonb not null,
  updated_at timestamp with time zone default now() not null,
  image_urls jsonb,
  locked_by text,
  locked_at timestamp with time zone,
  sent_by text,
  sent_at timestamp with time zone,
  version integer default 1 not null
);

create table if not exists public.settings_activity_log (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  admin_name text,
  admin_email text,
  field_path text not null,
  old_value boolean,
  new_value boolean,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.short_links (
  id uuid default gen_random_uuid() not null,
  slug text not null,
  target_url text not null,
  bot_id uuid,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.social_posts (
  id uuid default gen_random_uuid() not null,
  bot_id uuid not null,
  platforms text[] default '{}'::text[] not null,
  caption text default ''::text not null,
  media jsonb default '[]'::jsonb not null,
  status text default 'draft'::text not null,
  scheduled_at timestamp with time zone,
  published_at timestamp with time zone,
  results jsonb default '{}'::jsonb not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.platform_super_admins (
  email text primary key check (email = lower(btrim(email))),
  created_at timestamp with time zone not null default now()
);

-- 2. Llaves, restricciones e índices

select pg_temp.intentar($c$alter table public.account_subscriptions add constraint account_subscriptions_pkey PRIMARY KEY (bot_id)$c$);
select pg_temp.intentar($c$alter table public.admin_action_claims add constraint admin_action_claims_pkey PRIMARY KEY (key)$c$);
select pg_temp.intentar($c$alter table public.ai_usage_log add constraint ai_usage_log_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.assistant_goals add constraint assistant_goals_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.billing_config add constraint billing_config_pkey PRIMARY KEY (key)$c$);
select pg_temp.intentar($c$alter table public.bookings add constraint bookings_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.bot_error_log add constraint bot_error_log_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.bot_mirrors add constraint bot_mirrors_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.bots add constraint bots_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.broadcast_recipients add constraint broadcast_recipients_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.broadcasts add constraint broadcasts_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.calls add constraint calls_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.channels add constraint channels_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.contacts add constraint contacts_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.conversation_drafts add constraint conversation_drafts_pkey PRIMARY KEY (conversation_id)$c$);
select pg_temp.intentar($c$alter table public.conversations add constraint conversations_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.cufs add constraint cufs_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.flows add constraint flows_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.google_calendar_connections add constraint google_calendar_connections_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.google_sheets_connections add constraint google_sheets_connections_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.image_proposals add constraint image_proposals_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.mcp_idempotency add constraint mcp_idempotency_pkey PRIMARY KEY (key)$c$);
select pg_temp.intentar($c$alter table public.media_folders add constraint media_folders_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.media_items add constraint media_items_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.message_sequences add constraint message_sequences_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.messages add constraint messages_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.push_subscriptions add constraint push_subscriptions_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.quote_audits add constraint quote_audits_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.quote_review_requests add constraint quote_review_requests_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.quote_send_log add constraint quote_send_log_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.quoter_product_proposals add constraint quoter_product_proposals_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.quoter_quotes add constraint quoter_quotes_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.sequence_enrollments add constraint sequence_enrollments_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.settings_activity_log add constraint settings_activity_log_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.short_links add constraint short_links_pkey PRIMARY KEY (id)$c$);
select pg_temp.intentar($c$alter table public.social_posts add constraint social_posts_pkey PRIMARY KEY (id)$c$);

select pg_temp.intentar($c$alter table public.bot_mirrors add constraint bot_mirrors_master_mirror_unique UNIQUE (master_bot_id, mirror_bot_id)$c$);
select pg_temp.intentar($c$alter table public.channels add constraint channels_business_account_id_type_key UNIQUE (business_account_id, type)$c$);
select pg_temp.intentar($c$alter table public.cufs add constraint cufs_bot_id_key_key UNIQUE (bot_id, key)$c$);
select pg_temp.intentar($c$alter table public.google_calendar_connections add constraint google_calendar_connections_bot_email_key UNIQUE (bot_id, email)$c$);
select pg_temp.intentar($c$alter table public.google_sheets_connections add constraint google_sheets_connections_bot_id_email_key UNIQUE (bot_id, email)$c$);
select pg_temp.intentar($c$alter table public.push_subscriptions add constraint push_subscriptions_admin_id_endpoint_key UNIQUE (admin_id, endpoint)$c$);
select pg_temp.intentar($c$alter table public.quote_audits add constraint quote_audits_quote_id_key UNIQUE (quote_id)$c$);
select pg_temp.intentar($c$alter table public.quote_review_requests add constraint quote_review_requests_idempotency_key_key UNIQUE (idempotency_key)$c$);
select pg_temp.intentar($c$alter table public.sequence_enrollments add constraint sequence_enrollments_sequence_id_contact_id_key UNIQUE (sequence_id, contact_id)$c$);
select pg_temp.intentar($c$alter table public.short_links add constraint short_links_slug_key UNIQUE (slug)$c$);
select pg_temp.intentar($c$alter table public.ai_usage_log add constraint ai_usage_log_source_check CHECK ((source = ANY (ARRAY['flow'::text, 'simulator'::text, 'auditor'::text])))$c$);
select pg_temp.intentar($c$alter table public.bot_mirrors add constraint bot_mirrors_not_self CHECK ((master_bot_id <> mirror_bot_id))$c$);
select pg_temp.intentar($c$alter table public.bots add constraint bots_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'paused'::text, 'archived'::text])))$c$);
select pg_temp.intentar($c$alter table public.broadcast_recipients add constraint broadcast_recipients_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'delivered'::text, 'read'::text, 'failed'::text, 'replied'::text])))$c$);
select pg_temp.intentar($c$alter table public.broadcasts add constraint broadcasts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'scheduled'::text, 'running'::text, 'completed'::text, 'failed'::text, 'cancelled'::text])))$c$);
select pg_temp.intentar($c$alter table public.calls add constraint calls_direction_check CHECK ((direction = ANY (ARRAY['inbound'::text, 'outbound'::text])))$c$);
select pg_temp.intentar($c$alter table public.channels add constraint channels_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'error'::text, 'pending'::text])))$c$);
select pg_temp.intentar($c$alter table public.channels add constraint channels_type_check CHECK ((type = ANY (ARRAY['whatsapp'::text, 'facebook'::text, 'instagram'::text, 'telegram'::text, 'viber'::text, 'webchat'::text, 'google_business'::text, 'email'::text, 'voice'::text])))$c$);
select pg_temp.intentar($c$alter table public.conversation_drafts add constraint conversation_drafts_channel_check CHECK ((channel = ANY (ARRAY['chat'::text, 'email'::text])))$c$);
select pg_temp.intentar($c$alter table public.conversations add constraint conversations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'waiting'::text, 'resolved'::text, 'bot'::text])))$c$);
select pg_temp.intentar($c$alter table public.cufs add constraint cufs_type_check CHECK ((type = ANY (ARRAY['text'::text, 'number'::text, 'date'::text, 'boolean'::text])))$c$);
select pg_temp.intentar($c$alter table public.media_items add constraint media_items_file_type_check CHECK ((file_type = ANY (ARRAY['image'::text, 'document'::text, 'video'::text])))$c$);
select pg_temp.intentar($c$alter table public.message_sequences add constraint message_sequences_trigger_type_check CHECK ((trigger_type = ANY (ARRAY['tag'::text, 'action'::text])))$c$);
select pg_temp.intentar($c$alter table public.messages add constraint messages_direction_check CHECK ((direction = ANY (ARRAY['inbound'::text, 'outbound'::text])))$c$);
select pg_temp.intentar($c$alter table public.messages add constraint messages_sender_type_check CHECK ((sender_type = ANY (ARRAY['contact'::text, 'bot'::text, 'agent'::text, 'system'::text])))$c$);
select pg_temp.intentar($c$alter table public.messages add constraint messages_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'delivered'::text, 'read'::text, 'failed'::text])))$c$);
select pg_temp.intentar($c$alter table public.messages add constraint messages_type_check CHECK ((type = ANY (ARRAY['text'::text, 'image'::text, 'video'::text, 'audio'::text, 'document'::text, 'location'::text, 'template'::text, 'interactive'::text, 'system'::text])))$c$);
select pg_temp.intentar($c$alter table public.quote_audits add constraint quote_audits_status_check CHECK ((status = ANY (ARRAY['pendiente'::text, 'en_proceso'::text, 'auditada'::text, 'producto_faltante'::text, 'esperando_aprobacion'::text, 'correccion_solicitada'::text, 'esperando_informacion'::text, 'lista_para_revision'::text, 'revision_enviada'::text, 'resuelta'::text, 'descartada'::text, 'bloqueada'::text])))$c$);
select pg_temp.intentar($c$alter table public.quote_review_requests add constraint quote_review_requests_kind_check CHECK ((kind = ANY (ARRAY['revision'::text, 'producto'::text])))$c$);
select pg_temp.intentar($c$alter table public.quote_review_requests add constraint quote_review_requests_status_check CHECK ((status = ANY (ARRAY['sending'::text, 'sent'::text, 'template'::text, 'failed'::text])))$c$);
select pg_temp.intentar($c$alter table public.quoter_product_proposals add constraint quoter_product_proposals_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'correcting'::text, 'approving'::text, 'approved'::text, 'rejected'::text])))$c$);
select pg_temp.intentar($c$alter table public.quoter_product_proposals add constraint quoter_product_proposals_usage_type_check CHECK ((usage_type = ANY (ARRAY['reutilizable'::text, 'desechable'::text])))$c$);
select pg_temp.intentar($c$alter table public.sequence_enrollments add constraint sequence_enrollments_status_check CHECK ((status = ANY (ARRAY['active'::text, 'completed'::text, 'cancelled'::text])))$c$);

select pg_temp.intentar($c$alter table public.account_subscriptions add constraint account_subscriptions_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.ai_usage_log add constraint ai_usage_log_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.bookings add constraint bookings_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.bot_admin_identities add constraint bot_admin_identities_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.bot_error_log add constraint bot_error_log_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.bot_error_log add constraint bot_error_log_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.bot_mirrors add constraint bot_mirrors_master_bot_id_fkey FOREIGN KEY (master_bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.bot_mirrors add constraint bot_mirrors_mirror_bot_id_fkey FOREIGN KEY (mirror_bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.broadcast_recipients add constraint broadcast_recipients_broadcast_id_fkey FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.broadcast_recipients add constraint broadcast_recipients_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.broadcasts add constraint broadcasts_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.calls add constraint calls_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.calls add constraint calls_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.calls add constraint calls_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.contacts add constraint contacts_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.conversation_drafts add constraint conversation_drafts_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.conversation_drafts add constraint conversation_drafts_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.conversations add constraint conversations_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.conversations add constraint conversations_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.conversations add constraint conversations_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.cufs add constraint cufs_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.flows add constraint flows_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.google_calendar_connections add constraint google_calendar_connections_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.google_sheets_connections add constraint google_sheets_connections_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.mcp_idempotency add constraint mcp_idempotency_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.media_folders add constraint media_folders_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.media_items add constraint media_items_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.media_items add constraint media_items_folder_id_fkey FOREIGN KEY (folder_id) REFERENCES media_folders(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.message_sequences add constraint message_sequences_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.messages add constraint messages_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id)$c$);
select pg_temp.intentar($c$alter table public.messages add constraint messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.quote_audits add constraint quote_audits_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.quote_audits add constraint quote_audits_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.quote_review_requests add constraint quote_review_requests_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.quote_review_requests add constraint quote_review_requests_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.quote_send_log add constraint quote_send_log_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.quote_send_log add constraint quote_send_log_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.quoter_product_proposals add constraint quoter_product_proposals_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.quoter_product_proposals add constraint quoter_product_proposals_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.quoter_quotes add constraint quoter_quotes_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.quoter_quotes add constraint quoter_quotes_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.quoter_quotes add constraint quoter_quotes_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.sequence_enrollments add constraint sequence_enrollments_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.sequence_enrollments add constraint sequence_enrollments_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.sequence_enrollments add constraint sequence_enrollments_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL$c$);
select pg_temp.intentar($c$alter table public.sequence_enrollments add constraint sequence_enrollments_sequence_id_fkey FOREIGN KEY (sequence_id) REFERENCES message_sequences(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.settings_activity_log add constraint settings_activity_log_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.short_links add constraint short_links_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);
select pg_temp.intentar($c$alter table public.social_posts add constraint social_posts_bot_id_fkey FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE$c$);

CREATE INDEX IF NOT EXISTS account_subscriptions_customer_idx ON public.account_subscriptions USING btree (stripe_customer_id);
CREATE INDEX IF NOT EXISTS account_subscriptions_period_end_idx ON public.account_subscriptions USING btree (current_period_end);
CREATE INDEX IF NOT EXISTS idx_ai_usage_log_bot_created ON public.ai_usage_log USING btree (bot_id, created_at);
CREATE INDEX IF NOT EXISTS assistant_goals_bot_idx ON public.assistant_goals USING btree (bot_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS assistant_goals_one_active_per_conversation ON public.assistant_goals USING btree (conversation_id) WHERE (status = 'active'::text);
CREATE INDEX IF NOT EXISTS bot_admin_identities_bot_id_idx ON public.bot_admin_identities USING btree (bot_id);
CREATE INDEX IF NOT EXISTS bot_error_log_bot_id_created_at_idx ON public.bot_error_log USING btree (bot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bot_mirrors_master_idx ON public.bot_mirrors USING btree (master_bot_id) WHERE enabled;
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_broadcast ON public.broadcast_recipients USING btree (broadcast_id);
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_status ON public.broadcast_recipients USING btree (status);
CREATE INDEX IF NOT EXISTS calls_bot_id_idx ON public.calls USING btree (bot_id);
CREATE INDEX IF NOT EXISTS calls_contact_id_idx ON public.calls USING btree (contact_id);
CREATE UNIQUE INDEX IF NOT EXISTS calls_twilio_call_sid_unique ON public.calls USING btree (twilio_call_sid);
CREATE INDEX IF NOT EXISTS idx_contacts_bot_id_updated_at ON public.contacts USING btree (bot_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_contacts_business ON public.contacts USING btree (business_account_id);
CREATE INDEX IF NOT EXISTS idx_contacts_facebook ON public.contacts USING btree (facebook_psid) WHERE (facebook_psid IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_contacts_tags ON public.contacts USING gin (tags);
CREATE INDEX IF NOT EXISTS idx_contacts_whatsapp ON public.contacts USING btree (whatsapp_id) WHERE (whatsapp_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS conversation_drafts_bot_idx ON public.conversation_drafts USING btree (bot_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_agent ON public.conversations USING btree (assigned_agent_id);
CREATE INDEX IF NOT EXISTS idx_conversations_assigned_admin_id ON public.conversations USING btree (assigned_admin_id);
CREATE INDEX IF NOT EXISTS idx_conversations_assigned_admin_ids ON public.conversations USING gin (assigned_admin_ids);
CREATE INDEX IF NOT EXISTS idx_conversations_bot_id_last_message ON public.conversations USING btree (bot_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_business ON public.conversations USING btree (business_account_id);
CREATE INDEX IF NOT EXISTS idx_conversations_contact ON public.conversations USING btree (contact_id);
CREATE INDEX IF NOT EXISTS idx_conversations_last_message ON public.conversations USING btree (last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_status ON public.conversations USING btree (status);
CREATE INDEX IF NOT EXISTS idx_cufs_bot ON public.cufs USING btree (bot_id);
CREATE INDEX IF NOT EXISTS image_proposals_bot_conv_status_idx ON public.image_proposals USING btree (bot_id, conversation_id, status);
CREATE INDEX IF NOT EXISTS mcp_idempotency_created_idx ON public.mcp_idempotency USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_media_folders_bot ON public.media_folders USING btree (bot_id);
CREATE INDEX IF NOT EXISTS idx_media_items_bot ON public.media_items USING btree (bot_id);
CREATE INDEX IF NOT EXISTS idx_media_items_folder ON public.media_items USING btree (folder_id);
CREATE INDEX IF NOT EXISTS idx_message_sequences_bot ON public.message_sequences USING btree (bot_id);
CREATE INDEX IF NOT EXISTS idx_messages_bot_id_created_at ON public.messages USING btree (bot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_business ON public.messages USING btree (business_account_id);
CREATE INDEX IF NOT EXISTS idx_messages_content_trgm ON public.messages USING gin (content extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON public.messages USING btree (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON public.messages USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_external ON public.messages USING btree (external_id) WHERE (external_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS messages_external_id_unique ON public.messages USING btree (external_id);
CREATE INDEX IF NOT EXISTS messages_meta_message_id_idx ON public.messages USING btree (((payload ->> 'meta_message_id'::text))) WHERE (payload ? 'meta_message_id'::text);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_bot_admin ON public.push_subscriptions USING btree (bot_id, admin_id);
CREATE INDEX IF NOT EXISTS quote_audits_bot_status_idx ON public.quote_audits USING btree (bot_id, status);
CREATE INDEX IF NOT EXISTS quote_audits_conv_idx ON public.quote_audits USING btree (bot_id, conversation_id);
CREATE INDEX IF NOT EXISTS quote_review_requests_conv_idx ON public.quote_review_requests USING btree (bot_id, conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quote_review_requests_quote_idx ON public.quote_review_requests USING btree (bot_id, quote_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quote_send_log_bot_idx ON public.quote_send_log USING btree (bot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quote_send_log_conv_idx ON public.quote_send_log USING btree (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quoter_product_proposals_conv_idx ON public.quoter_product_proposals USING btree (bot_id, conversation_id, status);
CREATE INDEX IF NOT EXISTS quoter_product_proposals_draft_idx ON public.quoter_product_proposals USING btree (bot_id, draft_id, status);
CREATE INDEX IF NOT EXISTS idx_quoter_quotes_conversation_status ON public.quoter_quotes USING btree (conversation_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS quoter_quotes_bot_id_created_at_idx ON public.quoter_quotes USING btree (bot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sequence_enrollments_due ON public.sequence_enrollments USING btree (status, next_send_at) WHERE (status = 'active'::text);
CREATE INDEX IF NOT EXISTS settings_activity_log_bot_id_created_at_idx ON public.settings_activity_log USING btree (bot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS short_links_slug_idx ON public.short_links USING btree (slug);
CREATE INDEX IF NOT EXISTS social_posts_bot_created_idx ON public.social_posts USING btree (bot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS social_posts_due_idx ON public.social_posts USING btree (scheduled_at) WHERE (status = 'scheduled'::text);

-- 3. Funciones

CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(auth.jwt() ->> 'email', '') <> ''
    and exists (
      select 1 from public.platform_super_admins s
      where s.email = lower(btrim(auth.jwt() ->> 'email'))
    );
$function$
;

CREATE OR REPLACE FUNCTION public.claim_admin_action(p_key text, p_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_key text;
begin
  insert into public.admin_action_claims as c (key, created_at)
  values (p_key, now())
  on conflict (key) do update set created_at = now()
    where c.created_at < now() - make_interval(secs => p_seconds)
  returning c.key into v_key;
  return v_key is not null;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.copilot_pending_state(p_bot_id uuid, p_days integer DEFAULT 7)
 RETURNS TABLE(conversation_id uuid, contact_id uuid, contact_name text, contact_tags text[], conv_status text, last_real_sender text, last_real_at timestamp with time zone, last_out_sender text, last_out_at timestamp with time zone, last_out_content text, last_out_has_attachments boolean, sa_last_content text, sa_last_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select
    c.id,
    c.contact_id,
    nullif(btrim(coalesce(ct.first_name, '') || ' ' || coalesce(ct.last_name, '')), ''),
    ct.tags,
    c.status,
    lr.sender::text,
    lr.created_at,
    lo.sender::text,
    lo.created_at,
    left(lo.content, 400),
    coalesce(lo.has_att, false),
    left(sa.content, 200),
    sa.created_at
  from conversations c
  left join contacts ct on ct.id = c.contact_id
  left join lateral (
    select m.sender, m.created_at
    from messages m
    where m.conversation_id = c.id and coalesce(m.is_internal_note, false) = false
    order by m.created_at desc
    limit 1
  ) lr on true
  left join lateral (
    select m.sender, m.created_at, m.content,
           ((m.attachments is not null and jsonb_typeof(m.attachments) = 'array' and jsonb_array_length(m.attachments) > 0) or left(m.content, 1) = '{') as has_att
    from messages m
    where m.conversation_id = c.id and coalesce(m.is_internal_note, false) = false and m.sender in ('operator', 'bot')
    order by m.created_at desc
    limit 1
  ) lo on true
  left join lateral (
    select m.content, m.created_at
    from messages m
    where m.conversation_id = c.id and m.is_internal_note = true and m.content like '🦸 [Superasistente]:%'
    order by m.created_at desc
    limit 1
  ) sa on true
  where c.bot_id = p_bot_id
    and c.last_message_at > now() - make_interval(days => p_days)
    and (
      lr.sender = 'contact'
      or lo.sender = 'operator'
      or sa.content like '🦸 [Superasistente]: Avisando al equipo%'
    );
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_bot_ids()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ SELECT COALESCE(array_agg(b.id), ARRAY[]::uuid[]) FROM public.bots b WHERE EXISTS ( SELECT 1 FROM jsonb_array_elements(COALESCE(b.settings -> 'admins', '[]'::jsonb)) AS admin WHERE (admin ->> 'userId') = auth.uid()::text OR ( auth.jwt() ->> 'email' IS NOT NULL AND lower(admin ->> 'email') = lower(auth.jwt() ->> 'email') ) ); $function$
;

CREATE OR REPLACE FUNCTION public.find_or_create_contact_by_whatsapp(p_bot_id uuid, p_variants text[], p_row jsonb)
 RETURNS SETOF contacts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_key text := right(regexp_replace(coalesce(p_variants[1], ''), '\D', '', 'g'), 10);
begin
  perform pg_advisory_xact_lock(hashtextextended('contact:' || p_bot_id::text || ':' || v_key, 0));
  return query select * from public.contacts
    where bot_id = p_bot_id and whatsapp_id = any(p_variants)
    order by created_at, id limit 1;
  if found then return; end if;
  return query insert into public.contacts (first_name, last_name, whatsapp_id, facebook_psid, source_channel, bot_id, variables)
    values (p_row->>'first_name', p_row->>'last_name', p_row->>'whatsapp_id', p_row->>'facebook_psid',
            p_row->>'source_channel', p_bot_id, coalesce(p_row->'variables', '{}'::jsonb))
    returning *;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.find_or_create_conversation_for_contact(p_contact_id uuid, p_row jsonb)
 RETURNS SETOF conversations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform pg_advisory_xact_lock(hashtextextended('conversation:' || p_contact_id::text, 0));
  return query select * from public.conversations where contact_id = p_contact_id order by created_at, id limit 1;
  if found then return; end if;
  return query insert into public.conversations (contact_id, channel_id, bot_id, status, last_message_preview, last_message_at)
    values (p_contact_id, nullif(p_row->>'channel_id', '')::uuid, nullif(p_row->>'bot_id', '')::uuid,
            coalesce(nullif(p_row->>'status', ''), 'bot'), p_row->>'last_message_preview',
            coalesce(nullif(p_row->>'last_message_at', '')::timestamptz, now()))
    returning *;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.is_bot_admin(check_bot_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.is_platform_super_admin() or exists (
    select 1
    from public.bot_admin_identities i
    where i.bot_id = check_bot_id
      and (
        i.user_id = auth.uid()::text
        or (auth.jwt() ->> 'email' is not null and i.email = lower(auth.jwt() ->> 'email'))
      )
  );
$function$
;

CREATE OR REPLACE FUNCTION public.is_conversation_admin(check_conversation_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.is_platform_super_admin() OR EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = check_conversation_id
      AND (c.bot_id IS NULL OR public.is_bot_admin(c.bot_id))
  );
$function$
;

CREATE OR REPLACE FUNCTION public.merge_duplicate_contact(p_keep uuid, p_dup uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k public.contacts%rowtype;
  d public.contacts%rowtype;
  dc record;
  v_keep_conv uuid;
  v_moved int := 0;
  v_n int;
  v_tbl text;
  v_conv_tables text[] := array['messages', 'ai_usage_log', 'assistant_goals', 'bot_error_log', 'image_proposals', 'quote_audits',
    'quote_review_requests', 'quote_send_log', 'quoter_product_proposals', 'quoter_quotes', 'sequence_enrollments'];
  v_contact_tables text[] := array['bookings', 'broadcast_recipients', 'calls', 'image_proposals', 'quoter_quotes', 'sequence_enrollments'];
begin
  if p_keep = p_dup then raise exception 'Es el mismo contacto.'; end if;
  select * into k from public.contacts where id = p_keep for update;
  select * into d from public.contacts where id = p_dup for update;
  if k.id is null or d.id is null then raise exception 'Contacto no encontrado.'; end if;
  if k.bot_id is distinct from d.bot_id then raise exception 'Los contactos son de cuentas distintas.'; end if;

  for dc in select * from public.conversations where contact_id = p_dup loop
    select id into v_keep_conv from public.conversations
      where contact_id = p_keep and channel_id is not distinct from dc.channel_id order by created_at, id limit 1;
    if v_keep_conv is null then
      update public.conversations set contact_id = p_keep where id = dc.id;
      continue;
    end if;
    foreach v_tbl in array v_conv_tables loop
      if to_regclass('public.' || v_tbl) is null then continue; end if;
      execute format('update public.%I set conversation_id = $1 where conversation_id = $2', v_tbl) using v_keep_conv, dc.id;
      get diagnostics v_n = row_count;
      v_moved := v_moved + v_n;
    end loop;
    if to_regclass('public.conversation_drafts') is not null then
      if exists (select 1 from public.conversation_drafts where conversation_id = v_keep_conv) then
        delete from public.conversation_drafts where conversation_id = dc.id;
      else
        update public.conversation_drafts set conversation_id = v_keep_conv where conversation_id = dc.id;
      end if;
    end if;
    update public.conversations c set
      last_message_preview = case when dc.last_message_at > c.last_message_at then dc.last_message_preview else c.last_message_preview end,
      last_message_at = greatest(c.last_message_at, dc.last_message_at)
    where c.id = v_keep_conv;
    delete from public.conversations where id = dc.id;
  end loop;

  foreach v_tbl in array v_contact_tables loop
    if to_regclass('public.' || v_tbl) is null then continue; end if;
    if v_tbl = 'sequence_enrollments' then
      delete from public.sequence_enrollments s where s.contact_id = p_dup
        and exists (select 1 from public.sequence_enrollments s2 where s2.contact_id = p_keep and s2.sequence_id = s.sequence_id);
    end if;
    execute format('update public.%I set contact_id = $1 where contact_id = $2', v_tbl) using p_keep, p_dup;
    get diagnostics v_n = row_count;
    v_moved := v_moved + v_n;
  end loop;

  update public.contacts set
    tags = (select coalesce(array_agg(distinct t), '{}') from unnest(coalesce(k.tags, '{}') || coalesce(d.tags, '{}')) t),
    variables = coalesce(d.variables, '{}'::jsonb) || coalesce(k.variables, '{}'::jsonb)
      || jsonb_build_object('__merged_duplicates', coalesce(k.variables->'__merged_duplicates', '[]'::jsonb)
           || jsonb_build_array(to_jsonb(d) || jsonb_build_object('merged_at', now()))),
    email = coalesce(nullif(k.email, ''), d.email),
    first_name = coalesce(nullif(k.first_name, ''), d.first_name),
    last_name = coalesce(nullif(k.last_name, ''), d.last_name)
  where id = p_keep;
  delete from public.contacts where id = p_dup;
  return jsonb_build_object('keep', p_keep, 'dup', p_dup, 'rows_moved', v_moved);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_bot_settings_to(p_master_bot_id uuid, p_mirror_bot_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare
  excluded_keys text[] := array[
    'connectedFacebookPageName','connectedFacebookPageId','connectedFacebookPageToken',
    'connectedWhatsAppPhoneNumber','connectedWhatsAppPhoneId','connectedWhatsAppWabaId','connectedWhatsAppToken',
    'connectedInstagramProfileName','connectedInstagramUsername','connectedInstagramProfilePicture',
    'connectedInstagramId','connectedInstagramPageId','connectedInstagramToken','instagramAuthMode','instagramTokenExpiresAt',
    'connectedTelegramBotUsername','connectedTelegramBotId','connectedTelegramToken',
    'connectedEmailAddress','emailAiRepliesEnabled',
    'connectedVoicePhoneNumber',
    'activeChannels',
    'metaAppId','metaAppSecret',
    'whatsappMetaAppId','whatsappMetaAppSecret','whatsappCoexistenceConfigId',
    'chatbotToken'
  ];
  master_settings jsonb;
  merged jsonb;
  settings_text text;
  k text;
  r record;
begin
  select settings into master_settings from public.bots where id = p_master_bot_id;
  if master_settings is null then return; end if;

  select coalesce(settings, '{}'::jsonb) into merged from public.bots where id = p_mirror_bot_id;
  if not found then return; end if;

  for k in select jsonb_object_keys(master_settings) loop
    if not (k = any(excluded_keys)) then
      merged := jsonb_set(merged, array[k], master_settings -> k, true);
    end if;
  end loop;

  settings_text := merged::text;
  for r in
    select id, public.mirror_derive_id(p_mirror_bot_id, id) as mapped
    from public.flows where bot_id = p_master_bot_id
  loop
    settings_text := replace(settings_text, r.id::text, r.mapped::text);
  end loop;

  update public.bots set settings = settings_text::jsonb where id = p_mirror_bot_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_bot_settings_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = NEW.id and enabled loop
    begin
      perform public.mirror_bot_settings_to(NEW.id, m.mirror_bot_id);
    exception when others then
      raise warning 'mirror_bot_settings_trigger: fallo reflejando settings de % hacia %: %', NEW.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return NEW;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_cuf_delete_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = OLD.bot_id and enabled loop
    begin
      delete from public.cufs where id = public.mirror_derive_id(m.mirror_bot_id, OLD.id);
    exception when others then
      raise warning 'mirror_cuf_delete_trigger: fallo borrando reflejo de CUF % en %: %', OLD.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return OLD;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_cuf_to(p_master_bot_id uuid, p_mirror_bot_id uuid, p_cuf_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare src record; begin
  select * into src from public.cufs where id = p_cuf_id and bot_id = p_master_bot_id;
  if not found then return; end if;
  insert into public.cufs (id, bot_id, key, type, description, created_at)
  values (public.mirror_derive_id(p_mirror_bot_id, p_cuf_id), p_mirror_bot_id, src.key, src.type, src.description, now())
  on conflict (id) do update set key = excluded.key, type = excluded.type, description = excluded.description;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_cuf_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = NEW.bot_id and enabled loop
    begin
      perform public.mirror_cuf_to(NEW.bot_id, m.mirror_bot_id, NEW.id);
    exception when others then
      raise warning 'mirror_cuf_trigger: fallo reflejando CUF % hacia %: %', NEW.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return NEW;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_derive_id(p_mirror_bot_id uuid, p_source_id uuid)
 RETURNS uuid
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select extensions.uuid_generate_v5(
    '8f14e45f-ceea-467f-9608-a1a4a8b40cbf'::uuid,
    p_mirror_bot_id::text || ':' || p_source_id::text
  )
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_flow_delete_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = OLD.bot_id and enabled loop
    begin
      delete from public.flows where id = public.mirror_derive_id(m.mirror_bot_id, OLD.id);
    exception when others then
      raise warning 'mirror_flow_delete_trigger: fallo borrando reflejo de flujo % en bot %: %', OLD.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return OLD;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_flow_to(p_master_bot_id uuid, p_mirror_bot_id uuid, p_flow_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare
  src record;
  mirror_flow_id uuid;
  nodes_text text;
  edges_text text;
  r record;
begin
  select * into src from public.flows where id = p_flow_id and bot_id = p_master_bot_id;
  if not found then return; end if;

  mirror_flow_id := public.mirror_derive_id(p_mirror_bot_id, p_flow_id);
  nodes_text := coalesce(src.nodes, '[]'::jsonb)::text;
  edges_text := coalesce(src.edges, '[]'::jsonb)::text;

  for r in
    select id, public.mirror_derive_id(p_mirror_bot_id, id) as mapped
    from public.flows where bot_id = p_master_bot_id
  loop
    nodes_text := replace(nodes_text, r.id::text, r.mapped::text);
    edges_text := replace(edges_text, r.id::text, r.mapped::text);
  end loop;

  insert into public.flows (id, bot_id, nodes, edges, created_at, updated_at)
  values (mirror_flow_id, p_mirror_bot_id, nodes_text::jsonb, edges_text::jsonb, now(), now())
  on conflict (id) do update set
    nodes = excluded.nodes,
    edges = excluded.edges,
    updated_at = now();
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_flow_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = NEW.bot_id and enabled loop
    begin
      perform public.mirror_flow_to(NEW.bot_id, m.mirror_bot_id, NEW.id);
    exception when others then
      raise warning 'mirror_flow_trigger: fallo reflejando flujo % hacia bot %: %', NEW.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return NEW;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_media_folder_delete_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = OLD.bot_id and enabled loop
    begin
      delete from public.media_folders where id = public.mirror_derive_id(m.mirror_bot_id, OLD.id);
    exception when others then
      raise warning 'mirror_media_folder_delete_trigger: fallo borrando reflejo de carpeta % en %: %', OLD.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return OLD;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_media_folder_to(p_master_bot_id uuid, p_mirror_bot_id uuid, p_folder_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare src record; begin
  select * into src from public.media_folders where id = p_folder_id and bot_id = p_master_bot_id;
  if not found then return; end if;
  insert into public.media_folders (id, bot_id, name, created_at, updated_at)
  values (public.mirror_derive_id(p_mirror_bot_id, p_folder_id), p_mirror_bot_id, src.name, now(), now())
  on conflict (id) do update set name = excluded.name, updated_at = now();
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_media_folder_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = NEW.bot_id and enabled loop
    begin
      perform public.mirror_media_folder_to(NEW.bot_id, m.mirror_bot_id, NEW.id);
    exception when others then
      raise warning 'mirror_media_folder_trigger: fallo reflejando carpeta % hacia %: %', NEW.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return NEW;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_media_item_delete_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = OLD.bot_id and enabled loop
    begin
      delete from public.media_items where id = public.mirror_derive_id(m.mirror_bot_id, OLD.id);
    exception when others then
      raise warning 'mirror_media_item_delete_trigger: fallo borrando reflejo de medio % en %: %', OLD.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return OLD;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_media_item_to(p_master_bot_id uuid, p_mirror_bot_id uuid, p_item_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare src record; mapped_folder uuid; begin
  select * into src from public.media_items where id = p_item_id and bot_id = p_master_bot_id;
  if not found then return; end if;
  mapped_folder := case when src.folder_id is null then null else public.mirror_derive_id(p_mirror_bot_id, src.folder_id) end;
  insert into public.media_items (
    id, bot_id, folder_id, name, description, url, created_at, updated_at,
    send_once_smart, file_type, security_rules, document_kind
  ) values (
    public.mirror_derive_id(p_mirror_bot_id, p_item_id), p_mirror_bot_id, mapped_folder, src.name, src.description, src.url, now(), now(),
    src.send_once_smart, src.file_type, src.security_rules, src.document_kind
  )
  on conflict (id) do update set
    folder_id = excluded.folder_id, name = excluded.name, description = excluded.description, url = excluded.url,
    updated_at = now(), send_once_smart = excluded.send_once_smart, file_type = excluded.file_type,
    security_rules = excluded.security_rules, document_kind = excluded.document_kind;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_media_item_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = NEW.bot_id and enabled loop
    begin
      perform public.mirror_media_item_to(NEW.bot_id, m.mirror_bot_id, NEW.id);
    exception when others then
      raise warning 'mirror_media_item_trigger: fallo reflejando medio % hacia %: %', NEW.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return NEW;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_sequence_delete_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = OLD.bot_id and enabled loop
    begin
      delete from public.message_sequences where id = public.mirror_derive_id(m.mirror_bot_id, OLD.id);
    exception when others then
      raise warning 'mirror_sequence_delete_trigger: fallo borrando reflejo de secuencia % en %: %', OLD.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return OLD;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_sequence_to(p_master_bot_id uuid, p_mirror_bot_id uuid, p_sequence_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare src record; begin
  select * into src from public.message_sequences where id = p_sequence_id and bot_id = p_master_bot_id;
  if not found then return; end if;
  insert into public.message_sequences (id, bot_id, name, active, trigger_type, trigger_tag, steps, created_at, updated_at)
  values (
    public.mirror_derive_id(p_mirror_bot_id, p_sequence_id), p_mirror_bot_id, src.name, src.active, src.trigger_type, src.trigger_tag, src.steps, now(), now()
  )
  on conflict (id) do update set
    name = excluded.name, active = excluded.active, trigger_type = excluded.trigger_type,
    trigger_tag = excluded.trigger_tag, steps = excluded.steps, updated_at = now();
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mirror_sequence_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare m record; begin
  for m in select * from public.bot_mirrors where master_bot_id = NEW.bot_id and enabled loop
    begin
      perform public.mirror_sequence_to(NEW.bot_id, m.mirror_bot_id, NEW.id);
    exception when others then
      raise warning 'mirror_sequence_trigger: fallo reflejando secuencia % hacia %: %', NEW.id, m.mirror_bot_id, sqlerrm;
    end;
  end loop;
  return NEW;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.quoter_quotes_bump_version()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.items is distinct from old.items
     or new.total is distinct from old.total
     or new.not_found is distinct from old.not_found then
    new.version := coalesce(old.version, 1) + 1;
  else
    new.version := coalesce(old.version, 1);
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sync_bot_admin_identities()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'UPDATE' and (new.settings -> 'admins') is not distinct from (old.settings -> 'admins') then
    return new;
  end if;
  delete from public.bot_admin_identities where bot_id = new.id;
  insert into public.bot_admin_identities (bot_id, user_id, email)
  select new.id, nullif(btrim(a ->> 'userId'), ''), nullif(lower(btrim(a ->> 'email')), '')
  from jsonb_array_elements(case when jsonb_typeof(new.settings -> 'admins') = 'array' then new.settings -> 'admins' else '[]'::jsonb end) a
  where nullif(btrim(a ->> 'userId'), '') is not null or nullif(btrim(a ->> 'email'), '') is not null;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.update_conversation_on_message()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE conversations SET
    last_message_at = NEW.created_at,
    last_message_preview = CASE
      WHEN NEW.type = 'image' THEN '[Imagen]'
      WHEN NEW.type = 'video' THEN '[Video]'
      WHEN NEW.type = 'audio' THEN '[Audio]'
      ELSE LEFT(NEW.content, 100)
    END,
    unread_count = CASE

      WHEN NEW.direction = 'inbound' OR NEW.sender = 'contact' THEN unread_count + 1
      ELSE unread_count
    END,
    updated_at = NOW()
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.update_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$
;

revoke execute on function public.claim_admin_action(text, integer) from public, anon, authenticated;
revoke execute on function public.copilot_pending_state(uuid, integer) from public, anon, authenticated;
revoke execute on function public.find_or_create_contact_by_whatsapp(uuid, text[], jsonb) from public, anon, authenticated;
revoke execute on function public.find_or_create_conversation_for_contact(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.merge_duplicate_contact(uuid, uuid) from public, anon, authenticated;

-- 4. Triggers

CREATE OR REPLACE TRIGGER bots_sync_admin_identities AFTER INSERT OR UPDATE OF settings ON public.bots FOR EACH ROW EXECUTE FUNCTION sync_bot_admin_identities();
CREATE OR REPLACE TRIGGER trg_bots_updated_at BEFORE UPDATE ON public.bots FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE OR REPLACE TRIGGER trg_mirror_bot_settings AFTER UPDATE ON public.bots FOR EACH ROW WHEN ((new.settings IS DISTINCT FROM old.settings)) EXECUTE FUNCTION mirror_bot_settings_trigger();
CREATE OR REPLACE TRIGGER trg_broadcasts_updated_at BEFORE UPDATE ON public.broadcasts FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE OR REPLACE TRIGGER trg_channels_updated_at BEFORE UPDATE ON public.channels FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE OR REPLACE TRIGGER trg_contacts_updated_at BEFORE UPDATE ON public.contacts FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE OR REPLACE TRIGGER trg_conversations_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE OR REPLACE TRIGGER trg_mirror_cufs AFTER INSERT OR UPDATE ON public.cufs FOR EACH ROW EXECUTE FUNCTION mirror_cuf_trigger();
CREATE OR REPLACE TRIGGER trg_mirror_cufs_delete AFTER DELETE ON public.cufs FOR EACH ROW EXECUTE FUNCTION mirror_cuf_delete_trigger();
CREATE OR REPLACE TRIGGER trg_flows_updated_at BEFORE UPDATE ON public.flows FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE OR REPLACE TRIGGER trg_mirror_flows AFTER INSERT OR UPDATE ON public.flows FOR EACH ROW EXECUTE FUNCTION mirror_flow_trigger();
CREATE OR REPLACE TRIGGER trg_mirror_flows_delete AFTER DELETE ON public.flows FOR EACH ROW EXECUTE FUNCTION mirror_flow_delete_trigger();
CREATE OR REPLACE TRIGGER trg_mirror_media_folders AFTER INSERT OR UPDATE ON public.media_folders FOR EACH ROW EXECUTE FUNCTION mirror_media_folder_trigger();
CREATE OR REPLACE TRIGGER trg_mirror_media_folders_delete AFTER DELETE ON public.media_folders FOR EACH ROW EXECUTE FUNCTION mirror_media_folder_delete_trigger();
CREATE OR REPLACE TRIGGER trg_mirror_media_items AFTER INSERT OR UPDATE ON public.media_items FOR EACH ROW EXECUTE FUNCTION mirror_media_item_trigger();
CREATE OR REPLACE TRIGGER trg_mirror_media_items_delete AFTER DELETE ON public.media_items FOR EACH ROW EXECUTE FUNCTION mirror_media_item_delete_trigger();
CREATE OR REPLACE TRIGGER trg_mirror_sequences AFTER INSERT OR UPDATE ON public.message_sequences FOR EACH ROW EXECUTE FUNCTION mirror_sequence_trigger();
CREATE OR REPLACE TRIGGER trg_mirror_sequences_delete AFTER DELETE ON public.message_sequences FOR EACH ROW EXECUTE FUNCTION mirror_sequence_delete_trigger();
CREATE OR REPLACE TRIGGER trg_messages_update_conversation AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION update_conversation_on_message();
CREATE OR REPLACE TRIGGER quoter_quotes_bump_version BEFORE UPDATE ON public.quoter_quotes FOR EACH ROW EXECUTE FUNCTION quoter_quotes_bump_version();

-- 5. Seguridad por fila (RLS)

alter table public.bots enable row level security;
alter table public.channels enable row level security;
alter table public.contacts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.account_subscriptions enable row level security;
alter table public.admin_action_claims enable row level security;
alter table public.ai_usage_log enable row level security;
alter table public.assistant_goals enable row level security;
alter table public.billing_config enable row level security;
alter table public.bookings enable row level security;
alter table public.bot_admin_identities enable row level security;
alter table public.bot_error_log enable row level security;
alter table public.bot_mirrors enable row level security;
alter table public.broadcasts enable row level security;
alter table public.broadcast_recipients enable row level security;
alter table public.calls enable row level security;
alter table public.conversation_drafts enable row level security;
alter table public.cufs enable row level security;
alter table public.flows enable row level security;
alter table public.google_calendar_connections enable row level security;
alter table public.google_sheets_connections enable row level security;
alter table public.image_proposals enable row level security;
alter table public.mcp_idempotency enable row level security;
alter table public.media_folders enable row level security;
alter table public.media_items enable row level security;
alter table public.message_sequences enable row level security;
alter table public.sequence_enrollments enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.quote_audits enable row level security;
alter table public.quote_review_requests enable row level security;
alter table public.quote_send_log enable row level security;
alter table public.quoter_product_proposals enable row level security;
alter table public.quoter_quotes enable row level security;
alter table public.settings_activity_log enable row level security;
alter table public.short_links enable row level security;
alter table public.social_posts enable row level security;
alter table public.platform_super_admins enable row level security;

drop policy if exists ai_usage_log_insert on public.ai_usage_log;
create policy ai_usage_log_insert on public.ai_usage_log as PERMISSIVE for INSERT to public with check (is_bot_admin(bot_id));
drop policy if exists ai_usage_log_select on public.ai_usage_log;
create policy ai_usage_log_select on public.ai_usage_log as PERMISSIVE for SELECT to public using (is_bot_admin(bot_id));
drop policy if exists bot_mirrors_all on public.bot_mirrors;
create policy bot_mirrors_all on public.bot_mirrors as PERMISSIVE for ALL to public using (is_bot_admin(master_bot_id)) with check (is_bot_admin(master_bot_id));
drop policy if exists bot_mirrors_select on public.bot_mirrors;
create policy bot_mirrors_select on public.bot_mirrors as PERMISSIVE for SELECT to public using ((is_bot_admin(master_bot_id) OR is_bot_admin(mirror_bot_id)));
drop policy if exists bots_delete_super_admin on public.bots;
create policy bots_delete_super_admin on public.bots as PERMISSIVE for DELETE to public using (is_platform_super_admin());
drop policy if exists bots_insert_authenticated on public.bots;
create policy bots_insert_authenticated on public.bots as PERMISSIVE for INSERT to public with check (((auth.role() = 'authenticated'::text) OR is_platform_super_admin()));
drop policy if exists bots_select_own on public.bots;
create policy bots_select_own on public.bots as PERMISSIVE for SELECT to public using (is_bot_admin(id));
drop policy if exists bots_update_own on public.bots;
create policy bots_update_own on public.bots as PERMISSIVE for UPDATE to public using (is_bot_admin(id)) with check (is_bot_admin(id));
drop policy if exists calls_delete on public.calls;
create policy calls_delete on public.calls as PERMISSIVE for DELETE to public using (is_bot_admin(bot_id));
drop policy if exists calls_insert on public.calls;
create policy calls_insert on public.calls as PERMISSIVE for INSERT to public with check (((bot_id IS NOT NULL) AND is_bot_admin(bot_id)));
drop policy if exists calls_select on public.calls;
create policy calls_select on public.calls as PERMISSIVE for SELECT to public using (((bot_id IS NULL) OR is_bot_admin(bot_id)));
drop policy if exists calls_update on public.calls;
create policy calls_update on public.calls as PERMISSIVE for UPDATE to public using (((bot_id IS NULL) OR is_bot_admin(bot_id))) with check (((bot_id IS NOT NULL) AND is_bot_admin(bot_id)));
drop policy if exists channels_delete on public.channels;
create policy channels_delete on public.channels as PERMISSIVE for DELETE to public using ((CASE
    WHEN (bot_id IS NULL) THEN is_platform_super_admin()
    ELSE is_bot_admin(bot_id)
END));
drop policy if exists channels_insert on public.channels;
create policy channels_insert on public.channels as PERMISSIVE for INSERT to public with check ((((bot_id IS NOT NULL) AND is_bot_admin(bot_id))));
drop policy if exists channels_select on public.channels;
create policy channels_select on public.channels as PERMISSIVE for SELECT to public using ((CASE
    WHEN (bot_id IS NULL) THEN is_platform_super_admin()
    ELSE is_bot_admin(bot_id)
END));
drop policy if exists channels_update on public.channels;
create policy channels_update on public.channels as PERMISSIVE for UPDATE to public using ((CASE
    WHEN (bot_id IS NULL) THEN is_platform_super_admin()
    ELSE is_bot_admin(bot_id)
END)) with check ((((bot_id IS NOT NULL) AND is_bot_admin(bot_id))));
drop policy if exists contacts_delete on public.contacts;
create policy contacts_delete on public.contacts as PERMISSIVE for DELETE to public using ((is_bot_admin(bot_id)));
drop policy if exists contacts_insert on public.contacts;
create policy contacts_insert on public.contacts as PERMISSIVE for INSERT to public with check ((((bot_id IS NOT NULL) AND is_bot_admin(bot_id))));
drop policy if exists contacts_select on public.contacts;
create policy contacts_select on public.contacts as PERMISSIVE for SELECT to public using (((bot_id IS NULL) OR ( SELECT is_platform_super_admin() AS is_platform_super_admin) OR (bot_id = ANY (( SELECT current_user_bot_ids() AS current_user_bot_ids)::uuid[]))));
drop policy if exists contacts_update on public.contacts;
create policy contacts_update on public.contacts as PERMISSIVE for UPDATE to public using (((bot_id IS NULL) OR is_bot_admin(bot_id))) with check (((bot_id IS NULL) OR is_bot_admin(bot_id)));
drop policy if exists conversations_delete on public.conversations;
create policy conversations_delete on public.conversations as PERMISSIVE for DELETE to public using ((is_bot_admin(bot_id)));
drop policy if exists conversations_insert on public.conversations;
create policy conversations_insert on public.conversations as PERMISSIVE for INSERT to public with check ((((bot_id IS NOT NULL) AND is_bot_admin(bot_id))));
drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations as PERMISSIVE for SELECT to public using (((bot_id IS NULL) OR ( SELECT is_platform_super_admin() AS is_platform_super_admin) OR (bot_id = ANY (( SELECT current_user_bot_ids() AS current_user_bot_ids)::uuid[]))));
drop policy if exists conversations_update on public.conversations;
create policy conversations_update on public.conversations as PERMISSIVE for UPDATE to public using (((bot_id IS NULL) OR is_bot_admin(bot_id))) with check (((bot_id IS NULL) OR is_bot_admin(bot_id)));
drop policy if exists cufs_all on public.cufs;
create policy cufs_all on public.cufs as PERMISSIVE for ALL to public using (is_bot_admin(bot_id)) with check (is_bot_admin(bot_id));
drop policy if exists flows_delete on public.flows;
create policy flows_delete on public.flows as PERMISSIVE for DELETE to public using (is_bot_admin(bot_id));
drop policy if exists flows_insert on public.flows;
create policy flows_insert on public.flows as PERMISSIVE for INSERT to public with check (is_bot_admin(bot_id));
drop policy if exists flows_select on public.flows;
create policy flows_select on public.flows as PERMISSIVE for SELECT to public using (is_bot_admin(bot_id));
drop policy if exists flows_update on public.flows;
create policy flows_update on public.flows as PERMISSIVE for UPDATE to public using (is_bot_admin(bot_id)) with check (is_bot_admin(bot_id));
drop policy if exists media_folders_all on public.media_folders;
create policy media_folders_all on public.media_folders as PERMISSIVE for ALL to public using (is_bot_admin(bot_id)) with check (is_bot_admin(bot_id));
drop policy if exists media_items_all on public.media_items;
create policy media_items_all on public.media_items as PERMISSIVE for ALL to public using (is_bot_admin(bot_id)) with check (is_bot_admin(bot_id));
drop policy if exists message_sequences_all on public.message_sequences;
create policy message_sequences_all on public.message_sequences as PERMISSIVE for ALL to public using (is_bot_admin(bot_id)) with check (is_bot_admin(bot_id));
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages as PERMISSIVE for DELETE to public using ((EXISTS ( SELECT 1
   FROM conversations c
  WHERE ((c.id = messages.conversation_id) AND (is_bot_admin(c.bot_id))))));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages as PERMISSIVE for INSERT to public with check ((EXISTS ( SELECT 1
   FROM conversations c
  WHERE ((c.id = messages.conversation_id) AND (is_bot_admin(c.bot_id))))));
drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages as PERMISSIVE for SELECT to public using ((((bot_id IS NOT NULL) AND (( SELECT is_platform_super_admin() AS is_platform_super_admin) OR (bot_id = ANY (( SELECT current_user_bot_ids() AS current_user_bot_ids)::uuid[])))) OR ((bot_id IS NULL) AND (EXISTS ( SELECT 1
   FROM conversations c
  WHERE ((c.id = messages.conversation_id) AND (( SELECT is_platform_super_admin() AS is_platform_super_admin) OR (c.bot_id = ANY (( SELECT current_user_bot_ids() AS current_user_bot_ids)::uuid[])))))))));
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages as PERMISSIVE for UPDATE to public using ((EXISTS ( SELECT 1
   FROM conversations c
  WHERE ((c.id = messages.conversation_id) AND (is_bot_admin(c.bot_id))))));
drop policy if exists sequence_enrollments_all on public.sequence_enrollments;
create policy sequence_enrollments_all on public.sequence_enrollments as PERMISSIVE for ALL to public using (is_bot_admin(bot_id)) with check (is_bot_admin(bot_id));

-- 6. Almacenamiento de archivos (bucket público `media`)

insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do update set public = true;
drop policy if exists "Authenticated can update media bucket objects" on storage.objects;
create policy "Authenticated can update media bucket objects" on storage.objects as PERMISSIVE for UPDATE to authenticated using ((bucket_id = 'media'::text)) with check ((bucket_id = 'media'::text));
drop policy if exists "Authenticated can upload to media bucket" on storage.objects;
create policy "Authenticated can upload to media bucket" on storage.objects as PERMISSIVE for INSERT to authenticated with check ((bucket_id = 'media'::text));

-- 7. Tiempo real (bandeja de entrada en vivo)

select pg_temp.intentar($c$alter publication supabase_realtime add table public.bots$c$);
select pg_temp.intentar($c$alter publication supabase_realtime add table public.conversations$c$);
select pg_temp.intentar($c$alter publication supabase_realtime add table public.messages$c$);
