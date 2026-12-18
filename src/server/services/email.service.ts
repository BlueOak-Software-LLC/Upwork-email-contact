import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { SendEmailPayload } from "@/lib/validation/email";
import { ApiError } from "@/server/http/errors";
import { contactsRepo } from "@/server/db/contacts.repo";
import { emailLogsRepo } from "@/server/db/email-logs.repo";
import { senderAccountsRepo } from "@/server/db/sender-accounts.repo";
import { sendViaSmtp } from "@/server/services/smtp.service";
import { resolveEmailProvider } from "@/server/services/email-registry";
import { EmailDeliveryError, type EmailMessage } from "@/server/services/email-providers/types";
import type { SendEmailResult } from "@/types/domain";

const MAX_RECIPIENTS = 20;

export interface SendEmailOptions {
  /** Audit linkage written into `email_logs`. */
  draftId?: string | null;
  proposalId?: string | null;
}

/**
 * The only place that talks to an email provider.
 *
 * Two credential sources:
 *  - `senderAccountId` → SMTP from `public.sender_accounts` (dashboard drafts)
 *  - otherwise          → the env provider (`resend` | `smtp` | `log`)
 *
 * Messages are plain text only: no HTML part, no tracking pixel, no
 * click-rewritten links, no attachments. Those are the features that make
 * cold mail look like marketing, so they are not sent.
 *
 * `EMAIL_PROVIDER=log` is a hard stop, not a fallback: even with a sender
 * account it decrypts nothing and opens no socket, so a staging run cannot mail
 * a real mailbox by accident.
 *
 * One provider call per recipient (no bcc leakage, per-recipient personalising).
 * Order per recipient: **open the audit row → call the provider → stamp the
 * row.** The row must exist before the bytes go out.
 */
