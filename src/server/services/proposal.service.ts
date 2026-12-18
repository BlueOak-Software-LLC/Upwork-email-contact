import { ApiError } from "@/server/http/errors";
import { leadsRepo } from "@/server/db/leads.repo";
import type { ProposalBrand } from "@/server/services/prompts/proposal.prompt";
import type {
  LeadContactRow,
  LeadRow,
  NormalizedContact,
  NormalizedLead,
} from "@/types/lead";

/**
 * Shared email helpers. Generation itself lives in `chatgpt.service.ts`:
 * a signed-in ChatGPT tab writes the answer, never a server-side model API.
 */

/**
 * Shared recipient resolution: an existing contact by id, the lead's primary
 * email, or a custom address typed by a human (persisted as a manual contact so
 * the lead page still shows where the send went).
 */
export async function resolveRecipientContact(
  leadId: string,
  input: {
    contactId?: string | null;
    toEmail?: string | null;
    /** Set false for lookups that may legitimately find no recipient. */
    requireRecipient?: boolean;
  },
): Promise<{
  contact: LeadContactRow | null;
  source: "lead_contact" | "custom" | "none";
}> {
  const contacts = await leadsRepo.contacts(leadId);
  if (input.contactId) {
    const found = contacts.find((c) => c.id === input.contactId);
    if (!found) throw ApiError.notFound(`Contact ${input.contactId} is not on this lead`);
    if (!found.is_email) throw ApiError.badRequest(`${found.contact_value} is not an email address`);
    return { contact: found, source: "lead_contact" };
  }

  if (input.toEmail) {
    const wanted = input.toEmail.trim().toLowerCase();
    const match = contacts.find(
      (c) => (c.normalized_value ?? c.contact_value).toLowerCase() === wanted,
    );
    if (match) return { contact: match, source: "lead_contact" };
    const { row } = await leadsRepo.upsertManualContact(leadId, wanted);
    return { contact: row, source: "custom" };
  }

  const primary =
    contacts.find((c) => c.is_email && c.is_primary) ?? contacts.find((c) => c.is_email);
  if (!primary) {
    if (input.requireRecipient === false) return { contact: null, source: "none" };
    throw ApiError.badRequest(
      "No recipient: this lead has no email contact and none was typed in",
    );
  }
  return { contact: primary, source: "lead_contact" };
}

/**
 * The prompt wants the fully normalised payload; we stored it as JSONB, so
 * rebuild the minimum fields the prompt uses rather than re-parsing.
 */
export function rehydrateNormalizedLead(
  lead: LeadRow,
  contacts: LeadContactRow[] = [],
): NormalizedLead {
  const raw = (lead.raw_payload ?? {}) as Record<string, unknown>;
  return {
    dedupeKey: lead.dedupe_key,
    jobId: lead.job_id,
    jobTitle: lead.job_title,
    jobUrl: lead.job_url,
    jobLocation: lead.job_location,
    industry: lead.industry,
    companyMentioned: lead.company_mentioned,
    clientName: lead.client_name,
    clientLocation: lead.client_location,
    jobDescription: lead.job_description,
    overallConfidence: lead.overall_confidence,
    keyPeople: (Array.isArray(lead.key_people)
      ? lead.key_people
      : []) as unknown as NormalizedLead["keyPeople"],
    contactInformation: (lead.contact_information ??
      {}) as unknown as NormalizedLead["contactInformation"],
    rawPayload: raw as NormalizedLead["rawPayload"],
    contacts: contacts.map(toNormalizedContact),
    primaryEmail: (() => {
      const primary =
        contacts.find((c) => c.is_email && c.is_primary) ?? contacts.find((c) => c.is_email);
      return primary ? toNormalizedContact(primary) : null;
    })(),
  };
}

export function toNormalizedContact(contact: LeadContactRow): NormalizedContact {
  return {
    listType: contact.list_type,
    name: contact.name,
    role: contact.role,
    company: contact.company,
    contactType: contact.contact_type,
    channel: contact.channel,
    contactValue: contact.contact_value,
    normalizedValue: contact.normalized_value,
    confidence: contact.confidence,
    rationale: contact.rationale,
    sourceUrl: contact.source_url,
    isEmail: contact.is_email,
    isPrimary: contact.is_primary,
  };
}

export type { ProposalBrand };
