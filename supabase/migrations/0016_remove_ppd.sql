-- PPD and PDF generation are removed. The only generated artifact is a
-- plain-text cold email: a human reviews it and clicks send, and follow-ups
-- are deterministic templates queued after the first send.

drop view if exists public.leads_awaiting_recipient;
drop index if exists public.proposals_lead_reviewed_idx;

alter table public.proposals
  drop column if exists ppd,
  drop column if exists ppd_reviewed_at,
  drop column if exists pdf_path,
  drop column if exists pdf_status,
  drop column if exists pdf_generated_at,
  drop column if exists email_html;

-- Only the email_draft LLM job remains.
delete from public.chatgpt_jobs where kind in ('ppd_document', 'follow_up');
alter table public.chatgpt_jobs drop constraint if exists chatgpt_jobs_kind_check;
alter table public.chatgpt_jobs
  add constraint chatgpt_jobs_kind_check check (kind in ('email_draft'));

delete from public.prompt_templates where key in ('ppd_document', 'follow_up');
-- Old email_draft overrides can still contain PPD slots. Remove only those
-- legacy rows so the current job-description-only code default is rendered.
delete from public.prompt_templates
where key = 'email_draft'
  and (
    system_text ilike '%PPD%'
    or user_template ilike '%{{ppd_%'
  );
alter table public.prompt_templates drop constraint if exists prompt_templates_key_check;
alter table public.prompt_templates
  add constraint prompt_templates_key_check check (key in ('email_draft'));
