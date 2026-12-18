import { z } from "zod";

export const sendEmailSchema = z
  .object({
    to: z.union([
      z.string().trim().toLowerCase().email().max(320),
      z
        .array(z.string().trim().toLowerCase().email().max(320))
        .min(1)
        .max(20),
    ]),
    cc: z
      .array(z.string().trim().toLowerCase().email().max(320))
      .max(10)
      .optional(),
    subject: z.string().trim().min(1).max(300),
    /** Plain text only: no HTML part, no attachments. */
    text: z.string().trim().min(1).max(50_000),
    replyTo: z.string().trim().email().max(320).optional(),
    /** When set, we look the contact up and stamp last_contacted_at. */
    contactId: z.string().uuid().optional(),
    updateContact: z.boolean().default(true),
    /** Skip writing the row to `email_logs` (used by tests/imports). */
    skipLog: z.boolean().default(false),
    /**
     * Send through a stored sender account (`sender_accounts`) instead of the
     * env-based provider — this is how dashboard drafts go out.
     */
    senderAccountId: z.string().uuid().optional(),
    draftId: z.string().uuid().optional(),
    proposalId: z.string().uuid().optional(),
    headers: z.record(z.string(), z.string().max(500)).optional(),
  });

/** Convenience template path: send a canned outreach note to a contact id. */
export const outreachEmailSchema = z.object({
  contactId: z.string().uuid(),
  subject: z.string().trim().min(1).max(300).optional(),
  text: z.string().trim().min(1).max(20_000),
});

export type SendEmailPayload = z.infer<typeof sendEmailSchema>;
export type OutreachPayload = z.infer<typeof outreachEmailSchema>;
