-- =============================================================================
-- Lupa, esquema completo.
--
-- Uma migration so, provider-agnostica. A coluna `provider` guarda o nome do
-- provedor de cobranca que originou a linha (ver src/lib/billing), sem lista
-- fechada: trocar de provedor nao exige migration.
--
-- Todas as tabelas ficam com RLS ligado e `force row level security`, e sem
-- grant para anon/authenticated, exceto `lupa_state`, a unica tabela que o
-- navegador le e escreve direto. Todo o resto passa pelo servidor.
-- =============================================================================
begin;

-- -----------------------------------------------------------------------------
-- Estado do aplicativo. Unica tabela exposta ao cliente, por RLS e por coluna.
-- A revisao e controlada por trigger: um update tem de ser exatamente
-- revision + 1, o que transforma escrita concorrente em erro em vez de
-- sobrescrita silenciosa.
-- -----------------------------------------------------------------------------
create table public.lupa_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb
    check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 600000),
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
alter table public.lupa_state enable row level security;
alter table public.lupa_state force row level security;
revoke all on public.lupa_state from public, anon, authenticated;
grant select on public.lupa_state to authenticated;
grant insert(user_id, state, revision) on public.lupa_state to authenticated;
grant update(state, revision, updated_at) on public.lupa_state to authenticated;
grant delete on public.lupa_state to authenticated;
create policy lupa_read_own on public.lupa_state for select to authenticated
  using (user_id = (select auth.uid()));
create policy lupa_insert_own on public.lupa_state for insert to authenticated
  with check (user_id = (select auth.uid()) and revision = 0);
create policy lupa_update_own on public.lupa_state for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy lupa_delete_own on public.lupa_state for delete to authenticated
  using (user_id = (select auth.uid()));

create function public.lupa_state_version() returns trigger language plpgsql
set search_path = '' as $$
begin
  if new.user_id <> old.user_id or new.revision <> old.revision + 1 then
    raise exception 'invalid revision' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.lupa_state_version() from public;
create trigger lupa_state_version before update on public.lupa_state
  for each row execute function public.lupa_state_version();

-- -----------------------------------------------------------------------------
-- Conteudo curado e medicao do funil.
-- -----------------------------------------------------------------------------
create table public.lupa_videos (
  id uuid primary key default gen_random_uuid(),
  topic_index smallint not null check (topic_index between 0 and 36),
  title text not null check (char_length(title) between 1 and 160),
  channel text not null check (char_length(channel) between 1 and 100),
  youtube_id text not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (topic_index, youtube_id)
);
create index lupa_videos_topic_order_idx on public.lupa_videos (topic_index, sort_order, created_at);

create table public.lupa_settings (
  key text primary key check (key in ('tracking')),
  value jsonb not null default '{}'::jsonb
    check (jsonb_typeof(value) = 'object' and octet_length(value::text) <= 10000),
  updated_at timestamptz not null default now()
);

create table public.lupa_quiz_events (
  id bigint generated always as identity primary key,
  session_id text not null check (char_length(session_id) between 8 and 120),
  event_type text not null check (event_type in
    ('quiz_start','quiz_answer','quiz_continue','quiz_back','quiz_finish_click','quiz_cta_click')),
  data jsonb not null default '{}'::jsonb
    check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 4000),
  created_at timestamptz not null default now()
);
create index lupa_quiz_events_created_idx on public.lupa_quiz_events (created_at desc);
create index lupa_quiz_events_funnel_idx on public.lupa_quiz_events (event_type, session_id);

-- -----------------------------------------------------------------------------
-- Pessoas. `email_normalized` e unico e derivado do email por check, o que
-- torna impossivel duas contas separadas so por maiuscula ou espaco.
-- -----------------------------------------------------------------------------
create table public.lupa_users (
  id uuid primary key references auth.users(id) on delete cascade,
  name varchar(160) not null default '',
  email varchar(254) not null,
  email_normalized varchar(254) not null unique,
  auth_provider varchar(40),
  role varchar(20) not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email_normalized = lower(btrim(email)))
);

-- -----------------------------------------------------------------------------
-- Assinaturas. `billing_status` e o que o provedor diz; `access_status` e o que
-- o produto decide. Separar os dois e o que permite periodo de carencia e
-- acesso ate o fim do periodo pago apos cancelamento (ver billing-core.ts).
-- -----------------------------------------------------------------------------
create table public.lupa_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.lupa_users(id) on delete cascade,
  provider varchar(40) not null,
  provider_customer_id varchar(255),
  provider_subscription_id varchar(255),
  provider_payment_id varchar(255),
  plan_id varchar(255),
  billing_status varchar(30) not null default 'unknown' check (billing_status in
    ('active','inactive','paused','past_due','cancel_scheduled','canceled','expired',
     'refunded','chargeback','unknown')),
  access_status varchar(30) not null default 'blocked'
    check (access_status in ('active','blocked','grace_period')),
  access_reason varchar(80),
  started_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  access_until timestamptz,
  grace_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  refunded_at timestamptz,
  last_payment_at timestamptz,
  last_renewal_at timestamptz,
  payment_method varchar(80),
  plan_name varchar(160),
  amount numeric(14,2),
  currency varchar(8) not null default 'BRL',
  billing_interval varchar(30),
  last_event varchar(80),
  last_event_at timestamptz,
  notes text,
  raw_subscription jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (raw_subscription is null or
    (jsonb_typeof(raw_subscription) = 'object' and octet_length(raw_subscription::text) <= 100000))
);
create unique index lupa_subscriptions_provider_sub_uq
  on public.lupa_subscriptions (provider, provider_subscription_id)
  where provider_subscription_id is not null;
