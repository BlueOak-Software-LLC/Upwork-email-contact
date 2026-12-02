-- 0014_sender_last_company.sql
-- Separates the candidate's most recent employer from sender-company branding.

alter table public.sender_accounts
  add column if not exists last_company text;

comment on column public.sender_accounts.last_company is
  'Candidate personal profile: verified most recent employer name, used only on the newest Resume experience entry.';

notify pgrst, 'reload schema';
