import type { Database } from "@/types/database";

export type LeadConfidence = Database["public"]["Enums"]["lead_confidence"];
export type LeadStatus = Database["public"]["Enums"]["lead_status"];
export type ContactList = Database["public"]["Enums"]["contact_list"];
export type ChannelKind = Database["public"]["Enums"]["channel_kind"];
export type SenderStatus = Database["public"]["Enums"]["sender_status"];
export type DraftStatus = Database["public"]["Enums"]["draft_status"];

export type LeadRow = Database["public"]["Tables"]["leads"]["Row"];
export type LeadContactRow = Database["public"]["Tables"]["lead_contacts"]["Row"];
export type ProposalRow = Database["public"]["Tables"]["proposals"]["Row"];
export type EmailDraftRow = Database["public"]["Tables"]["email_drafts"]["Row"];
export type SenderAccountRow =
  Database["public"]["Tables"]["sender_accounts"]["Row"];

export const LEAD_CONFIDENCES = [
  "HIGH",
  "MEDIUM",
  "LOW",
  "UNIDENTIFIED",
] as const satisfies readonly LeadConfidence[];

export const LEAD_STATUSES = [
  "received",
  "enriched",
  "proposal_ready",
  "draft_created",
  "sent",
  "failed",
  "archived",
] as const satisfies readonly LeadStatus[];

/** The list filters people actually use, derived from the child tables. */
export const LEAD_PIPELINES = ["sent", "both", "doc", "draft"] as const;
export type LeadPipeline = (typeof LEAD_PIPELINES)[number];

export type JsonRecord = Record<string, unknown>;

/** What the scraper/caller may post to `POST /api/leads`. */
export interface LeadJobInformation {
  job_id: string | null;
  job_title: string | null;
  job_url: string | null;
  industry: string | null;
  job_location: string | null;
  company_mentioned: string | null;
}

export interface LeadUpworkClient {
  client_name: string | null;
  location: string | null;
}

export type LeadContactItem = {
  name: string | null;
  role: string | null;
  company: string | null;
  contact_type: string | null;
  contact_value: string | null;
  confidence: string | null;
  notes: string | null;
  reason: string | null;
  source_url: string | null;
  url: string | null;
  type: string | null;
};

export type LeadKeyPerson = {
  name: string | null;
  role: string | null;
  location: string | null;
  confidence: string | null;
  linkedin_url: string | null;
  evidence: string | null;
  source_urls: string[];
};

/** `interface` would deny the implicit index signature that `Json` needs. */
export type LeadContactInformation = {
  verified_contacts: LeadContactItem[];
  potential_contacts: LeadContactItem[];
  company_contact_pages: LeadContactItem[];
  linkedin_profiles: LeadContactItem[];
  social_media_profiles: LeadContactItem[];
};

/** Normalised, fully typed view of the payload. */
export interface NormalizedLead {
  dedupeKey: string;
  jobId: string | null;
  jobTitle: string | null;
  jobUrl: string | null;
  jobLocation: string | null;
  industry: string | null;
  companyMentioned: string | null;
  clientName: string | null;
  clientLocation: string | null;
  jobDescription: string | null;
  overallConfidence: LeadConfidence;
  keyPeople: LeadKeyPerson[];
  contactInformation: LeadContactInformation;
  rawPayload: JsonRecord;
  contacts: NormalizedContact[];
  /** Best email to write to: HIGH-confidence verified first, then potential. */
  primaryEmail: NormalizedContact | null;
}

export interface NormalizedContact {
  listType: ContactList;
  name: string | null;
  role: string | null;
  company: string | null;
  contactType: string | null;
  channel: ChannelKind;
  contactValue: string;
  normalizedValue: string | null;
  confidence: LeadConfidence | null;
  rationale: string | null;
  sourceUrl: string | null;
  isEmail: boolean;
  isPrimary: boolean;
}

export interface IngestResult {
  lead: LeadRow;
  created: boolean;
  /**
   * Set when this payload describes a job already stored: `job_id` or the job
   * link matched an existing row, so nothing was added. The lead in `lead` is
   * the one that was already there.
   */
  duplicate?: { leadId: string; matchedBy: "job_id" | "job_url" | "dedupe_key" };
  contacts: LeadContactRow[];
  emailContacts: LeadContactRow[];
  proposals: ProposalRow[];
  drafts: EmailDraftRow[];
  warnings: string[];
  generation: {
    attempted: number;
    succeeded: number;
    failed: number;
    skipped: boolean;
    reason?: string;
  };
}