create index lupa_subscriptions_user_idx on public.lupa_subscriptions (user_id, updated_at desc);
create index lupa_subscriptions_status_idx on public.lupa_subscriptions (billing_status, access_status);
create index lupa_subscriptions_expiry_idx on public.lupa_subscriptions (access_until)
  where access_status <> 'blocked';

-- -----------------------------------------------------------------------------
-- Eventos de cobranca. `unique (provider, provider_event_id)` e o que garante
-- idempotencia: o provedor pode reenviar o mesmo evento quantas vezes quiser.
-- O webhook grava e responde; o processamento acontece depois, e a propria
-- linha e a fila de retentativa (ver o cron de assinaturas).
-- -----------------------------------------------------------------------------
create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider varchar(40) not null,
  provider_event_id varchar(700) not null,
  event_type varchar(120) not null,
  status varchar(20) not null default 'received'
    check (status in ('received','processing','processed','ignored','failed')),
  payload jsonb not null
    check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 500000),
  user_id uuid references public.lupa_users(id) on delete set null,
  payload_hash varchar(128),
  signature_valid boolean not null default false,
  error_message text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, provider_event_id)
);
create index payment_events_status_idx on public.payment_events (status, received_at);
create index payment_events_provider_status_idx
  on public.payment_events (provider, status, received_at desc);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.lupa_users(id) on delete set null,
  subscription_id uuid references public.lupa_subscriptions(id) on delete set null,
  provider varchar(40) not null,
  provider_payment_id varchar(255),
  type varchar(30) not null
    check (type in ('initial_payment','renewal','refund','chargeback','adjustment')),
  amount numeric(14,2),
  currency varchar(8) not null default 'BRL',
  status varchar(30) not null
    check (status in ('pending','approved','failed','refunded','chargeback','canceled')),
  payment_method varchar(80),
  paid_at timestamptz,
  raw_reference jsonb
    check (raw_reference is null or
      (jsonb_typeof(raw_reference) = 'object' and octet_length(raw_reference::text) <= 100000)),
  created_at timestamptz not null default now(),
  unique (provider, provider_payment_id, type)
);
create index transactions_user_idx on public.transactions (user_id, created_at desc);
create index transactions_status_idx on public.transactions (status, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.lupa_users(id) on delete cascade,
  audience varchar(20) not null check (audience in ('admin','user')),
  type varchar(80) not null,
  channel varchar(20) not null check (channel in ('in_app','push','email')),
  status varchar(20) not null default 'queued' check (status in ('queued','sent','failed')),
  subject varchar(200),
  title varchar(200) not null,
  message text not null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notifications_user_idx on public.notifications (user_id, is_read, created_at desc);
create index notifications_admin_idx on public.notifications (audience, is_read, created_at desc);

-- -----------------------------------------------------------------------------
-- Acesso concedido ou bloqueado a mao, sempre com motivo e sempre com autor.
-- Um override vence a assinatura, e e por isso que ele e auditado.
-- -----------------------------------------------------------------------------
create table public.lupa_access_overrides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.lupa_users(id) on delete cascade,
  type varchar(20) not null check (type in ('grant','block')),
  reason text not null check (char_length(reason) between 3 and 500),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by_admin_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index lupa_access_overrides_active_idx
  on public.lupa_access_overrides (user_id, starts_at desc, ends_at);

create table public.lupa_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users(id) on delete restrict,
  target_user_id uuid references public.lupa_users(id) on delete set null,
  action varchar(100) not null,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object' and octet_length(metadata::text) <= 50000),
  created_at timestamptz not null default now()
);
create index lupa_admin_audit_target_idx
  on public.lupa_admin_audit_logs (target_user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- E-mail transacional. `dedupe_key` unico: o mesmo evento de cobranca
-- reprocessado nao reenvia e-mail para o cliente.
-- -----------------------------------------------------------------------------
create table public.lupa_email_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.lupa_users(id) on delete cascade,
  template varchar(80) not null,
  dedupe_key varchar(700) not null unique,
  status varchar(20) not null default 'pending' check (status in ('pending','sent','failed')),
  provider_id varchar(255),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table public.lupa_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.lupa_users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (user_id, endpoint)
);
create index lupa_push_subscriptions_user_idx on public.lupa_push_subscriptions (user_id);

-- -----------------------------------------------------------------------------
-- Fecha tudo o que nao e lupa_state. Sem policy e com RLS forcado, nem a chave
-- anonima nem um usuario logado enxergam estas tabelas: so a chave de servico,
-- que nunca chega ao navegador.
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'lupa_videos','lupa_settings','lupa_quiz_events','lupa_users','lupa_subscriptions',
    'payment_events','transactions','notifications','lupa_access_overrides',
    'lupa_admin_audit_logs','lupa_email_deliveries','lupa_push_subscriptions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
