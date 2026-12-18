import { getServerEnv } from "@/lib/env";
import { brandConfig } from "@/lib/env-extras";
import { logger } from "@/lib/logger";
import type { Json } from "@/types/database";
import { ApiError } from "@/server/http/errors";
import { leadsRepo } from "@/server/db/leads.repo";
import { proposalsRepo } from "@/server/db/outreach.repo";
import { chatgptJobsRepo, type ChatGptJobRow } from "@/server/db/chatgpt-jobs.repo";
import { sanitizeEmail, type SanitizedEmail } from "@/server/services/email-sanitize";
import {
  applyEmailDraftPolicy,
  buildPromptVars,
  type PromptKey,
  type ProposalBrand,
} from "@/server/services/prompts/proposal.prompt";
import { resolveSenderBrand } from "@/server/services/sender-profile.service";
import { renderPromptPair, resolvePrompt } from "@/server/services/prompts/registry";
import {
  rehydrateNormalizedLead,
  resolveRecipientContact,
  toNormalizedContact,
} from "@/server/services/proposal.service";
import { createDraftForProposal } from "@/server/services/draft.service";
import type { EmailDraftRow, ProposalRow } from "@/types/lead";

/**
 * Cold-email generation through the ChatGPT tab the signed-in user already has.
 * The server only prepares the exact prompt and later validates and stores the
 * answer; no OpenAI/ChatGPT API key exists anywhere in this path.
 */

export type ChatGptJobKind = ChatGptJobRow["kind"];

interface StoredPromptMeta {
  /** Index signature so the object is accepted by the Supabase JSON column. */
  [key: string]: string | number | boolean | null | string[];
  key: PromptKey;
  label: string;
  isDefault: boolean;
  temperature: number;
  maxTokens: number | null;
  unknownVars: string[];
  model: "chatgpt-session";
}

interface EmailJobContext {
  kind: "email_draft";
  contactId: string;
  toEmail: string;
  recipientSource: "lead_contact" | "custom";
  cc: string[] | null;
  senderAccountId: string | null;
  createDraft: boolean;
  brand: ProposalBrand;
}

