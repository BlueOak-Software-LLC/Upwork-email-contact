import { contactsRepo } from "@/server/db/contacts.repo";
import { draftsRepo } from "@/server/db/outreach.repo";
import { leadsRepo } from "@/server/db/leads.repo";
import { senderAccountsRepo } from "@/server/db/sender-accounts.repo";
import { logger } from "@/lib/logger";
import { sendDraft } from "@/server/services/draft.service";
import type { EmailDraftRow } from "@/types/lead";

export interface FollowUpRunSummary {
  due: number;
  sent: number;
  cancelled: number;
  deferred: number;
  failed: number;
}

/**
 * Sends queued follow-ups whose time has come. Runs from the scheduler.
 *
 * A follow-up is cancelled, not sent, when the recipient has replied or
 * archived, or when the lead was archived. It is deferred, not failed, when
 * the sender account has reached its daily limit, so it goes out the next run.
 */
export async function sendDueFollowUps({ limit = 50 }: { limit?: number } = {}): Promise<FollowUpRunSummary> {
  const due = await draftsRepo.dueFollowUps(new Date().toISOString(), limit);
  const summary: FollowUpRunSummary = { due: due.length, sent: 0, cancelled: 0, deferred: 0, failed: 0 };
  const defaultAccountId = await senderAccountsRepo.defaultAccountId();

  for (const draft of due) {
    const stop = await stopReason(draft);
    if (stop) {
      await draftsRepo.update(draft.id, { status: "cancelled", error: stop }).catch(() => undefined);
      summary.cancelled += 1;
      continue;
    }

    const accountId = draft.sender_account_id ?? defaultAccountId;
    if (!accountId) {
      await draftsRepo
        .update(draft.id, { status: "failed", error: "No sender account configured" })
        .catch(() => undefined);
      summary.failed += 1;
      continue;
    }

    const account = await senderAccountsRepo.getPublic(accountId);
    if ((await draftsRepo.pendingForSenderToday(accountId)) >= account.daily_limit) {
      summary.deferred += 1;
      continue;
    }

    try {
      await sendDraft(draft.id, { senderAccountId: accountId });
      summary.sent += 1;
    } catch (error) {
      summary.failed += 1;
      logger.warn("follow_up_send_failed", {
        draftId: draft.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  logger.info("follow_ups_run", { ...summary });
  return summary;
}

async function stopReason(draft: EmailDraftRow): Promise<string | null> {
  const lead = await leadsRepo.byId(draft.lead_id);
  if (lead.status === "archived") return "lead archived";
  const contact = await contactsRepo.stopStatusByEmail(draft.to_email);
  if (contact) return `recipient marked ${contact}`;
  return null;
}
