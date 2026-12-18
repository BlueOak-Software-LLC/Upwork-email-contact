import { ApiError } from "@/server/http/errors";

/**
 * Turns the model's answer into a cold email that is safe to send as plain text.
 *
 * The model is asked for `{ "email": { "subject", "content" } }`. Everything
 * here is deliberately conservative: the body is plain text with no links,
 * markup or tracking, the subject is 1–4 lowercase words, the body is at most
 * 90 words, and the sign-off is always the canonical one from the sender profile.
 */

export const EMAIL_SUBJECT_MAX_WORDS = 4;
export const EMAIL_BODY_MAX_WORDS = 90;
const FALLBACK_SUBJECT = "security question";
const SKIP_TOKEN = "SKIP";

export interface EmailSanitizeContext {
  /** Canonical sign-off lines, e.g. ["Best,", "Jane Doe"]. Always appended. */
  signature: string[];
}

export interface SanitizedEmail {
  subject: string;
  /** Plain-text body including the sign-off. Empty when `skipped`. */
  content: string;
  /** The model judged the job out of scope; nothing should be drafted. */
  skipped: boolean;
  warnings: string[];
}

export function sanitizeEmail(raw: unknown, ctx: EmailSanitizeContext): SanitizedEmail {
  const record = asRecord(raw);
  const email = asRecord(record.email ?? record);
  const rawSubject = typeof email.subject === "string" ? email.subject : "";
  const rawContent = typeof email.content === "string" ? email.content : "";

  if (!rawContent.trim() && !rawSubject.trim()) {
    throw ApiError.badRequest(
      'ChatGPT did not return an email. Ask for the JSON object { "email": { "subject", "content" } } and paste it again.',
    );
  }

  if (rawContent.trim().toUpperCase() === SKIP_TOKEN || rawSubject.trim().toUpperCase() === SKIP_TOKEN) {
    return {
      subject: "",
      content: "",
      skipped: true,
      warnings: ["The job is not security work, so no email was drafted."],
    };
  }

  const warnings: string[] = [];
  const signature = cleanSignature(ctx.signature);
  let body = toPlainText(rawContent, warnings);
  body = stripSignOff(body, signature);
  body = trimToWordLimit(body, EMAIL_BODY_MAX_WORDS, warnings);

  const subject = cleanSubject(rawSubject, warnings);

  return {
    subject,
    content: body ? `${body}\n\n${signature.join("\n")}` : signature.join("\n"),
    skipped: false,
    warnings,
  };
}

/** Lowercase, 1–4 words, no punctuation or prefixes such as "re:". */
export function cleanSubject(value: string, warnings: string[]): string {
  let subject = value
    .normalize("NFKC")
    .replace(/^\s*(re|fwd?)\s*:\s*/gi, "")
    .replace(/[“”"]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = subject.split(" ").filter(Boolean);
  if (words.length > EMAIL_SUBJECT_MAX_WORDS) {
    subject = words.slice(0, EMAIL_SUBJECT_MAX_WORDS).join(" ");
    warnings.push(`The subject was shortened to ${EMAIL_SUBJECT_MAX_WORDS} words.`);
  }
  if (!subject) {
    warnings.push("The subject was empty, so a generic one was used. Edit it before sending.");
    return FALLBACK_SUBJECT;
  }
  return subject;
}

/**
 * Strip everything a plain-text cold email must not carry: markup, markdown
 * links, bare URLs, email addresses and phone numbers. Also normalises
 * punctuation that spam filters react to.
 */
export function toPlainText(value: string, warnings: string[]): string {
  let text = value.normalize("NFKC").replace(/\r\n?/g, "\n");

  text = text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "");
  text = text.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&");

  const beforeLinks = text;
  // Markdown links keep their label, bare URLs and addresses are dropped.
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, "");
  text = text.replace(/\b[\w.+-]+\.(?:com|net|org|io|dev|co|app|ai|me|uk|de|fr|in)\b\S*/gi, "");
  text = text.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "");
  text = text.replace(/\+?\d[\d\s().-]{7,}\d/g, "");
  if (text !== beforeLinks) {
    warnings.push("Links, domains, email addresses or phone numbers were removed from the body.");
  }
  if (/\[[^\]\n]{1,80}\]|\{\{[^}\n]*\}\}/.test(text)) {
    warnings.push("The model left a [placeholder] in the body. Check the draft before sending.");
  }

  // Markdown emphasis, headings, bullets and code fences.
  text = text.replace(/```[\s\S]*?```/g, "").replace(/`/g, "");
  text = text.replace(/\*\*|__/g, "").replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|$)/g, "$1$2");
  text = text.replace(/^\s*#{1,6}\s*/gm, "").replace(/^\s*[-*•]\s+/gm, "");

  // Typography that looks like marketing copy to spam filters.
  text = text
    .replace(/[“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/!+/g, ".")
    .replace(/\$\$+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "");
  if (/\b[A-Z]{4,}\b/.test(text)) {
    text = text.replace(/\b[A-Z]{4,}\b/g, (word) => word.charAt(0) + word.slice(1).toLowerCase());
    warnings.push("ALL CAPS words were lowercased to reduce spam risk.");
  }

  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Remove any sign-off the model wrote itself, plus lines that repeat the
 * canonical signature. The server appends the canonical block afterwards.
 */
export function stripSignOff(body: string, signature: string[]): string {
  const lines = body.split("\n");
  const signatureLines = new Set(signature.map((line) => line.toLowerCase().replace(/[,.]$/, "")));
  while (lines.length) {
    const last = lines[lines.length - 1]!.trim();
    const normalized = last.toLowerCase().replace(/[,.]$/, "");
    if (!last || signatureLines.has(normalized) || /^(best|kind|warm|best regards|kind regards|regards|thanks|thank you|cheers|sincerely)\b[,.]?$/i.test(last)) {
      lines.pop();
      continue;
    }
    break;
  }
  return lines.join("\n").trim();
}

/**
 * Keep whole sentences, in order, while they fit the word budget. Sentences that
 * do not fit are dropped and reported, so the email never ends mid-sentence.
 */
export function trimToWordLimit(body: string, maxWords: number, warnings: string[]): string {
  const words = countWords(body);
  if (words <= maxWords) return body;

  const paragraphs = body.split(/\n\s*\n/);
  const kept: string[] = [];
  let used = 0;
  let dropped = 0;
  for (const paragraph of paragraphs) {
    const sentences = paragraph.match(/[^.!?]+[.!?]*\s*/g) ?? [paragraph];
    const keptSentences: string[] = [];
    for (const sentence of sentences) {
      const count = countWords(sentence);
      if (!count) continue;
      if (used + count <= maxWords) {
        keptSentences.push(sentence.trim());
        used += count;
      } else {
        dropped += 1;
      }
    }
    if (keptSentences.length) kept.push(keptSentences.join(" "));
  }
  warnings.push(
    `The body was ${words} words; it was trimmed to ${maxWords} (${dropped} sentence${dropped === 1 ? "" : "s"} removed). Review the draft.`,
  );
  return kept.join("\n\n").trim();
}

export function countWords(value: string): number {
  return value.split(/\s+/).filter(Boolean).length;
}

function cleanSignature(lines: string[]): string[] {
  const cleaned = lines
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .filter((line) => !/@|https?:\/\/|www\./i.test(line));
  return cleaned.length ? cleaned : ["Best,"];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
