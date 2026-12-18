export interface EmailSignatureProfile {
  name?: string | null;
}

/**
 * The sign-off appended to every email: a plain "Best," and the sender's name.
 * No links, phone numbers or company details — those are common spam signals.
 */
export function emailSignatureLines(profile: EmailSignatureProfile): string[] {
  const name = profile.name?.trim().replace(/[\[\]<>]/g, "");
  return ["Best,", name].filter((line): line is string => Boolean(line?.trim()));
}
