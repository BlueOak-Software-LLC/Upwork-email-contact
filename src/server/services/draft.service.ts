import { draftsRepo, proposalsRepo } from "@/server/db/outreach.repo";
import { emailLogsRepo } from "@/server/db/email-logs.repo";
import { leadsRepo } from "@/server/db/leads.repo";
import { senderAccountsRepo } from "@/server/db/sender-accounts.repo";
import type { Database } from "@/types/database";
import { ApiError } from "@/server/http/errors";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/server/services/email.service";
import { buildThreadHeaders } from "@/server/services/email-threading";
import { brandFromSender } from "@/server/services/sender-profile.service";
import type { EmailDraftRow, ProposalRow } from "@/types/lead";

const DAY_MS = 86_400_000;

/**
 * Follow-up schedule after the first email is sent. Plain text, no links, and
 * no urgency or sales claims, so the messages read as a person following up.
 */
const FOLLOW_UP_STEPS: Array<{ sequence: number; dayOffset: number; body: (greeting: string) => string }> = [
  {
    sequence: 2,
    dayOffset: 1,
    body: (greeting) =>
      `${greeting}

Just bumping this in case it got buried. Would a short call this week be useful?`,
  },
  {
    sequence: 3,
    dayOffset: 4,
    body: (greeting) =>
      `${greeting}

If it helps, I can review the security of your site and send a short written list of what I find. There is no obligation.

Would that be worth a look?`,
  },
  {
    sequence: 4,
    dayOffset: 9,
    body: (greeting) =>
      `${greeting}

If security is not a priority right now, just tell me and I will stop following up. If it is, I can share a short plan.`,
  },
  {
    sequence: 5,
    dayOffset: 15,
    body: (greeting) =>
      `${greeting}

This is my last note. If the timing is off, no problem. Reply whenever it makes sense and I will pick it up from there.`,
  },
];

/**
 * Draft first, send later — a human reviews every first email and clicks send.
 * Follow-ups are queued automatically after that send (see `queueFollowUps`).
 */
export async function createDraftForProposal({
  proposalId,
  leadContactId,
  toEmail,
  cc,
  recipientSource = "lead_contact",
  senderAccountId,
}: {
  proposalId: string;
  leadContactId?: string | null;
  /** Custom address typed by a human; defaults to the contact on the proposal. */
  toEmail?: string | null;
  cc?: string[] | null;
  recipientSource?: "lead_contact" | "custom";
  senderAccountId?: string | null;
}): Promise<EmailDraftRow> {
  const proposal = await proposalsRepo.byId(proposalId);
  const accountId = senderAccountId ?? (await senderAccountsRepo.defaultAccountId());

  const contactId = leadContactId ?? proposal.lead_contact_id;
  if (!contactId) {
    throw ApiError.badRequest("This proposal has no recipient contact attached");
  }

  const contact = await leadsRepo.contactById(contactId);
  const recipient =
    toEmail?.trim().toLowerCase() ?? contact.normalized_value ?? contact.contact_value;
  if (!recipient || !recipient.includes("@")) {
    throw ApiError.badRequest(`${recipient ?? "recipient"} is not an email address`);
  }

  const body = proposal.email_content;

  // Idempotent: re-running generation refreshes the existing draft instead of
  // creating a second one for the same proposal version.
  const existing = await leadsRepo.drafts(proposal.lead_id);
  // Only refresh the FIRST email. A follow-up draft on the same proposal is a
  // separate touch and must never be overwritten by re-running step 2.
  const already = existing.find(
    (d) =>
      d.proposal_id === proposal.id &&
      d.status === "draft" &&
      (d.purpose ?? "initial") === "initial" &&
      (d.sequence ?? 1) === 1,
  );
  if (already) {
    return draftsRepo.update(already.id, {
      to_email: recipient,
      subject: proposal.email_subject,
      body_text: body,
      sender_account_id: accountId ?? already.sender_account_id,
      ...(cc ? { cc: cc as never } : {}),
      recipient_source: recipientSource,
    });
  }

  const lead = await leadsRepo.detail(proposal.lead_id);

  const draft = await draftsRepo.create({
    leadId: proposal.lead_id,
    leadContactId: contactId,
    proposalId: proposal.id,
    senderAccountId: accountId,
    toEmail: recipient,
    subject: proposal.email_subject,
    bodyText: body,
    status: "draft",
    recipientSource,
    sequence: 1,
    parentDraftId: null,
    purpose: "initial",
    ...(cc ? { cc: cc as never } : {}),
  });

  if (lead.lead.status !== "sent") {
    await leadsRepo.setStatus(proposal.lead_id, "draft_created");
  }
  return draft;
}

