import { describe, expect, it } from "vitest";

import {
  applyEmailDraftPolicy,
  DEFAULT_PROMPTS,
  EMAIL_DRAFT_POLICY,
  hasPpdPromptData,
} from "@/server/services/prompts/proposal.prompt";
import { sanitizeEmail, toPlainText } from "@/server/services/email-sanitize";

describe("email draft prompt", () => {
  const prompt = DEFAULT_PROMPTS.email_draft;
  const all = `${prompt.system}\n${prompt.user}`;

  it("generates directly from the job description without PPD data", () => {
    expect(prompt.system).toContain("job description");
    expect(prompt.system).toContain("Never use PPD");
    expect(prompt.system).not.toContain("{{ppd_");
    expect(prompt.user).toContain("{{job_description}}");
    expect(prompt.user).not.toContain("{{ppd_");
  });

  it("defines the requested senior-engineer audience and email structure", () => {
    expect(prompt.system).toContain("Senior Software Engineer");
    expect(prompt.system).toContain("CTO/Technical Founder");
    expect(prompt.system).toContain("Hiring Manager/VP of Engineering");
    expect(prompt.system).toContain("Non-Technical Founder");
    expect(prompt.system).toContain("Paragraph 1");
    expect(prompt.system).toContain("Paragraph 2");
    expect(prompt.system).toContain("Paragraph 3");
    expect(prompt.system).toContain("At most 90 words");
  });

  it("keeps the machine-readable email contract", () => {
    expect(all).toContain('{ "email": { "subject": string, "content": string }, "why": string }');
    expect(prompt.user).toContain("Do not include a sign-off");
  });

  it("adds the direct-job-description policy to older saved overrides", () => {
    const enforced = applyEmailDraftPolicy("Write a short pitch.");
    expect(enforced).toContain(EMAIL_DRAFT_POLICY);
    expect(enforced).toContain("Never use PPD");
    expect(applyEmailDraftPolicy(enforced)).toBe(enforced);
  });

  it("recognizes legacy PPD prompt slots but not the current PPD prohibition", () => {
    expect(
      hasPpdPromptData(
        "Follow the reviewed PPD",
        "THE REVIEWED PPD: {{ppd_summary}}",
      ),
    ).toBe(true);
    expect(
      hasPpdPromptData(
        DEFAULT_PROMPTS.email_draft.system,
        DEFAULT_PROMPTS.email_draft.user,
      ),
    ).toBe(false);
  });
});

describe("email sanitization", () => {
  it("returns plain text with a canonical sign-off and no links", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Stack question",
          content: "Hi Sam,\n\nI noticed your migration to microservices. I can help stabilize it.\n\nWorth a quick note?",
        },
      },
      { signature: ["Best,", "Richard"] },
    );

    expect(email.subject).toBe("stack question");
    expect(email.content).toBe(
      "Hi Sam,\n\nI noticed your migration to microservices. I can help stabilize it.\n\nWorth a quick note?\n\nBest,\nRichard",
    );
  });

  it("removes links and markup while preserving paragraphs", () => {
    expect(
      toPlainText(
        "Hi Sam,\n\nSee [the docs](https://example.com/docs) and **the stack**.\n\nThanks.",
        [],
      ),
    ).toBe('Hi Sam,\n\nSee the docs and the stack.\n\nThanks.');
  });

  it("keeps the body at 90 words", () => {
    const words = Array.from({ length: 120 }, (_, index) => `word${index}`).join(" ");
    const email = sanitizeEmail(
      { email: { subject: "Engineering question", content: words } },
      { signature: ["Best,", "Richard"] },
    );
    expect(email.content.split(/\s+/).length).toBeLessThanOrEqual(94);
    expect(email.warnings.join(" ")).toContain("trimmed to 90");
  });
});