export interface ChatGptJobDto {
  id: string;
  leadId: string;
  proposalId: string | null;
  contactId: string | null;
  kind: ChatGptJobKind;
  status: ChatGptJobRow["status"];
  label: string;
  system: string;
  prompt: string;
  promptMeta: StoredPromptMeta;
  responseText: string | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export function toChatGptJobDto(row: ChatGptJobRow): ChatGptJobDto {
  const meta = (row.prompt_meta ?? {}) as Partial<StoredPromptMeta>;
  return {
    id: row.id,
    leadId: row.lead_id,
    proposalId: row.proposal_id,
    contactId: row.contact_id,
    kind: row.kind,
    status: row.status,
    label: row.prompt_label,
    system: row.prompt_system,
    prompt: row.prompt_user,
    promptMeta: {
      key: (meta.key ?? row.prompt_key) as PromptKey,
      label: meta.label ?? row.prompt_label,
      isDefault: meta.isDefault ?? true,
      temperature: Number(meta.temperature ?? 0.5),
      maxTokens: meta.maxTokens ?? null,
      unknownVars: meta.unknownVars ?? [],
      model: "chatgpt-session",
    },
    responseText: row.response_text,
    error: row.error,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

export interface PrepareJobInput {
  leadId: string;
  proposalId?: string | null;
  contactId?: string | null;
  toEmail?: string | null;
  cc?: string[] | null;
  senderAccountId?: string | null;
  createDraft?: boolean;
  createdBy?: string;
}

export type PrepareJobResult = { job: ChatGptJobRow; dto: ChatGptJobDto };

export async function prepareChatGptJob(input: PrepareJobInput): Promise<PrepareJobResult> {
  // Never let a job from a closed browser block this lead forever.
  await chatgptJobsRepo.cancelStale(input.leadId);

  const env = getServerEnv();
  const lead = await leadsRepo.byId(input.leadId);
  const { contact, source } = await resolveRecipientContact(input.leadId, {
    contactId: input.contactId,
    toEmail: input.toEmail,
    requireRecipient: true,
  });
  if (!contact) throw ApiError.badRequest("This lead has no email recipient");
  const contacts = await leadsRepo.contacts(input.leadId);
  const proposal = await emailContainer(input.leadId, input.proposalId, contact.id);
  const today = new Date().toISOString().slice(0, 10);
  // A draft may be written from a mailbox other than the lead's default; the
  // selected profile supplies the signature and the experience text.
  const brand = await resolveSenderBrand(input.senderAccountId);
  const prompt = await resolvePrompt("email_draft");
  const rendered = renderPromptPair(
    { ...prompt, system: applyEmailDraftPolicy(prompt.system) },
    buildPromptVars({
      lead: rehydrateNormalizedLead(lead, contacts),
      recipient: toNormalizedContact(contact),
      brand,
      today,
      language: env.PROPOSAL_LANGUAGE,
    }),
  );

  const job = await chatgptJobsRepo.create({
    leadId: input.leadId,
    proposalId: proposal.id,
    contactId: contact.id,
    kind: "email_draft",
    promptKey: prompt.key,
    promptLabel: prompt.label,
    promptSystem: rendered.system,
    promptUser: rendered.user,
    promptMeta: promptMeta(prompt, rendered.unknown),
    context: {
      kind: "email_draft",
      contactId: contact.id,
      toEmail: toNormalizedContact(contact).normalizedValue ?? contact.contact_value,
      recipientSource: source,
      cc: input.cc ?? null,
      senderAccountId: input.senderAccountId ?? null,
      createDraft: input.createDraft !== false,
      brand,
    } as unknown as Json,
    createdBy: input.createdBy ?? "",
  });

  logger.info("chatgpt_email_prepared", {
    jobId: job.id,
    leadId: input.leadId,
    proposalId: proposal.id,
    recipient: contact.contact_value,
  });

  return { job, dto: toChatGptJobDto(job) };
}

export type CompleteJobResult = {
  job: ChatGptJobDto;
  proposal?: ProposalRow;
  email?: SanitizedEmail;
  draft?: EmailDraftRow | null;
  draftError?: string | null;
  recipient?: { email: string; source: "lead_contact" | "custom"; contactId: string };
  warnings: string[];
};

export async function completeChatGptJob(
  jobId: string,
  responseText: string,
): Promise<CompleteJobResult> {
  const answer = responseText.trim();
  if (!answer) throw ApiError.badRequest("Paste the ChatGPT answer before finalising");

  const claimed = await chatgptJobsRepo.claimCompletion(jobId, answer);
  const row = claimed.job;
  logger.info("chatgpt_response_received", {
    jobId,
    leadId: row.lead_id,
    kind: row.kind,
    chars: answer.length,
    claimed: claimed.claimed,
  });
  if (!claimed.claimed) {
    if (row.status === "completed") {
      return { job: toChatGptJobDto(row), warnings: ["this answer was already stored"] };
    }
    if (row.status === "completing") {
      throw ApiError.conflict("This answer is already being stored by another tab");
    }
    throw ApiError.conflict(`This ChatGPT job is ${row.status} and cannot be completed.`);
  }

  let result: CompleteJobResult;
  try {
    const parsed = parseModelJson(answer);
    result = await completeEmail(row, parsed, row.context as unknown as EmailJobContext);
  } catch (error) {
    // The answer was bad or the write failed: give the job back so a corrected
    // paste (or a retry) can claim it again instead of blocking the lead.
    await chatgptJobsRepo.releaseCompletion(row.id).catch(() => undefined);
    throw error;
  }

  const completed = await chatgptJobsRepo.finishCompletion(row.id);
  return { ...result, job: toChatGptJobDto(completed) };
}

async function completeEmail(
  row: ChatGptJobRow,
  parsed: unknown,
  context: EmailJobContext,
): Promise<CompleteJobResult> {
  if (!row.proposal_id) throw ApiError.badRequest("This job has no proposal attached");
  const proposal = await proposalsRepo.byId(row.proposal_id);
  const lead = await leadsRepo.byId(proposal.lead_id);
  const brand = context.brand ?? brandConfig();
  const email = sanitizeEmail(parsed, { signature: brand.signature });
  const warnings = [...email.warnings, ...unknownVarWarnings(row)];

  if (email.skipped) {
    logger.info("chatgpt_email_skipped", { jobId: row.id, leadId: lead.id });
    return { job: toChatGptJobDto(row), warnings };
  }

  const saved = await proposalsRepo.update(proposal.id, {
    email_subject: email.subject,
    email_content: email.content,
    model: "chatgpt-session",
  });

  let draft: EmailDraftRow | null = null;
  let draftError: string | null = null;
  if (context.createDraft !== false) {
    try {
      draft = await createDraftForProposal({
        proposalId: saved.id,
        leadContactId: context.contactId,
        toEmail: context.toEmail,
        recipientSource: context.recipientSource,
        cc: context.cc,
        senderAccountId: context.senderAccountId,
      });
      if (lead.status !== "sent") {
        await leadsRepo.setStatus(saved.lead_id, "draft_created").catch((error) => {
          logger.warn("chatgpt_email_status_failed", {
            jobId: row.id,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      }
    } catch (error) {
      draftError = error instanceof Error ? error.message : String(error);
      logger.warn("chatgpt_email_draft_failed", { jobId: row.id, proposalId: saved.id, error: draftError });
    }
  }

  return {
    job: toChatGptJobDto(row),
    proposal: saved,
    email,
    draft,
    draftError,
    recipient: {
      email: context.toEmail,
      source: context.recipientSource,
      contactId: context.contactId,
    },
    warnings,
  };
}

/**
 * The proposals row is the email container. Reuse the one for this lead and
 * contact (or the requested one), or create an empty container.
 */
async function emailContainer(
  leadId: string,
  proposalId: string | null | undefined,
  contactId: string,
): Promise<ProposalRow> {
  const proposals = await leadsRepo.proposals(leadId);
  if (proposalId) {
    const requested = proposals.find((p) => p.id === proposalId);
    if (!requested) throw ApiError.notFound("This proposal does not belong to the lead");
    return requested;
  }
  const existing = proposals.find((p) => (p.lead_contact_id ?? null) === contactId);
  if (existing) return existing;
  const version = await leadsRepo.nextVersion(contactId, leadId);
  return proposalsRepo.create({
    leadId,
    leadContactId: contactId,
    version,
    model: "chatgpt-session",
    provider: "chatgpt-session",
    usage: null,
  });
}

function promptMeta(
  prompt: Awaited<ReturnType<typeof resolvePrompt>>,
  unknownVars: string[],
): StoredPromptMeta {
  return {
    key: prompt.key,
    label: prompt.label,
    isDefault: prompt.isDefault,
    temperature: prompt.temperature,
    maxTokens: prompt.maxTokens,
    unknownVars,
    model: "chatgpt-session",
  };
}

function unknownVarWarnings(row: ChatGptJobRow): string[] {
  const meta = (row.prompt_meta ?? {}) as Partial<StoredPromptMeta>;
  return meta.unknownVars?.length
    ? [`the prompt left unknown {{variables}} unsubstituted: ${meta.unknownVars.join(", ")}`]
    : [];
}

/**
 * ChatGPT sometimes wraps the JSON in a fence or a sentence. Find the first
 * balanced object, respecting braces inside strings, and parse that.
 */
export function parseModelJson(text: string): unknown {
  const cleaned = repairModelJsonEscapes(
    text
      .replace(/^\s*```(?:json)?\s*/i, "")
      .replace(/\s*```\s*$/i, "")
      .replace(/&#(?:x0*20|0*32);|&nbsp;/gi, " ")
      // Some copied answers add a backslash as a physical line continuation.
      // Remove that marker without touching JSON's literal \\n escape.
      .replace(/\\(?=\r?\n)/g, "")
      .trim(),
  );
  const attempts = [cleaned];
  // A short preamble can itself contain a brace (for example "{JSON} below").
  // Try each opening brace until one yields a complete, parseable object.
  let from = 0;
  for (let candidates = 0; candidates < 25; candidates += 1) {
    const start = cleaned.indexOf("{", from);
    if (start < 0) break;
    const end = balancedEnd(cleaned, start);
    if (end > start) attempts.push(cleaned.slice(start, end + 1));
    from = start + 1;
  }
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt) as unknown;
    } catch {
      // Try the next candidate.
    }
  }
  throw ApiError.badRequest(
    "ChatGPT did not return a JSON answer. Ask it to answer with the requested JSON object, then paste that here.",
  );
}

/** Remove invalid JSON backslashes from copied model output, preserving valid escapes such as \\n and \\\". */
function repairModelJsonEscapes(text: string): string {
  let output = "";
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (!inString) {
      if (char === '"') inString = true;
      // Backslashes outside JSON strings are never valid JSON syntax.
      else if (char === "\\") continue;
      output += char;
      continue;
    }

    if (char === '"') {
      inString = false;
      output += char;
      continue;
    }
    if (char !== "\\") {
      output += char;
      continue;
    }

    const next = text[index + 1] ?? "";
    if ('"\\/bfnrt'.includes(next)) {
      output += char + next;
      index += 1;
      continue;
    }
    if (next === "u" && /^[\da-f]{4}$/i.test(text.slice(index + 2, index + 6))) {
      output += text.slice(index, index + 6);
      index += 5;
      continue;
    }
    // Markdown escapes such as \\( and malformed URL escapes such as https\\://
    // are presentation noise; keep the character and discard only the slash.
  }
  return output;
}

function balancedEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}
