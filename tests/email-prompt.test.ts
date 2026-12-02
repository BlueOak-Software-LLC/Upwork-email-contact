import { describe, expect, it } from "vitest";

import {
  applyEmailDraftPolicy,
  DEFAULT_PROMPTS,
  EMAIL_DRAFT_POLICY,
} from "@/server/services/prompts/proposal.prompt";
import { plainEmailText, sanitizeEmail } from "@/server/services/proposal-sanitize";

/** The email step has an exact, machine-readable contract. */
describe("email draft prompt", () => {
  const prompt = DEFAULT_PROMPTS.email_draft;
  const all = `${prompt.system}\n${prompt.user}`;

  it("asks for exactly the nested email object", () => {
    expect(all).toContain('{ "email": { "subject": string, "content": string } }');
    expect(all).not.toContain("similar_products");
  });

  it("uses the complete job post, PPD commitments and all client questions", () => {
    expect(prompt.system).toContain("JOB-SPECIFIC PROPOSAL");
    expect(prompt.system).toContain("Follow the reviewed PPD as the source of truth");
    expect(prompt.system).toContain("Answer every direct question or request");
    expect(prompt.user).toContain("{{job_questions}}");
    expect(prompt.user).toContain("{{job_qusetion_content}}");
    expect(prompt.user).toContain("{{job_description}}");
    expect(prompt.user).toContain("{{ppd_summary}}");
    expect(prompt.user).toContain("{{ppd_timeline}}");
    expect(prompt.user).toContain("{{ppd_budget}}");
  });

  it("grounds the proposal in the job post and avoids invented examples or URLs", () => {
    expect(prompt.system).toContain("Read the complete job post");
    expect(prompt.system).toContain("Do not conduct web searches");
    expect(prompt.system).toContain("Never invent a");
    expect(prompt.system).toContain("reviewed PPD as the source of truth");
    expect(prompt.user).toContain("Post text:");
  });

  it("requires a tailored approach, profile-grounded fit, answers, PPD estimates and a meeting", () => {
    expect(prompt.system).toContain("specific hook");
    expect(prompt.system).toContain('"My approach would be:"');
    expect(prompt.system).toContain("3 to 5 short, ordered bullets");
    expect(prompt.system).toContain("profile-grounded fit");
    expect(prompt.system).toContain("Answer every direct question or request");
    expect(prompt.system).toContain("State the same total timeline and project budget as the reviewed PPD");
    expect(prompt.system).toContain("15-minute call");
    expect(prompt.user).toContain("REQUIRED EMAIL CONTENT");
    expect(prompt.user).toContain("THE SIGN-OFF THE SERVER APPENDS");
  });

  it("leaves the sign-off to the server", () => {
    expect(prompt.system).toContain("Do not write a sign-off");
    expect(prompt.user).toContain("Do not include {{whatsapp_share_link}}");
  });

  it("applies the requirement-led email policy to older saved prompt overrides", () => {
    const savedOverride = "Write a short pitch. Add external links.";
    const enforced = applyEmailDraftPolicy(savedOverride);
    expect(enforced).toContain(EMAIL_DRAFT_POLICY);
    expect(enforced).toContain("Do not conduct web research");
    expect(enforced).toContain("State the same total timeline and project budget as the PPD");
    expect(applyEmailDraftPolicy(enforced)).toBe(enforced);
  });
});

/** Keep email prose restrained while allowing the requested links and limited emoji. */
describe("email spam safety", () => {
  it("keeps email copy clean and avoids unsupported claims or examples", () => {
    const all = `${DEFAULT_PROMPTS.email_draft.system}\n${DEFAULT_PROMPTS.email_draft.user}`;
    expect(all).toContain("Do not conduct web searches");
    expect(all).toContain("Never invent a");
    expect(all).toContain("em/en dashes");
    expect(all).toContain("3 to 5 short, ordered bullets");
    expect(all).not.toContain("Use web search on every draft");
    expect(all).not.toContain("verified live examples");
  });

  it("converts typographic characters, retains limited relevant emoji and keeps letters", () => {
    const text = "Hi \u201cteam\u201d \u2014 the PDF\u2019s ready\u2026 \u2022 item \u2013 2\u20134 \ud83d\ude00 done!";
    expect(plainEmailText(text)).toBe(`Hi "team", the PDF's ready... item-2-4 done.`);
    expect(plainEmailText("Caf\u00e9 \u00a3 50")).toBe("Caf\u00e9 \u00a3 50");
    expect(plainEmailText("Hi \u2764\ufe0f, thanks \ud83d\ude4f and \ud83d\ude00")).toBe("Hi \u2764\ufe0f, thanks \ud83d\ude4f and");
  });

  it("preserves each supplied single newline as its own formatted line", () => {
    const email = sanitizeEmail({
      email: {
        subject: "Project update",
        content: "Hi Sam,\\nI can implement the import flow.\\nI will add validation and targeted tests.\\nThe PDF proposal is attached. Can we meet for 15 minutes this week?",
      },
    }, { jobTitle: "Project update", ppd: undefined as never });
    expect(email.content.split("\n").slice(0, 4)).toEqual([
      "Hi Sam,",
      "I can implement the import flow.",
      "I will add validation and targeted tests.",
      "The PDF proposal is attached. Can we meet for 15 minutes this week?",
    ]);
  });

  it("keeps the exclamation mark inside a link URL", () => {
    expect(plainEmailText("See [Docs](https://example.com/a!b) now!")).toBe("See [Docs](https://example.com/a!b) now.");
  });

  it("cleans copied HTML space entities and Markdown backslashes but preserves newlines", () => {
    expect(plainEmailText(String.raw`&#x20; [Live app]\\(https\\://example.com/app)\\nNext paragraph`))
      .toBe("[Live app](https://example.com/app)\nNext paragraph");
  });

  it("enforces the hourly floor in email text without changing fixed-scope totals", () => {
    const email = sanitizeEmail({
      email: {
        subject: "Project estimate",
        content: "My rate is USD 20 to 30/hour, with an indicative fixed project total of USD 2,000.",
      },
    }, { jobTitle: "Project estimate", ppd: undefined as never });
    expect(email.content).toContain("USD 25 to 30/hour");
    expect(email.content).toContain("USD 2,000");

    const belowFloor = sanitizeEmail({
      email: { subject: "Project estimate", content: "My rate is USD 20/hour." },
    }, { jobTitle: "Project estimate", ppd: undefined as never });
    expect(belowFloor.content).toContain("USD 25/hour");
  });

  it("keeps at most three body links and never emits a dash in the subject or body", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Routing \u2014 help",
          content: [
            "Hi Sam,",
            "",
            "I read your post \u2014 the queue is the hard part.",
            "",
            "- [Routing page](https://example.com/routing)",
            "- [Queue page](https://example.com/queue)",
            "- [Extra page](https://example.com/extra)",
            "",
            "Happy to talk!",
          ].join("\n"),
        },
      },
      { jobTitle: "Routing help", ppd: undefined as never },
    );
    expect(email.content.match(/\]\(https?:\/\//g)).toHaveLength(3);
    expect(email.content).toContain("[Extra page](https://example.com/extra)");
    expect(email.content).not.toMatch(/[\u2012-\u2015\u201C-\u201F\u2018-\u201B]/);
    expect(email.subject).not.toMatch(/\u2014/);
  });
});