export async function editDraft(
  id: string,
  patch: {
    subject?: string;
    bodyText?: string;
    toEmail?: string;
    cc?: string[] | null;
    senderAccountId?: string | null;
    status?: "draft" | "queued" | "cancelled";
  },
): Promise<EmailDraftRow> {
  const draft = await draftsRepo.byId(id);
  if (draft.status === "sent") {
    throw ApiError.conflict("This draft has already been sent and can no longer be edited");
  }

  const clean: Database["public"]["Tables"]["email_drafts"]["Update"] = {};
  if (patch.subject !== undefined) clean.subject = patch.subject;
  if (patch.bodyText !== undefined) clean.body_text = patch.bodyText;
  if (patch.toEmail !== undefined) {
    const value = patch.toEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$/.test(value)) {
      throw ApiError.badRequest(`"${patch.toEmail}" is not a valid email address`);
    }
    clean.to_email = value;
    // The address no longer has to come from the payload at all.
    clean.recipient_source = "custom";
  }
  if (patch.cc !== undefined) clean.cc = (patch.cc ?? []) as never;
  if (patch.senderAccountId !== undefined) clean.sender_account_id = patch.senderAccountId;
  if (patch.status !== undefined) clean.status = patch.status;

  if (!Object.keys(clean).length) throw ApiError.badRequest("Nothing to update");
  return draftsRepo.update(id, clean);
}

/** Sends an existing draft over SMTP using the stored sender account. */
/**
 * A follow-up carries the previous message's RFC Message-ID in `In-Reply-To`
 * (and the whole chain in `References`) so mail clients group it with the
 * first email. Subject alone is not reliable: clients use these headers.
 *
 * Threading is a nicety, not a reason to fail a send, so a database read here
 * degrades to a plain `Re:` message instead of blocking the mail.
 */