export async function sendEmail(
  input: SendEmailPayload,
  options: SendEmailOptions = {},
): Promise<SendEmailResult[]> {
  const env = getServerEnv();
  const recipients = Array.isArray(input.to) ? input.to : [input.to];

  if (recipients.length === 0) throw ApiError.badRequest("`to` must not be empty");
  if (recipients.length > MAX_RECIPIENTS) {
    throw ApiError.badRequest(`At most ${MAX_RECIPIENTS} recipients per request`);
  }

  const account =
    input.senderAccountId && env.EMAIL_PROVIDER !== "log"
      ? await senderAccountsRepo.credentials(input.senderAccountId)
      : null;

  const contact = input.contactId
    ? await contactsRepo.byId(input.contactId).catch(() => null)
    : null;
  if (input.contactId && !contact) {
    throw ApiError.notFound(`Contact ${input.contactId} not found`);
  }

  const text = input.text.trim();
  if (!text) throw ApiError.badRequest("Message body is empty");

  const provider = resolveEmailProvider();
  const from = account?.from ?? env.EMAIL_FROM;
  const results: SendEmailResult[] = [];

  for (const to of recipients) {
    // The audit row exists before the send. A failure here downgrades to a
    // one-statement fallback log; it never blocks mail that is ready to leave.
    let logId: string | null = null;
    if (!input.skipLog) {
      try {
        logId = await emailLogsRepo.open({
          toEmail: to,
          fromEmail: stripDisplayName(from),
          subject: input.subject,
          bodyText: text,
          status: "queued",
          provider: account ? "smtp-account" : provider.name,
          ...(input.contactId ? { contactId: contact?.id ?? null } : {}),
          draftId: options.draftId ?? input.draftId ?? null,
          proposalId: options.proposalId ?? input.proposalId ?? null,
          senderAccountId: input.senderAccountId ?? null,
        });
      } catch (error) {
        logId = null;
        logger.error("email_log_open_failed", {
          to,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const message: EmailMessage = {
      to: [to],
      ...(input.cc?.length ? { cc: input.cc } : {}),
      from,
      ...(input.replyTo || env.EMAIL_REPLY_TO
        ? { replyTo: input.replyTo ?? env.EMAIL_REPLY_TO }
        : {}),
      subject: input.subject,
      text,
      headers: {
        "X-Mailer-Source": "upwork-email-contact",
        ...(input.headers ?? {}),
        ...(contact ? { "X-Contact-Id": contact.id } : {}),
        ...(options.draftId ? { "X-Draft-Id": options.draftId } : {}),
      },
    };

    let row: SendEmailResult;
    try {
      const sent = account
        ? await sendViaSmtp({
            account,
            to: message.to,
            ...(input.cc?.length ? { cc: input.cc } : {}),
            subject: message.subject,
            text: message.text,
            ...(input.replyTo ? { replyTo: input.replyTo } : {}),
            headers: message.headers,
          }).then((r) => ({
            provider: "smtp-account",
            providerMessageId: r.providerMessageId,
          }))
        : await provider.send(message);

      row = {
        id: logId ?? "",
        status: "sent",
        provider: sent.provider,
        providerMessageId: sent.providerMessageId,
        to,
        subject: input.subject,
        createdAt: new Date().toISOString(),
        error: null,
        tracked: false,
        trackingToken: null,
        pixelUrl: null,
      };

      if (logId) {
        await emailLogsRepo.finalize(logId, {
          status: "sent",
          provider: sent.provider,
          providerMessageId: sent.providerMessageId,
          sentAt: row.createdAt,
        });
      } else if (!input.skipLog) {
        row.id = await writeFallbackLog({ row, input, options, contactId: contact?.id ?? null, from, text });
      }
    } catch (error) {
      const reason =
        error instanceof ApiError || error instanceof EmailDeliveryError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Unknown provider failure";
      logger.error("email_send_failed", {
        provider: account ? "smtp-account" : provider.name,
        to,
        reason,
      });
      row = {
        id: logId ?? "",
        status: "failed",
        provider: account ? "smtp-account" : provider.name,
        providerMessageId: null,
        to,
        subject: input.subject,
        createdAt: new Date().toISOString(),
        error: reason,
        tracked: false,
        trackingToken: null,
        pixelUrl: null,
      };
      if (logId) {
        await emailLogsRepo.finalize(logId, {
          status: "failed",
          provider: row.provider,
          error: reason,
        });
      } else if (!input.skipLog) {
        row.id = await writeFallbackLog({ row, input, options, contactId: contact?.id ?? null, from, text });
      }
    }

    if (row.status === "sent" && account) {
      await senderAccountsRepo.incrementSent(account.id);
    }
    results.push(row);
  }

  const delivered = results.filter((r) => r.status === "sent");
  if (delivered.length === 0) {
    throw ApiError.upstream(
      "Email provider rejected every recipient",
      results.map((r) => ({ to: r.to, error: r.error })),
    );
  }

  if (contact && input.updateContact) {
    await contactsRepo.markContacted(contact.id);
  }

  return results;
}

/**
 * The path a database hiccup on `email_logs` takes: the message was still
 * delivered, so try one more time to record it.
 */
async function writeFallbackLog({
  row,
  input,
  options,
  contactId,
  from,
  text,
}: {
  row: SendEmailResult;
  input: SendEmailPayload;
  options: SendEmailOptions;
  contactId: string | null;
  from: string;
  text: string;
}): Promise<string> {
  const id = await emailLogsRepo.create({
    toEmail: row.to,
    fromEmail: stripDisplayName(from),
    subject: input.subject,
    bodyText: text,
    status: row.status,
    provider: row.provider,
    providerMessageId: row.providerMessageId,
    error: row.error,
    sentAt: row.status === "sent" ? row.createdAt : null,
    ...(contactId ? { contactId } : {}),
    draftId: options.draftId ?? input.draftId ?? null,
    proposalId: options.proposalId ?? input.proposalId ?? null,
    senderAccountId: input.senderAccountId ?? null,
  });
  return id ?? `unlogged_${row.to}`;
}

function stripDisplayName(from: string) {
  const match = /<([^>]+)>/.exec(from);
  return (match?.[1] ?? from).trim();
}
