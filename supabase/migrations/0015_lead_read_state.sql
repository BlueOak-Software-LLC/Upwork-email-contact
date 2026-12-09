alter table public.leads
  add column if not exists read_at timestamptz default now();

-- Existing leads get a timestamp from the temporary default; newly inserted
-- leads stay unread because the column is nullable and has no default.
alter table public.leads
  alter column read_at drop default;

drop view public.lead_list;

create view public.lead_list with (security_invoker = true) as
select
  l.*,
  (select count(*)::int from public.lead_contacts c where c.lead_id = l.id) as contact_count,
  (select count(*)::int from public.proposals p where p.lead_id = l.id) as proposal_count,
  (select count(*)::int from public.email_drafts d where d.lead_id = l.id) as draft_count
from public.leads l;

comment on view public.lead_list is
  'Leads with contact/proposal/draft counts — filterable by pipeline state, sorted by created_at';

revoke all on public.lead_list from public, anon;
grant select on public.lead_list to service_role, authenticated;
