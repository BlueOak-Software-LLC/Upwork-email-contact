-- Isolate every application account by its Supabase Auth user id.

create or replace function public.default_account_owner_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid(),
    (select id from auth.users order by created_at, id limit 1)
  )
$$;

alter table public.contacts
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.email_logs
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.sender_accounts
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.leads
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.lead_contacts
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.proposals
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.email_drafts
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.prompt_templates
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.chatgpt_jobs
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.tracked_links
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();
alter table public.tracking_events
  add column if not exists owner_id uuid references auth.users(id) on delete cascade
    default public.default_account_owner_id();

do $$
declare
  legacy_owner uuid;
begin
  select id into legacy_owner from auth.users order by created_at, id limit 1;
  if legacy_owner is null then
    return;
  end if;

  update public.contacts set owner_id = legacy_owner where owner_id is null;
  update public.email_logs set owner_id = legacy_owner where owner_id is null;
  update public.sender_accounts set owner_id = legacy_owner where owner_id is null;
  update public.leads set owner_id = legacy_owner where owner_id is null;
  update public.prompt_templates set owner_id = legacy_owner where owner_id is null;

  update public.lead_contacts c
    set owner_id = l.owner_id from public.leads l
    where c.lead_id = l.id and c.owner_id is null;
  update public.proposals p
    set owner_id = l.owner_id from public.leads l
    where p.lead_id = l.id and p.owner_id is null;
  update public.email_drafts d
    set owner_id = l.owner_id from public.leads l
    where d.lead_id = l.id and d.owner_id is null;
  update public.chatgpt_jobs j
    set owner_id = l.owner_id from public.leads l
    where j.lead_id = l.id and j.owner_id is null;
  update public.tracked_links l
    set owner_id = e.owner_id from public.email_logs e
    where l.log_id = e.id and l.owner_id is null;
  update public.tracking_events e
    set owner_id = log.owner_id from public.email_logs log
    where e.log_id = log.id and e.owner_id is null;
end $$;

create or replace function public.set_data_owner()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  parent_owner uuid;
begin
  if tg_table_name in ('lead_contacts', 'proposals', 'email_drafts', 'chatgpt_jobs') then
    select owner_id into parent_owner from public.leads where id = new.lead_id;
    new.owner_id := parent_owner;
  elsif tg_table_name = 'tracked_links' then
    select owner_id into parent_owner from public.email_logs where id = new.log_id;
    new.owner_id := parent_owner;
  elsif tg_table_name = 'tracking_events' then
    select owner_id into parent_owner from public.email_logs where id = new.log_id;
    new.owner_id := parent_owner;
  elsif tg_table_name = 'email_logs' then
    if new.draft_id is not null then
      select owner_id into parent_owner from public.email_drafts where id = new.draft_id;
    end if;
    if parent_owner is null and new.proposal_id is not null then
      select owner_id into parent_owner from public.proposals where id = new.proposal_id;
    end if;
    if parent_owner is null and new.sender_account_id is not null then
      select owner_id into parent_owner from public.sender_accounts where id = new.sender_account_id;
    end if;
    if parent_owner is null and new.contact_id is not null then
      select owner_id into parent_owner from public.contacts where id = new.contact_id;
    end if;
    new.owner_id := coalesce(parent_owner, auth.uid(), new.owner_id, public.default_account_owner_id());
  elsif auth.uid() is not null then
    new.owner_id := auth.uid();
  else
    new.owner_id := coalesce(new.owner_id, public.default_account_owner_id());
  end if;
  return new;
end $$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'contacts', 'email_logs', 'sender_accounts', 'leads', 'lead_contacts',
    'proposals', 'email_drafts', 'prompt_templates', 'chatgpt_jobs',
    'tracked_links', 'tracking_events'
  ] loop
    execute format('drop trigger if exists set_data_owner on public.%I', table_name);
    execute format(
      'create trigger set_data_owner before insert or update on public.%I
       for each row execute function public.set_data_owner()',
      table_name
    );
  end loop;
end $$;

alter table public.leads drop constraint if exists leads_dedupe_key_key;
create unique index if not exists leads_owner_dedupe_key
  on public.leads (owner_id, dedupe_key);
drop index if exists public.contacts_email_lower_key;
create unique index if not exists contacts_owner_email_lower_key
  on public.contacts (owner_id, lower(email));
drop index if exists public.sender_accounts_email_lower;
create unique index if not exists sender_accounts_owner_email_lower
  on public.sender_accounts (owner_id, lower(from_email));
drop index if exists public.sender_accounts_single_default;
create unique index if not exists sender_accounts_owner_single_default
  on public.sender_accounts (owner_id) where is_default;
alter table public.prompt_templates drop constraint if exists prompt_templates_pkey;
create unique index if not exists prompt_templates_owner_key
  on public.prompt_templates (owner_id, key);

create index if not exists contacts_owner_idx on public.contacts (owner_id);
create index if not exists email_logs_owner_idx on public.email_logs (owner_id);
create index if not exists sender_accounts_owner_idx on public.sender_accounts (owner_id);
create index if not exists leads_owner_idx on public.leads (owner_id);
create index if not exists chatgpt_jobs_owner_idx on public.chatgpt_jobs (owner_id);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'contacts', 'email_logs', 'sender_accounts', 'leads', 'lead_contacts',
    'proposals', 'email_drafts', 'prompt_templates', 'chatgpt_jobs',
    'tracked_links', 'tracking_events'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists account_owner_all on public.%I', table_name);
    execute format(
      'create policy account_owner_all on public.%I for all to authenticated
       using (owner_id = (select auth.uid()))
       with check (owner_id = (select auth.uid()))',
      table_name
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
  end loop;
end $$;

alter view public.lead_list set (security_invoker = true);
grant select on public.lead_list to authenticated;
alter view public.lead_pipeline set (security_invoker = true);
grant select on public.lead_pipeline to authenticated;
alter view public.contact_funnel set (security_invoker = true);
grant select on public.contact_funnel to authenticated;