/** First emails must stay grounded in the job post, PPD and actual sender profile. */
describe("email requirement and claim rules", () => {
  const prompt = DEFAULT_PROMPTS.email_draft;
  const all = `${prompt.system}\n${prompt.user}`;
  const emailCtx = { jobTitle: "Phone build", ppd: undefined as never };

  it("avoids external examples and requires a PPD-aligned, job-specific approach", () => {
    expect(all).toContain("Do not conduct web searches");
    expect(all).toContain("GitHub, portfolio or other URL");
    expect(all).toContain("requirement-specific feature or delivery step");
    expect(all).toContain("Follow the reviewed PPD as the source of truth");
  });

  it("requires profile-grounded fit without fabricated credentials", () => {
    expect(all).toContain("Never invent clients, employers");
    expect(all).toContain("supplied sender experience and skills");
    expect(all).toContain("concrete delivery plan");
  });

  it("drops gap sentences from the email and keeps the rest", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Phone build",
          content: [
            "Hi Sam,",
            "",
            "I cannot provide substantiated telephone-system examples or verified experience with Twilio. I can build the call flow and handover.",
            "",
            "I have not worked with SIP phones yet. I will test them in week two.",
          ].join("\n"),
        },
      },
      emailCtx,
    );
    expect(email.content).not.toMatch(/cannot|have not|verified experience/i);
    expect(email.content).toContain("I can build the call flow and handover.");
    expect(email.content).toContain("I will test them in week two.");
  });

  it("drops a bullet that is itself a gap statement", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Phone build",
          content: "Hi Sam,\n\n- I cannot show a live SIP example.\n- [Call flow](https://example.com/app): live call flow\n\nThanks.",
        },
      },
      emailCtx,
    );
    expect(email.content).not.toContain("cannot show");
    expect(email.content).toContain("[Call flow](https://example.com/app)");
  });

  it("sends an email with no links instead of failing", () => {
    const email = sanitizeEmail({ email: { subject: "Phone build", content: "Hi Sam,\n\nI can build it in six weeks." } }, emailCtx);
    expect(email.content).toContain("I can build it in six weeks.");
  });

  it("raises explicit hourly email quotes below $25 to the floor", () => {
    const email = sanitizeEmail({
      email: { subject: "Project scope", content: "My rate is USD 20/hour, with a lean fixed-scope estimate." },
    }, { jobTitle: "Project scope", ppd: undefined as never });
    expect(email.content).toContain("USD 25/hour");
    expect(email.content).not.toContain("USD 20/hour");
  });

  it("strips reference, case-study, portfolio and documentation URLs", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Phone build",
          content: [
            "Hi Sam,",
            "",
            "Why this approach fits the workflow:",
            "- [Example](https://vendor.example.com/case-studies/voice): reference",
            "- [Portfolio](https://vendor.example.com/portfolio/app): previous work",
            "- [Docs](https://vendor.example.com/docs/voice): documentation",
            "- [Live app](https://vendor.example.com/app): working call flow",
          ].join("\n"),
        },
      },
      emailCtx,
    );
    expect(email.content).not.toContain("case-studies");
    expect(email.content).not.toContain("/portfolio/");
    expect(email.content).not.toContain("/docs/");
    expect(email.content).toContain("[Live app](https://vendor.example.com/app)");
  });

  it("strips overview and pricing pages, not just blogs", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Phone build",
          content: "Hi Sam,\n\n- [Voice](https://vendor.example.com/voice/features): overview\n- [Pricing](https://vendor.example.com/pricing): plans",
        },
      },
      emailCtx,
    );
    expect(email.content).not.toContain("vendor.example.com");
  });
});
