export interface EmailSignatureProfile {
  name?: string | null;
  role?: string | null;
  company?: string | null;
  website?: string | null;
  /** Sender profile WhatsApp: a phone number or a wa.me link. */
  whatsapp?: string | null;
}

/**
 * The WhatsApp contact from the sender profile only, as `https://wa.me/<digits>`.
 * Returns null when the profile has no usable number.
 */
export function whatsappLink(value?: string | null): { label: string; url: string } | null {
  const raw = value?.trim();
  if (!raw) return null;
  let source = raw;
  try {
    const parsed = new URL(raw);
    if (/(^|\.)(wa\.me|whatsapp\.com)$/i.test(parsed.hostname)) {
      source = decodeURIComponent(parsed.pathname);
    }
  } catch {
    // Not a URL: treat the value as a phone number.
  }
  const digits = source.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return { label: `+${digits}`, url: `https://wa.me/${digits}` };
}

export function emailSignatureLines(profile: EmailSignatureProfile): string[] {
  const contact = whatsappLink(profile.whatsapp);
  const name = profile.name?.trim();
  const role = profile.role?.trim();
  const company = profile.company?.trim().replace(/[\[\]]/g, "");
  const website = safeHttpUrl(profile.website);
  const companyLink = website
    ? `[${company || websiteLabel(website)}](${website})`
    : company;
  const roleCompany = [role, companyLink].filter(Boolean).join(" | ");

  return [
    "Best Regards,",
    name,
    contact ? `WhatsApp: [${contact.label}](${contact.url})` : null,
    roleCompany,
  ].filter((line): line is string => Boolean(line?.trim()));
}

function safeHttpUrl(value?: string | null): string {
  if (!value?.trim()) return "";
  const input = /^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`;
  try {
    const url = new URL(input);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString().replace(/\/$/, "").replace(/\)/g, "%29")
      : "";
  } catch {
    return "";
  }
}

function websiteLabel(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./i, "");
  } catch {
    return value;
  }
}
