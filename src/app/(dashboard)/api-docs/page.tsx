import { Badge } from "@/components/ui/badge";
import { CodeBlock } from "@/components/ui/code-block";

export const dynamic = "force-dynamic";
export const metadata = { title: "API" };

interface Endpoint {
  method: string;
  path: string;
  title: string;
  params: string;
  sample: string;
  response: string;
}

const ENDPOINTS: Endpoint[] = [
  {
    method: "POST",
    path: "/api/leads",
    title: "Receive an Upwork research payload (stores only)",
    params: "dry=true · refresh=true · senderAccountId=uuid · auto and regenerate are accepted and ignored",
    sample: [
      `curl -s -X POST $APP_URL/api/leads -H "content-type: application/json" \\`,
      `  -H "x-api-key: $API_MASTER_KEY" -d '{`,
      `    "job_information": { "job_id": "02212…", "job_title": "Security Audit for Node API",`,
      `      "job_description": "We need a penetration test of our Node.js API and a review of our auth flow.",`,
      `      "job_url": "https://www.upwork.com/jobs/~02212…", "industry": "Security",`,
      `      "job_location": "Worldwide", "company_mentioned": "Acme Ltd" },`,
      `    "upwork_client": { "client_name": "Acme", "location": "Berlin, Germany" },`,
      `    "key_people": [ { "name": "Jane D.", "role": "CTO", "confidence": "HIGH" } ],`,
      `    "contact_information": {`,
      `      "verified_contacts": [ { "name": "Acme", "contact_type": "Business email",`,
      `        "contact_value": "cto@acme.example", "confidence": "HIGH" } ],`,
      `      "potential_contacts": [], "company_contact_pages": [],`,
      `      "linkedin_profiles": [], "social_media_profiles": [] },`,
      `    "overall_confidence": "HIGH" }'`,
    ].join("\n"),
    response: [
      `Every key is nullable. "" and [] are accepted; an all-null payload is accepted too.`,
      `job_information.job_description is stored verbatim and is what the email prompt reads.`,
      ``,
      `DEDUPE: a payload is the same job when job_id or the job link matches. The link is`,
      `compared in canonical form, so a scrape that sends only the link still finds the lead.`,
      `A duplicate changes nothing and answers:`,
      ``,
      `{ "data": { "lead": { "id": "the stored one", … }, "created": false,`,
      `    "duplicate": { "leadId": "uuid", "matchedBy": "job_id" | "job_url" | "dedupe_key" },`,
      `    "warnings": ["Duplicate of lead … — nothing was added. Post again with refresh…"] } }`,
      ``,
      `A new job stores the lead and its contacts, then stops:`,
      ``,
      `{ "data": { "lead": { "id": "uuid", "status": "enriched" },`,
      `    "created": true, "contacts": [ … ], "emailContacts": [ … ], "warnings": [] } }`,
      ``,
      `Nothing is written by ingest. The email is created when someone runs`,
      `POST /api/leads/:id/generate-email, or writes it by hand with POST /api/leads/:id/drafts.`,
    ].join("\n"),
  },
  {
    method: "GET",
    path: "/api/leads",
    title: "Leads as JSON for the dashboard",
    params: "q · status · pipeline=sent|both|doc|draft · confidence · from · to · page · pageSize · sort · order",
    sample: `curl -s "$APP_URL/api/leads?pipeline=doc&from=2026-11-01T00:00:00Z&sort=created_at&order=desc" -H "x-api-key: $API_MASTER_KEY"`,
    response: [
      `{ "data": [ { "id": "uuid", "job_title": "…", "job_id": "02212…",`,
      `      "overall_confidence": "HIGH", "status": "proposal_ready",`,
      `      "contact_count": 7, "proposal_count": 2, "draft_count": 0 } ],`,
      `  "meta": { "page": 1, "pageSize": 25, "total": 13, "totalPages": 1 } }`,
      ``,
      `Pipeline states come from the counts:`,
      `  sent  = status 'sent'`,
      `  both  = proposal_count > 0 AND draft_count > 0`,
      `  doc   = proposal_count > 0 AND draft_count = 0`,
      `  draft = proposal_count = 0 AND draft_count > 0`,
      `q also matches job_description. from/to filter created_at as ISO instants.`,
    ].join("\n"),
  },
  {
    method: "DELETE",
    path: "/api/leads",
    title: "Remove jobs permanently",
    params: 'body: { ids: ["<lead uuid>", …] } — 1 to 100 exact ids; a filter is never accepted',
    sample: `curl -s -X DELETE $APP_URL/api/leads -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"ids":["$LEAD_ID"]}'`,
    response: [
      `{ "data": { "removed": [ { "id": "uuid", "job_title": "…", "contacts": 3,`,
      `        "proposals": 1, "drafts": 1 } ],`,
      `  "missing": ["uuid that was already gone"], "failed": [],`,
      `  "totals": { "leads": 1, "contacts": 3, "proposals": 1, "drafts": 1 },`,
      `  "kept": { "crm_contacts": "public.contacts rows are not touched",`,
      `            "email_logs": "sent-message audit rows survive with pointers nulled" } } }`,
      ``,
      `Removed: leads, lead_contacts, proposals (email copy), email_drafts.`,
    ].join("\n"),
  },
  {
    method: "GET",
    path: "/api/leads/:id",
    title: "One lead: contacts, email containers, drafts, raw payload",
    params: "id (uuid)",
    sample: `curl -s $APP_URL/api/leads/$LEAD_ID -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "lead": { … }, "contacts": [ … ], "proposals": [ { "id", "emailSubject", "emailContent", "status" } ], "drafts": [ … ], "rawPayload": { … } } }`,
  },
  {
    method: "PATCH",
    path: "/api/leads/:id",
    title: "Change status, or supply a late job_description",
    params: "body: { status?, job_description?, error? } — at least one field",
    sample: `curl -s -X PATCH $APP_URL/api/leads/$LEAD_ID -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"job_description":"Full post text…"}'`,
    response: `{ "data": { "lead", "contacts", "proposals", "drafts", "keyPeople", "contactInformation", "hints": [ … ] } }`,
  },
  {
    method: "DELETE",
    path: "/api/leads/:id",
    title: "Remove one job (same as the bulk route, for one id)",
    params: "id (uuid)",
    sample: `curl -s -X DELETE $APP_URL/api/leads/$LEAD_ID -H "x-api-key: $API_MASTER_KEY" -o /dev/null -w "%{http_code}\\n"`,
    response: `204 No Content`,
  },
  {
    method: "POST",
    path: "/api/leads/:id/read",
    title: "Mark a lead as read",
    params: "id (uuid)",
    sample: `curl -s -X POST $APP_URL/api/leads/$LEAD_ID/read -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "read_at": "…" } }`,
  },
  {
    method: "POST",
    path: "/api/leads/:id/generate-email",
    title: "STEP 1 — prepare the cold-email prompt for the signed-in ChatGPT tab",
    params: "body (all optional): { proposalId?, contactId?, toEmail?, cc?, senderAccountId? }",
    sample: `curl -s -X POST $APP_URL/api/leads/$LEAD_ID/generate-email -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"toEmail":"cto@acme.example"}'`,
    response: [
      `{ "data": { "job": { "id", "kind": "email_draft", "status": "queued", "system", "user", … } },`,
      `  "next": "Run the prompt in ChatGPT, then POST /api/chatgpt/jobs/:id/complete with the answer" }`,
      ``,
      `No model is called here. The ChatGPT tab writes the answer; the server parses and sanitises it.`,
    ].join("\n"),
  },
  {
    method: "GET",
    path: "/api/leads/:id/drafts",
    title: "Every draft on the lead",
    params: "id (uuid)",
    sample: `curl -s $APP_URL/api/leads/$LEAD_ID/drafts -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "drafts": [ { "id", "subject", "body_text", "to_email", "status", "purpose" } ] } }`,
  },
  {
    method: "POST",
    path: "/api/leads/:id/drafts",
    title: "Write the email yourself (no model call)",
    params: 'body: { toEmail, cc?, subject, bodyText, proposalId?, senderAccountId? }',
    sample: `curl -s -X POST $APP_URL/api/leads/$LEAD_ID/drafts -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"toEmail":"cto@acme.example","subject":"pen test","bodyText":"Hi Jane,\\n\\nWould a short call help?\\n\\nBest,\\nLuan"}'`,
    response: `{ "data": { "draft": { "id", "status": "draft" }, "recipient": { "email", "contactId", "source": "custom" } } }`,
  },
  {
    method: "PATCH",
    path: "/api/proposals/:id",
    title: "Hand-edit the cold email before it is sent",
    params: "body: { emailSubject?, emailContent? } — at least one field",
    sample: `curl -s -X PATCH $APP_URL/api/proposals/$PROPOSAL_ID -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"emailSubject":"security audit"}'`,
    response: `{ "data": { "proposal": { "id", "email_subject", "email_content" }, "warnings": [], "lead": { … } } }`,
  },
  {
    method: "GET",
    path: "/api/proposals/:id",
    title: "One email container with its stored copy",
    params: "id (uuid)",
    sample: `curl -s $APP_URL/api/proposals/$PROPOSAL_ID -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "proposal": { "id", "email_subject", "email_content", "status" } } }`,
  },
  {
    method: "GET",
    path: "/api/drafts/:id",
    title: "One draft (subject, body, recipient, sender)",
    params: "id (uuid)",
    sample: `curl -s $APP_URL/api/drafts/$DRAFT_ID -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "draft": { "id", "subject", "body_text", "to_email", "cc", "status", "sender_account_id" } } }`,
  },
  {
    method: "PATCH",
    path: "/api/drafts/:id",
    title: "Edit a draft before sending",
    params: "body: { subject?, bodyText?, toEmail?, cc?, senderAccountId?, status?: draft|queued|cancelled }",
    sample: `curl -s -X PATCH $APP_URL/api/drafts/$DRAFT_ID -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"status":"queued"}'`,
    response: `{ "data": { "draft": { … } } }`,
  },
  {
    method: "POST",
    path: "/api/drafts/:id/send",
    title: "STEP 2 — send a reviewed draft (human click)",
    params: "body: {} or { senderAccountId? }",
    sample: `curl -s -X POST $APP_URL/api/drafts/$DRAFT_ID/send -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{}'`,
    response: [
      `{ "data": { "draft": { … }, "account": { … } } }`,
      ``,
      `Sends plain text over SMTP with the stored sender account, writes an email_logs row, moves the`,
      `lead to 'sent', and queues follow-ups on days 1, 4, 9 and 15.`,
    ].join("\n"),
  },
  {
    method: "POST",
    path: "/api/chatgpt/jobs",
    title: "Prepare a prompt for the signed-in ChatGPT tab",
    params: "body: { leadId, kind: 'email_draft', proposalId?, contactId?, toEmail?, cc?, senderAccountId? }",
    sample: `curl -s -X POST $APP_URL/api/chatgpt/jobs -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"leadId":"$LEAD_ID","kind":"email_draft"}'`,
    response: `{ "data": { "job": { "id", "kind": "email_draft", "status": "queued" } } }`,
  },
  {
    method: "GET",
    path: "/api/chatgpt/jobs",
    title: "Transcript of ChatGPT jobs for one lead",
    params: "leadId=uuid (required)",
    sample: `curl -s "$APP_URL/api/chatgpt/jobs?leadId=$LEAD_ID" -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "jobs": [ { "id", "kind", "status" } ] } }`,
  },
  {
    method: "GET",
    path: "/api/chatgpt/jobs/:id",
    title: "One ChatGPT job",
    params: "id (uuid)",
    sample: `curl -s $APP_URL/api/chatgpt/jobs/$JOB_ID -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "job": { "id", "status", "kind", "lead_id" } } }`,
  },
  {
    method: "POST",
    path: "/api/chatgpt/jobs/:id/start",
    title: "Extension: mark a job as running",
    params: "id (uuid)",
    sample: `curl -s -X POST $APP_URL/api/chatgpt/jobs/$JOB_ID/start -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "job": { "id", "status": "running" }, "claimed": true } }`,
  },
  {
    method: "POST",
    path: "/api/chatgpt/jobs/:id/complete",
    title: "Extension: post the raw ChatGPT answer",
    params: "body: { responseText: string }",
    sample: `curl -s -X POST $APP_URL/api/chatgpt/jobs/$JOB_ID/complete -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"responseText":"SUBJECT: security audit\\nBODY: …"}'`,
    response: `{ "data": { "job": { "id", "status": "completed" }, "proposal": { … }, "email": { … } } }`,
  },
  {
    method: "POST",
    path: "/api/chatgpt/jobs/:id/fail",
    title: "Extension: report a failed job",
    params: "body: { error: string }",
    sample: `curl -s -X POST $APP_URL/api/chatgpt/jobs/$JOB_ID/fail -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"error":"Tab closed"}'`,
    response: `{ "data": { "job": { "id", "status": "failed" } } }`,
  },
  {
    method: "POST",
    path: "/api/chatgpt/jobs/:id/cancel",
    title: "Cancel a queued or running job",
    params: "id (uuid)",
    sample: `curl -s -X POST $APP_URL/api/chatgpt/jobs/$JOB_ID/cancel -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "job": { "id", "status": "cancelled" } } }`,
  },
  {
    method: "POST",
    path: "/api/email/send",
    title: "Send one plain-text email through the configured provider",
    params: "body: { to, cc?, subject, text, contactId?, updateContact?, senderAccountId?, replyTo?, headers? }",
    sample: `curl -s -X POST $APP_URL/api/email/send -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"to":"cto@acme.example","subject":"quick question","text":"Hi Jane,\\n\\nWould a short call help?\\n\\nBest,\\nLuan"}'`,
    response: `{ "data": { "provider": "smtp", "requested": 1, "delivered": 1, "failed": 0, "results": [ … ], "message": "Email queued for delivery" } }`,
  },
  {
    method: "GET",
    path: "/api/email",
    title: "Delivery log with engagement (one row per recipient)",
    params: "page · pageSize · status=queued|sent|failed|bounced · to · domain · tracking=untracked|sent|opened|clicked · draftId",
    sample: `curl -s "$APP_URL/api/email?tracking=opened" -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": [ { "id": "…", "to_email": "client@x.com", "status": "sent", "open_count": 3, "click_count": 1, "tracking_state": "opened" } ], "meta": { … } }`,
  },
  {
    method: "GET",
    path: "/api/email/:id",
    title: "One message: delivery row, tracked links, activity timeline",
    params: "id (uuid)",
    sample: `curl -s "$APP_URL/api/email/$LOG_ID" -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "log": { …, "tracking_state": "clicked" }, "links": [ … ], "events": [ … ] } }`,
  },
  {
    method: "GET",
    path: "/api/contacts",
    title: "Manual contact list as JSON",
    params: "q · status=new|contacted|replied|no_reply|archived · source · tag · page · pageSize · sort · order",
    sample: `curl -s "$APP_URL/api/contacts?status=new" -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": [ … ], "meta": { "page": 1, "pageSize": 20, "total": 128, "totalPages": 7 } }`,
  },
  {
    method: "POST",
    path: "/api/contacts",
    title: "Add a contact",
    params: "body: { name, email, company?, role?, status?, source?, tags?, notes? }",
    sample: `curl -s -X POST $APP_URL/api/contacts -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"name":"Jane D.","email":"cto@acme.example"}'`,
    response: `{ "data": { "contact": { "id", "name", "email", "status": "new" } } }`,
  },
  {
    method: "GET",
    path: "/api/contacts/:id",
    title: "One contact",
    params: "id (uuid)",
    sample: `curl -s $APP_URL/api/contacts/$CONTACT_ID -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "contact": { … } } }`,
  },
  {
    method: "PATCH",
    path: "/api/contacts/:id",
    title: "Edit a contact (status, tags, notes …)",
    params: "body: any subset of the create fields",
    sample: `curl -s -X PATCH $APP_URL/api/contacts/$CONTACT_ID -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"status":"replied"}'`,
    response: `{ "data": { "contact": { … } } }`,
  },
  {
    method: "DELETE",
    path: "/api/contacts/:id",
    title: "Delete a contact",
    params: "id (uuid)",
    sample: `curl -s -X DELETE $APP_URL/api/contacts/$CONTACT_ID -H "x-api-key: $API_MASTER_KEY" -o /dev/null -w "%{http_code}\\n"`,
    response: `204 No Content`,
  },
  {
    method: "GET",
    path: "/api/sender-accounts",
    title: "Sending mailboxes (passwords are never returned)",
    params: "—",
    sample: `curl -s $APP_URL/api/sender-accounts -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "accounts": [ { "id", "label", "from_email", "display_name", "smtp_host", "smtp_port", "daily_limit", "is_default", "has_password": true } ] } }`,
  },
  {
    method: "POST",
    path: "/api/sender-accounts",
    title: "Add a sending mailbox",
    params: "body: { label, fromEmail, smtpHost, smtpPort?, smtpSecure?, smtpUser?, smtpPassword, dailyLimit?, isDefault?, displayName?, signature?, … }",
    sample: `curl -s -X POST $APP_URL/api/sender-accounts -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"label":"Studio Gmail","fromEmail":"me@example.com","smtpHost":"smtp.gmail.com","smtpPort":465,"smtpSecure":true,"smtpPassword":"app-password"}'`,
    response: `{ "data": { "account": { "id", "label", "has_password": true } } }`,
  },
  {
    method: "GET",
    path: "/api/sender-accounts/:id",
    title: "One sending mailbox",
    params: "id (uuid)",
    sample: `curl -s $APP_URL/api/sender-accounts/$ID -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "account": { "id", "label", "from_email", "has_password": true } } }`,
  },
  {
    method: "PATCH",
    path: "/api/sender-accounts/:id",
    title: "Edit a sending mailbox (blank password keeps the stored one)",
    params: "body: any subset of the create fields",
    sample: `curl -s -X PATCH $APP_URL/api/sender-accounts/$ID -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"dailyLimit":30}'`,
    response: `{ "data": { "account": { … } } }`,
  },
  {
    method: "DELETE",
    path: "/api/sender-accounts/:id",
    title: "Delete a sending mailbox",
    params: "id (uuid)",
    sample: `curl -s -X DELETE $APP_URL/api/sender-accounts/$ID -H "x-api-key: $API_MASTER_KEY" -o /dev/null -w "%{http_code}\\n"`,
    response: `204 No Content`,
  },
  {
    method: "POST",
    path: "/api/sender-accounts/:id/test",
    title: "SMTP login check (nodemailer verify — sends nothing)",
    params: "—",
    sample: `curl -s -X POST $APP_URL/api/sender-accounts/$ID/test -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "ok": true, "account": "Studio Gmail" } }`,
  },
  {
    method: "GET",
    path: "/api/prompts",
    title: "Prompt templates and the variables they can use",
    params: "—",
    sample: `curl -s $APP_URL/api/prompts -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "prompts": [ { "key": "email_draft", "system", "user", "isDefault", … } ], "variables": [ { "name", "description" } ], "used": [ … ] } }`,
  },
  {
    method: "PUT",
    path: "/api/prompts",
    title: "Save the email prompt",
    params: 'body: { key: "email_draft", systemText, userTemplate, temperature?, maxTokens?, reasoningEffort?, note? }',
    sample: `curl -s -X PUT $APP_URL/api/prompts -H "content-type: application/json" \\\n  -H "x-api-key: $API_MASTER_KEY" -d '{"key":"email_draft","systemText":"…","userTemplate":"…"}'`,
    response: `{ "data": { "prompt": { "key": "email_draft", … } } }`,
  },
  {
    method: "POST",
    path: "/api/prompts/:key/reset",
    title: "Restore the built-in prompt",
    params: "key = email_draft",
    sample: `curl -s -X POST $APP_URL/api/prompts/email_draft/reset -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "prompt": { "key": "email_draft", … }, "reset": true } }`,
  },
  {
    method: "POST",
    path: "/api/maintenance/follow-ups",
    title: "Send follow-ups that are due (day 4, 9, 15 after the first send)",
    params: "Authorization: Bearer $CRON_SECRET (scheduler), x-vercel-cron, or x-api-key",
    sample: `curl -s -X POST $APP_URL/api/maintenance/follow-ups -H "Authorization: Bearer $CRON_SECRET"`,
    response: `{ "data": { "due": 3, "sent": 2, "cancelled": 1, "deferred": 0, "failed": 0 } }`,
  },
  {
    method: "POST",
    path: "/api/maintenance/purge",
    title: "Retention: delete old open/click rows and rebuild counters",
    params: "Authorization: Bearer $CRON_SECRET (scheduler), x-vercel-cron, or x-api-key; body may set { days }",
    sample: `curl -s -X POST $APP_URL/api/maintenance/purge -H "Authorization: Bearer $CRON_SECRET"`,
    response: `{ "data": { "removed": 1842, "before": "2025-11-24T00:00:00.000Z", "days": 365 } }`,
  },
  {
    method: "GET",
    path: "/api/tracking/stats",
    title: "Overview numbers + the effective tracking configuration",
    params: "days (1-365, default 7)",
    sample: `curl -s "$APP_URL/api/tracking/stats?days=14" -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": { "delivered": 24, "tracked": 24, "opens": 41, "clicks": 6, "openRate": 0.625, "clickThroughRate": 0.208, "series": [ … ], "domains": [ … ], "configured": { "enabled": true, "linkTracking": true, "domain": "https://…", "retentionDays": 365 } } }`,
  },
  {
    method: "GET",
    path: "/api/tracking/events",
    title: "Raw event stream (opens are image requests, not proof of reading)",
    params: "page · pageSize · type=open|click|sent|reply|meeting|not_interested · logId",
    sample: `curl -s "$APP_URL/api/tracking/events?type=click" -H "x-api-key: $API_MASTER_KEY"`,
    response: `{ "data": [ { "id": "…", "log_id": "…", "event_type": "click", "occurred_at": "…" } ], "meta": { … } }`,
  },
  {
    method: "POST",
    path: "/api/tracking/outcome",
    title: "Record what the app cannot observe (no mailbox access)",
    params: `body: { "logId": "uuid", "kind": "reply|meeting|not_interested" }`,
    sample: `curl -s -X POST $APP_URL/api/tracking/outcome -H "x-api-key: $API_MASTER_KEY" -H "content-type: application/json" -d '{"logId":"$LOG_ID","kind":"reply"}'`,
    response: `{ "data": { "logId": "…", "eventId": "…", "kind": "reply" } }`,
  },
  {
    method: "GET",
    path: "/api/health",
    title: "Liveness + Supabase probe",
    params: "—",
    sample: `curl -s $APP_URL/api/health`,
    response: `{ "data": { "status": "ok", "emailProvider": "log", "checks": { "supabase": { "ok": true } } } }`,
  },
  {
    method: "GET",
    path: "/o/:token.gif",
    title: "Tracking pixel — no auth, no session, always a 1×1 gif",
    params: "token inside the delivered message",
    sample: `curl -si $APP_URL/o/$TRACKING_TOKEN.gif -A "Mozilla/5.0 (iPhone)" | head -12`,
    response: `HTTP/1.1 200 OK\ncontent-type: image/gif\ncache-control: no-store, no-cache, must-revalidate, private, max-age=0\n\n<43-byte transparent GIF>`,
  },
  {
    method: "GET",
    path: "/c/:token",
    title: "Tracked link redirect — records the click, then 302s",
    params: "token inside the delivered message",
    sample: `curl -si $APP_URL/c/$LINK_TOKEN | head -6`,
    response: `HTTP/1.1 302 Found\nlocation: https://acme.example.com/portfolio\ncache-control: no-store\n\n(unknown token → 404; a destination that fails the guard → 400, and it is never redirected)`,
  },
];

