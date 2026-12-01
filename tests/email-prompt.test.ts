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

  it("covers requirements, the PPD approach and every question", () => {
    expect(prompt.system).toContain("REQUIREMENTS AND APPROACH");
    expect(prompt.system).toContain("Follow the reviewed PPD");
    expect(prompt.system).toContain("Answer EVERY question or direct request");
    expect(prompt.system).toContain("Use web search");
    expect(prompt.user).toContain("{{job_questions}}");
    expect(prompt.user).toContain("{{job_qusetion_content}}");
    expect(prompt.user).toContain("{{research_notes}}");
    expect(prompt.user).toContain("{{ppd_summary}}");
    expect(prompt.user).toContain("{{ppd_timeline}}");
    expect(prompt.user).toContain("{{ppd_budget}}");
  });

  it("requires live app examples, never reference/documentation pages", () => {
    expect(prompt.system).toContain("live websites or apps");
    expect(prompt.system).toContain("loads and shows a usable live product");
    expect(prompt.system).toContain("case studies, portfolios, reference/roundup lists");
    expect(prompt.system).toContain("API or developer references, help centers");
    expect(prompt.system).toContain("Google Play listing");
    expect(prompt.system).toContain("independent examples of a live workflow");
    expect(prompt.system).toContain("not proof of your own work");
    expect(prompt.system).toContain("omit links and the link lead-in entirely");
  });

  it("requires every email section including hook, personal work, approach, fit, meeting and signature", () => {
    expect(prompt.system).toContain("Include every required body element");
    expect(prompt.system).toContain("Strong one-sentence hook");
    expect(prompt.system).toContain('"My approach would be:"');
    expect(prompt.system).toContain("product-specific quality note");
    expect(prompt.system).toContain('"Why work with me" paragraph');
    expect(prompt.system).toContain("ordered feature/delivery steps");
    expect(prompt.system).toContain("truthful availability");
    expect(prompt.system).toContain("Never quote below USD 25/hour");
    expect(prompt.system).toContain("15-minute meeting");
    expect(prompt.user).toContain("REQUIRED EMAIL CONTENT");
    expect(prompt.user).toContain("The server appends the sender profile signature after the body");
  });

  it("leaves the sign-off to the server", () => {
    expect(prompt.system).toContain("Do not write a sign-off");
    expect(prompt.user).toContain("Do not include {{whatsapp_share_link}}");
  });

  it("applies the required email and live-link rules to older saved prompt overrides", () => {
    const savedOverride = "Write a short pitch. Use case-study and docs links.";
    const enforced = applyEmailDraftPolicy(savedOverride);
    expect(enforced).toContain(EMAIL_DRAFT_POLICY);
    expect(enforced).toContain("why the client should work with you");
    expect(enforced).toContain("Never link blog posts, articles, news, case studies");
    expect(applyEmailDraftPolicy(enforced)).toBe(enforced);
  });
});

/** Keep email prose restrained while allowing the requested links and limited emoji. */
describe("email spam safety", () => {
  it("permits limited heart/hand emoji and at most three verified live links", () => {
    const all = `${DEFAULT_PROMPTS.email_draft.system}\n${DEFAULT_PROMPTS.email_draft.user}`;
    expect(all).toContain("Never use em dashes, en dashes, curly quotes");
    expect(all).toContain("exclamation marks.");
    expect(all).toContain("Up to two relevant heart/hand emoji");
    expect(all).toContain("up to 3 bullets");
    expect(all).not.toContain("at most 2 links");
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

/** Links must be live work, and the email never says what the writer cannot show. */
describe("email research and gap rules", () => {
  const prompt = DEFAULT_PROMPTS.email_draft;
  const all = `${prompt.system}\n${prompt.user}`;
  const emailCtx = { jobTitle: "Phone build", ppd: undefined as never };

  it("asks for live apps, not overview or reference pages, and omits links silently", () => {
    expect(all).toContain("live websites or apps");
    expect(all).toContain("product overviews, marketing, feature, pricing");
    expect(all).toContain("omit links and the link lead-in entirely");
    expect(all).toContain("you built, own, found, or work for the linked app");
  });

  it("bans phrases about what the writer cannot show", () => {
    expect(all).toContain('"I cannot"');
    expect(all).toContain('"no verified"');
    expect(all).toContain("Never write about what you cannot show");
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
