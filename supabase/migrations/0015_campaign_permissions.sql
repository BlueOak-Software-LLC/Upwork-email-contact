-- Campaign recipients are sendable only with recorded opt-in evidence.
-- An unsubscribe applies across every send path, not only campaign sends.
alter table public.email_logs add column if not exists campaign_id uuid;
create index if not exists email_logs_campaign_id_idx on public.email_logs(campaign_id) where campaign_id is not null;
create table if not exists public.campaign_recipient_permissions (
  email text primary key check (email = lower(email)),
  name text not null default '',
  consented_at timestamptz not null,
  consent_source text not null check (length(trim(consent_source)) > 0),
  evidence text not null check (length(trim(evidence)) > 0),
  suppressed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.campaign_unsubscribe_tokens (
  token_hash text primary key,
  email text not null references public.campaign_recipient_permissions(email) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists campaign_unsubscribe_tokens_email_idx
  on public.campaign_unsubscribe_tokens(email);

-- Count attempted campaign deliveries, not merely successful SMTP results, so
-- concurrent requests and partial provider failures cannot bypass daily caps.
create table if not exists public.campaign_daily_quota (
  sender_account_id uuid not null references public.sender_accounts(id) on delete cascade,
  quota_day date not null,
  reserved integer not null default 0 check (reserved >= 0),
  updated_at timestamptz not null default now(),
  primary key (sender_account_id, quota_day)
);

create or replace function public.reserve_campaign_quota(
  p_sender_account_id uuid,
  p_quota_day date,
  p_requested integer,
  p_daily_limit integer,
  p_campaign_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reserved integer;
  v_existing integer;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'forbidden'; end if;
  if p_requested < 1 or p_requested > 5 or p_daily_limit < 1 or p_campaign_id is null then
    raise exception 'invalid quota request';
  end if;
  select count(*) into v_existing
    from public.email_logs
    where sender_account_id = p_sender_account_id
      and campaign_id is null
      and status in ('sent', 'queued')
      and created_at >= (p_quota_day::timestamp at time zone 'UTC')
      and created_at < ((p_quota_day + 1)::timestamp at time zone 'UTC');
  if v_existing + (
    select coalesce(sum(reserved), 0) from public.campaign_daily_quota
    where sender_account_id = p_sender_account_id and quota_day = p_quota_day
  ) + p_requested > p_daily_limit then
    return jsonb_build_object('allowed', false, 'used', coalesce(v_existing, 0));
  end if;
  insert into public.campaign_daily_quota(sender_account_id, quota_day, reserved)
    values (p_sender_account_id, p_quota_day, 0)
    on conflict (sender_account_id, quota_day) do nothing;
  select reserved into v_reserved
    from public.campaign_daily_quota
    where sender_account_id = p_sender_account_id and quota_day = p_quota_day
    for update;
  if coalesce(v_existing, 0) + coalesce(v_reserved, 0) + p_requested > p_daily_limit then
    return jsonb_build_object('allowed', false, 'used', coalesce(v_existing, 0) + coalesce(v_reserved, 0));
  end if;
  update public.campaign_daily_quota
    set reserved = reserved + p_requested, updated_at = now()
    where sender_account_id = p_sender_account_id and quota_day = p_quota_day
    returning reserved into v_reserved;
  return jsonb_build_object('allowed', true, 'used', v_reserved + coalesce(v_existing, 0));
end;
$$;

revoke all on function public.reserve_campaign_quota(uuid, date, integer, integer, uuid) from public, anon, authenticated;
grant execute on function public.reserve_campaign_quota(uuid, date, integer, integer, uuid) to service_role;

alter table public.campaign_recipient_permissions enable row level security;
alter table public.campaign_unsubscribe_tokens enable row level security;
alter table public.campaign_daily_quota enable row level security;

-- No client policies: service-role access is confined to authenticated API routes.
comment on table public.campaign_recipient_permissions is
  'Explicit email opt-in evidence and cross-route unsubscribe suppression for manual campaigns.';