async function threadHeadersFor(draft: EmailDraftRow): Promise<Record<string, string>> {
  if (draft.purpose !== "follow_up" || !draft.parent_draft_id) return {};
  try {
    const parentIds: string[] = [];
    let parentId: string | null = draft.parent_draft_id;
    for (let depth = 0; parentId && depth < 12; depth += 1) {
      parentIds.push(parentId);
      const parent = await draftsRepo.byId(parentId);
      parentId = parent?.parent_draft_id ?? null;
    }
    return buildThreadHeaders(parentIds, await emailLogsRepo.sentMessageIds(parentIds));
  } catch (error) {
    logger.warn("draft_thread_headers_failed", {
      draftId: draft.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return {};
  }
}

export async function sendDraft(draftId: string, opts: { senderAccountId?: string } = {}) {
  const draft = await draftsRepo.byId(draftId);
  if (draft.status === "sent") throw ApiError.conflict("Draft already sent");
  if (draft.status === "cancelled") throw ApiError.badRequest("Draft was cancelled");

  const accountId =
    opts.senderAccountId ??
    draft.sender_account_id ??
    (await senderAccountsRepo.defaultAccountId());
  if (!accountId) {
    throw ApiError.badRequest(
      "No sender account configured — add one under /settings/senders first.",
    );
  }

  const account = await senderAccountsRepo.getPublic(accountId);
  // Replace any stored sign-off with the selected sender's current profile signature.
  const outgoingText = withSignature(
    draft.body_text,
    brandFromSender(account).signature.join("\n"),
    account.from_email,
  );
  const sentToday = await draftsRepo.pendingForSenderToday(accountId);
  if (sentToday >= account.daily_limit) {
    throw ApiError.rateLimited(3600);
  }

  const threadHeaders = await threadHeadersFor(draft);

  try {
    await sendEmail(
      {
        to: draft.to_email,
        subject: draft.subject,
        text: outgoingText,
        senderAccountId: accountId,
        ...(Object.keys(threadHeaders).length ? { headers: threadHeaders } : {}),
        updateContact: false,
        skipLog: false,
      },
      { draftId: draft.id, proposalId: draft.proposal_id },
    );

    const sentAt = new Date().toISOString();
    await draftsRepo.update(draft.id, {
      status: "sent",
      sender_account_id: accountId,
      sent_at: sentAt,
      error: null,
    });
    await leadsRepo.setStatus(draft.lead_id, "sent");

    // The first email starts the sequence. A failure to queue must not turn a
    // delivered email into a "failed" draft, so it is logged and skipped.
    if (draft.purpose === "initial" && draft.sequence === 1) {
      await queueFollowUps(draft, sentAt).catch((error) =>
        logger.error("draft_follow_up_queue_failed", {
          draftId: draft.id,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }

    logger.info("draft_sent", { draftId: draft.id, to: draft.to_email, account: account.label });
    return { draft: await draftsRepo.byId(draft.id), account };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await draftsRepo
      .update(draft.id, { status: "failed", error: message.slice(0, 900) })
      .catch(() => undefined);
    logger.error("draft_send_failed", { draftId: draft.id, error: message });
    throw error;
  }
}

/**
 * Creates the four queued follow-ups for a thread. Idempotent: a follow-up
 * step that already exists for this first email is left alone.
 */
async function queueFollowUps(initial: EmailDraftRow, sentAt: string): Promise<void> {
  const existing = await draftsRepo.childrenOf(initial.id);
  const queued = new Set(existing.map((draft) => draft.sequence));
  const greeting = await greetingFor(initial);
  const base = new Date(sentAt).getTime();

  for (const step of FOLLOW_UP_STEPS) {
    if (queued.has(step.sequence)) continue;
    await draftsRepo.create({
      leadId: initial.lead_id,
      leadContactId: initial.lead_contact_id,
      proposalId: initial.proposal_id,
      senderAccountId: initial.sender_account_id,
      toEmail: initial.to_email,
      cc: Array.isArray(initial.cc) ? (initial.cc as string[]) : null,
      subject: initial.subject,
      bodyText: step.body(greeting),
      status: "queued",
      recipientSource: initial.recipient_source,
      sequence: step.sequence,
      parentDraftId: initial.id,
      purpose: "follow_up",
      scheduledAt: new Date(base + step.dayOffset * DAY_MS).toISOString(),
    });
  }
}

async function greetingFor(draft: EmailDraftRow): Promise<string> {
  let name: string | null = null;
  if (draft.lead_contact_id) {
    const contact = await leadsRepo.contactById(draft.lead_contact_id).catch(() => null);
    name = contact?.name ?? null;
  }
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Hi ${first},` : "Hi,";
}

function withSignature(content: string, signature?: string | null, senderEmail?: string | null) {
  let normalized = content.replace(/\r\n/g, "\n").trim();
  if (senderEmail) {
    const emailLine = new RegExp(`^.*${escapeRegExp(senderEmail)}.*$`, "gim");
    normalized = normalized.replace(emailLine, "").replace(/\n{3,}/g, "\n\n").trim();
  }

  const lines = normalized.split("\n");
  const closing = /^(best regards|kind regards|warm regards|regards|thanks(?: you)?|sincerely|cheers|best)[,!:.]?$/i;
  const searchFrom = Math.max(0, lines.length - 12);
  for (let index = lines.length - 1; index >= searchFrom; index -= 1) {
    if (closing.test((lines[index] ?? "").trim())) {
      normalized = lines.slice(0, index).join("\n").trimEnd();
      break;
    }
  }
  normalized = normalized.replace(/[\s,;:—-]+(?:best regards|kind regards|warm regards|regards|thanks|thank you|sincerely|cheers|best)[,!:.]?\s*$/i, "").trimEnd();
  if (!signature) return normalized;
  const signoff = signature
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
  if (!signoff) return normalized;
  return `${normalized}\n\n${signoff}`;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type ProposalForRow = ProposalRow;