export default function ApiDocsPage() {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-sm font-medium text-muted">Backend API</h2>
        <p className="text-xs text-muted/80">
          Route Handlers under <code>src/app/api/**</code> — the same code runs as Vercel
          server functions. Errors always return{" "}
          <code>{`{ "error": { "code", "message", "details?" } }`}</code>. Auth:{" "}
          <code>x-api-key</code> header (or a signed-in session).
        </p>
      </div>

      <nav className="card flex flex-wrap gap-x-4 gap-y-1 p-4 text-[11px]">
        {ENDPOINTS.map((ep) => (
          <a
            key={ep.method + ep.path}
            href={`#${ep.method}-${ep.path.replace(/[^a-z0-9]/gi, "-")}`}
            className="text-muted transition hover:text-brand"
          >
            {ep.method} {ep.path}
          </a>
        ))}
      </nav>

      {ENDPOINTS.map((ep) => (
        <section
          key={ep.method + ep.path}
          id={`${ep.method}-${ep.path.replace(/[^a-z0-9]/gi, "-")}`}
          className="card scroll-mt-24 space-y-3 p-5"
        >
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={ep.method === "GET" ? "brand" : "warn"}>{ep.method}</Badge>
            <code className="text-sm font-medium">{ep.path}</code>
            <span className="ml-auto text-xs text-muted">{ep.title}</span>
          </div>
          <p className="text-xs text-muted">
            <span className="text-muted/70">params:</span> {ep.params}
          </p>
          <CodeBlock code={ep.sample} label="Copy request" />
          <CodeBlock code={ep.response} label="Copy shape" collapseAt={8} />
        </section>
      ))}
    </div>
  );
}
