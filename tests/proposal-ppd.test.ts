import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "@pdfme/pdf-lib";
import { generate } from "@pdfme/generator";
import { line, rectangle, text } from "@pdfme/schemas";
import { compileProposalPdfme } from "@/lib/pdfme/compiler";
import {
  DEFAULT_PPD_CLOSING,
  DOC_WORD_TARGET,
<<<<<<< HEAD
  assertPpdShape,
  ppdScheduleWarnings,
=======
>>>>>>> 38a3d0b (update the full logic)
  sanitizeEmail,
  sanitizePpd,
  type ProposalContext,
} from "@/server/services/proposal-sanitize";
<<<<<<< HEAD
import {
  applyPpdPlanningPolicy,
  buildPromptVars,
  DEFAULT_PROMPTS,
  extractQuestions,
  PPD_PLANNING_POLICY,
} from "@/server/services/prompts/proposal.prompt";
import { htmlToText, textToHtml } from "@/server/services/templates";
=======
import { extractQuestions } from "@/server/services/prompts/proposal.prompt";
>>>>>>> 38a3d0b (update the full logic)
import type { ProposalPpd } from "@/types/lead";

const fontPath = (name: string) =>
  fileURLToPath(new URL(`../public/fonts/${name}`, import.meta.url));

function context(overrides: Partial<ProposalContext> = {}): ProposalContext {
  return {
    preparedBy: "Luan Le",
    preparedRole: "Senior Software Engineer",
    senderEmail: "luan@example.com",
    senderPhone: "+84 90 123 4567",
    senderWhatsapp: "https://wa.me/84901234567",
    senderLinkedin: "https://www.linkedin.com/in/luanle",
    website: "https://luanle.dev",
    senderLocation: "Ho Chi Minh City, GMT+7",
    date: "25 November 2026",
    validUntil: "9 December 2026",
    rate: "USD 4,800–6,200, indicative",
    jobTitle: "Support workflow",
    jobReference: "~01abc",
    recipientName: "Hiring team",
    recipientCompany: "Northstar",
    clientName: "Northstar",
    today: "2026-11-25",
    verifiedReferences: [],
    ...overrides,
  };
}

function rawPpd(): Record<string, unknown> {
  return {
    document_title: "Customer support workflow proposal",
    subtitle: "A practical plan for routing and CRM sync.",
    prepared_for: "Hiring team · Northstar",
    rate: "USD 1",
    company: "Secret Agency LLC",
    prepared_by: "Invented Person",
    website: "https://secret-agency.example",
    sections: [
      {
        id: "understanding",
        title: "Project understanding",
        blocks: [{ type: "paragraph", items: ["The queue is manual and slow."] }],
      },
      {
        id: "approach",
        title: "Proposed approach",
        blocks: [{ type: "bullets", items: ["Map the queue", "Design the contract"] }],
      },
    ],
    closing: "Thank you. At [COMPANY], we deliver.",
  };
}

describe("sanitizePpd · sender identity", () => {
  it("stamps the selected sender profile and never prints a company", () => {
    const ppd = sanitizePpd(rawPpd(), context());
    expect(ppd.prepared_by).toBe("Luan Le");
    expect(ppd.prepared_role).toBe("Senior Software Engineer");
    expect(ppd.sender_email).toBe("luan@example.com");
    expect(ppd.sender_phone).toBe("+84 90 123 4567");
    expect(ppd.sender_whatsapp).toContain("wa.me");
    expect(ppd.sender_linkedin).toContain("linkedin.com");
    expect(ppd.sender_website).toBe("https://luanle.dev");
    expect(ppd.sender_location).toContain("Ho Chi Minh");
    expect(ppd.date).toBe("25 November 2026");
    expect(ppd.valid_until).toBe("9 December 2026");
    expect(ppd.rate).toBe("USD 1");
    expect(JSON.stringify(ppd)).not.toContain("Secret Agency");
    expect(JSON.stringify(ppd)).not.toContain("Invented Person");
    expect(JSON.stringify(ppd)).not.toContain("our studio");
    expect(ppd.closing).toBe(DEFAULT_PPD_CLOSING);
  });

  it("removes ChatGPT citation markers from PPD content", () => {
    const ppd = sanitizePpd({
      sections: [{
        title: "Approach",
        blocks: [{
          type: "paragraph",
          items: [
            String.raw`The workflow stays simple. \ue200genui\ue202{"citation":{"ref":"turn691130918view0"}}`,
            `The handoff is clear. \uE200genui\uE202{"citation":{"ref":"turn691130918view1"}}`,
          ],
        }],
      }],
    }, context());
    const text = JSON.stringify(ppd);
    expect(text).toContain("The workflow stays simple.");
    expect(text).toContain("The handoff is clear.");
    expect(text).not.toMatch(/genui|citation|turn691130918view|\\\\u[eE]20[0-2]/i);
  });

  it("keeps long feature-based approaches beyond twelve steps", () => {
    const items = Array.from({ length: 20 }, (_, index) => ({
      title: `Feature ${index + 1}: project milestone`,
      description: `Complete the scoped work and verify the feature ${index + 1} outcome.`,
    }));
    const ppd = sanitizePpd({
      sections: [{
        id: "approach",
        title: "Proposed approach",
        blocks: [{ type: "numberedSteps", items }],
      }],
    }, context());
    const approach = ppd.sections[0]?.blocks[0];
    expect(approach?.type).toBe("numberedSteps");
    if (approach?.type === "numberedSteps") expect(approach.items).toHaveLength(20);
  });

  it("warns when an approach is labeled week by week", () => {
    const ppd = sanitizePpd({
      sections: [{
        id: "approach",
        title: "Proposed approach",
        blocks: [{ type: "numberedSteps", items: [
          { title: "Week 1: Discovery", description: "Confirm scope." },
          { title: "Week 2: Delivery", description: "Complete delivery." },
        ] }],
      }],
    }, context());
    expect(ppdScheduleWarnings(ppd)).toEqual([
      "approach is labeled week by week; use ordered feature or delivery steps instead",
    ]);
  });

  it("uses the model's scope estimate instead of overwriting it with the profile fallback", () => {
    const ppd = sanitizePpd({ ...rawPpd(), rate: "USD 9,000 to 12,000, indicative" }, context());
    expect(ppd.rate).toBe("USD 9,000 to 12,000, indicative");
  });

  it("raises explicit hourly quotes and below-floor ranges without changing fixed totals", () => {
    const ppd = sanitizePpd({ ...rawPpd(), rate: "USD 20 to 24/hour; fixed total USD 2,000" }, context());
    expect(ppd.rate).toBe("USD 25/hour; fixed total USD 2,000");

    const ranged = sanitizePpd({ ...rawPpd(), rate: "USD 20–30/hour; fixed total USD 2,000" }, context());
    expect(ranged.rate).toBe("USD 25 to 30/hour; fixed total USD 2,000");
  });

  it("caps runaway sections before layout", () => {
    expect(DOC_WORD_TARGET.max).toBeLessThanOrEqual(900);
    const sections = Array.from({ length: 8 }, (_, index) => ({
      id: `section-${index}`,
      title: `Section ${index + 1}`,
      blocks: [
        {
          type: "paragraph",
          items: [
            "This paragraph explains the work in plain English and names the deliverables, the sequence and the acceptance criteria. ".repeat(8),
          ],
        },
      ],
    }));
    const ppd = sanitizePpd({ sections, closing: "Thank you." }, context());
    expect(ppd.sections.length).toBeLessThanOrEqual(6);
  });
});

<<<<<<< HEAD
describe("ppd_document prompt and gap wording", () => {
  const prompt = DEFAULT_PROMPTS.ppd_document;

  it("forbids gap statements and pins the professional structure", () => {
    expect(prompt.system).toContain("Never write about what you cannot show");
    expect(prompt.system).toContain("Banned wording");
    expect(prompt.system).toContain("at most six sections");
    expect(prompt.system).toContain("ordered numbered sequence of concrete features or delivery steps");
    expect(prompt.system).toContain("Do not label steps by week");
    expect(prompt.system).toContain("near the bottom");
    expect(prompt.system).toContain("Never quote below USD 25/hour");
    expect(prompt.system).toContain("indicative total project budget");
    expect(prompt.system).toContain("Plain ASCII prose and punctuation");
    expect(prompt.system).toContain("Proposed approach");
    expect(prompt.system).toContain("Timeline and investment");
  });

  it("adds job-specific planning rules to older saved prompt overrides", () => {
    const savedOverride = "Use exactly 4 fixed phases and always quote USD 4,800 to 6,200.";
    const enforced = applyPpdPlanningPolicy(savedOverride);
    expect(enforced).toContain(PPD_PLANNING_POLICY);
    expect(enforced).toContain("ordered sequence of concrete features or delivery steps");
    expect(enforced).toContain("week-by-week schedule");
    expect(enforced).toContain("USD 25/hour is");
    expect(applyPpdPlanningPolicy(enforced)).toBe(enforced);
  });

  it("passes supplied screening content through the intentionally misspelled variable", () => {
    const vars = buildPromptVars({
      lead: {
        jobTitle: "Screening job",
        jobDescription: "Can you start Monday?",
        rawPayload: { job_information: { job_qusetion_content: ["Describe a similar implementation.", "What is your hourly rate?"] } },
        contacts: [],
        keyPeople: [],
        overallConfidence: "medium",
      } as unknown as Parameters<typeof buildPromptVars>[0]["lead"],
      recipient: null,
      brand: {
        company: "", website: "", preparedBy: "", title: "", preparedLine: "", senderEmail: "",
        phone: "", whatsapp: "", linkedin: "", location: "", experience: "", skills: "",
        rate: "", signature: [],
      },
      today: "2026-11-30",
      language: "English",
    });
    expect(vars.job_qusetion_content).toContain("Describe a similar implementation.");
    expect(vars.job_qusetion_content).toContain("What is your hourly rate?");
    expect(DEFAULT_PROMPTS.email_draft.user).toContain("{{job_qusetion_content}}");
  });

  it("uses the complete available job post and labels truncation", () => {
    const longPost = `Required feature ${"scope detail ".repeat(2000)}`;
    const vars = buildPromptVars({
      lead: {
        jobTitle: "Scoped project",
        jobDescription: longPost,
        rawPayload: {},
        contacts: [],
        keyPeople: [],
        overallConfidence: "medium",
      } as unknown as Parameters<typeof buildPromptVars>[0]["lead"],
      recipient: null,
      brand: {
        company: "", website: "", preparedBy: "", title: "", preparedLine: "", senderEmail: "",
        phone: "", whatsapp: "", linkedin: "", location: "", experience: "", skills: "",
        rate: "", signature: [],
      },
      today: "2026-11-30",
      language: "English",
    });
    expect(vars.job_description).toContain("Required feature");
    expect(vars.job_description).toContain("[truncated]");
    expect(vars.job_description_chars).toBe(String(longPost.length));
  });

  it("drops sentences about what the writer cannot show and keeps the method", () => {
    const ppd = sanitizePpd(
      {
        sections: [
          {
            id: "approach",
            title: "Proposed approach",
            blocks: [
              {
                type: "paragraph",
                items: [
                  "I cannot share a verified portfolio for this stack. I will build a sample on your tickets in week one.",
                ],
              },
              { type: "bullets", items: ["I have not delivered a CRM sync before", "Map the queue in week one"] },
            ],
          },
        ],
        closing: "Thank you.",
      },
      context(),
    );
    const text = JSON.stringify(ppd.sections);
    expect(text).toContain("week one");
    expect(text).not.toMatch(/cannot|have not|verified portfolio/i);
  });

  it("the example uses first person and plain ASCII", () => {
    const raw = readFileSync(fileURLToPath(new URL("../examples/ppd-example.json", import.meta.url)), "utf8");
    expect(raw).not.toMatch(/\bWe\b/);
    expect(raw).not.toMatch(/[^\x00-\x7F]/);
    const example = JSON.parse(raw) as ProposalPpd;
    expect(ppdScheduleWarnings(example)).toEqual([]);
    const approach = example.sections.find((section) => section.id === "approach");
    expect(approach?.blocks.find((block) => block.type === "numberedSteps")?.type).toBe("numberedSteps");
  });
});

=======
>>>>>>> 38a3d0b (update the full logic)
describe("sanitizeEmail · product links", () => {
  const emailContext = {
    jobTitle: "Support workflow",
    sender: {
      preparedBy: "Luan Le",
      title: "Senior Software Engineer",
      senderEmail: "luan@example.com",
      website: "https://luanle.dev",
<<<<<<< HEAD
      company: "Luan Labs",
      whatsapp: "+84 90 123 4567",
    },
    signature: [
      "Best Regards,",
      "Luan Le",
      "WhatsApp: [+84901234567](https://wa.me/84901234567)",
      "Senior Software Engineer | [Luan Labs](https://luanle.dev)",
    ],
    includeWhatsappContact: true,
=======
    },
    signature: ["Best regards,", "Luan Le", "luan@example.com"],
>>>>>>> 38a3d0b (update the full logic)
  };

  it("removes blogs, review sites and affiliate URLs, keeping official product links", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Support routing",
          content:
            "Hi team,\n\nI built a similar routing layer. See https://medium.com/@x/blog-post and https://www.g2.com/products/linear/reviews. Linear (https://linear.app) fits the queue.",
          similar_products: [
            { name: "Linear", url: "https://linear.app", why: "Issue tracking" },
            { name: "G2 list", url: "https://www.g2.com/products/linear/reviews", why: "Reviews" },
          ],
        },
      },
      emailContext,
    );
    expect(email.content).toContain("https://linear.app");
    expect(email.content).not.toContain("medium.com");
    expect(email.content).not.toContain("g2.com");
    expect(email.similarProducts).toHaveLength(1);
  });

<<<<<<< HEAD
  it("removes citation markers and citation objects from email subjects and bodies", () => {
    const email = sanitizeEmail({
      email: {
        subject: String.raw`Support routing \ue200genui\ue202{"citation":{"ref":"turn691130918view0"}}`,
        content: `Hi team,\n\nI would map the workflow and validate each handoff. ${String.raw`\ue200genui\ue202{"citation":{"ref":"turn691130918view0"}}`}`,
      },
    }, emailContext);
    expect(email.subject).toContain("Upwork - Support routing");
    expect(email.subject).not.toMatch(/genui|citation|turn691130918view/i);
    expect(email.content).not.toMatch(/genui|citation|turn691130918view|\\\\u[eE]20[0-2]/i);
  });

  it("preserves bold and inline product links without storing a signature", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Support routing",
          content: "Hi team,\n\n**Approach:** See [Linear](https://linear.app) for the queue pattern.\n\nLet's discuss.",
        },
      },
      emailContext,
    );
    expect(email.content).toContain("**Approach:**");
    expect(email.content).toContain("[Linear](https://linear.app)");
    expect(email.content).toContain("Best Regards,");
    expect(email.content).toContain("WhatsApp: [+84901234567](https://wa.me/84901234567)");
  });

  it("keeps a bulleted link list as list items and shows each URL once in HTML and text", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Support routing",
          content: [
            "Hi team,",
            "",
            "Live examples for context:",
            "- [https://linear.app](https://linear.app) — queue triage",
            "- https://developers.notion.com/ — database views",
            "",
            "I would map the intake rules first and hand over the runbook at the end.",
          ].join("\n"),
        },
      },
      emailContext,
    );
    expect(email.content).toContain("- [linear.app](https://linear.app)");
    expect(email.content).toContain("- [developers.notion.com](https://developers.notion.com/)");

    const html = textToHtml(email.content);
    expect(html.match(/<li/g)).toHaveLength(2);
    expect(html.match(/https:\/\/linear\.app/g)).toHaveLength(1); // href only; the label is "linear.app"
    expect(html).not.toMatch(/<\/a>\s*https?:\/\//);
    const text = htmlToText(html);
    expect(text.match(/https:\/\/linear\.app/g)).toHaveLength(1);
    expect(text).toContain("- linear.app (https://linear.app)");
  });

  it("keeps the saved email body clean and strips model sign-offs and contact details", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Support routing",
          content: [
            "Hi team,",
            "",
            "Your triage queue needs a clear owner and reliable routing. I would map the intake rules first.",
            "",
            "Then I would build the workflow in stages and validate the handoffs with your team.",
            "",
            "The reviewed proposal is attached as a PDF. Are you available for a short call?",
            "",
            "Best regards,",
            "Luan Le",
            "luan@example.com",
          ].join("\n"),
        },
      },
      emailContext,
    );
    expect(email.content).toContain("Hi team,\n\n");
    expect(email.content).toContain("rules first.\n\nThen I would");
    expect(email.content).toContain("team.\n\nThe reviewed proposal");
    expect(email.content).not.toContain("luan@example.com");
    expect(email.content.match(/Best Regards,/g)).toHaveLength(1);
    expect(email.content).toContain("Luan Le");
    expect(email.content).toContain("WhatsApp: [+84901234567](https://wa.me/84901234567)");
  });

  it("keeps an allowed reference link inline and returns exactly subject/content", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Support routing",
          content:
            "Hi team,\n\nI built a similar routing layer. Linear (https://linear.app) shows the queue pattern I would apply.",
        },
      },
      emailContext,
    );
    expect(email.content).toContain("https://linear.app");
    expect(email.content).toContain("WhatsApp: [+84901234567](https://wa.me/84901234567)");
    expect(Object.keys(email).sort()).toEqual(["content", "subject"]);
  });

  it("rejects source code, documentation and article destinations", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Support routing",
          content: "See [source](https://github.com/acme/project) or [docs](https://docs.linear.app/api), plus https://linear.app/blog/update.",
        },
      },
      emailContext,
    );
    expect(email.content).not.toContain("github.com");
    expect(email.content).not.toContain("docs.linear.app");
    expect(email.content).not.toContain("linear.app/blog");
    expect(email.content).toContain("WhatsApp: [+84901234567](https://wa.me/84901234567)");
  });

  it("does not start a fresh email subject with Re:", () => {
    const email = sanitizeEmail(
      {
        email: {
          subject: "Re: Support routing",
          content: "Hi team,\n\nI built a similar routing layer and would share the plan on a call.",
        },
      },
      emailContext,
    );
    expect(email.subject).toBe("Upwork - Support routing");
  });

  it("does not append the legacy similar_products field to the email", () => {
=======
  it("appends a validated product the model forgot to put inline", () => {
>>>>>>> 38a3d0b (update the full logic)
    const email = sanitizeEmail(
      {
        email: {
          subject: "Support routing",
          content: "Hi team,\n\nI built a similar routing layer and would share the plan on a call.",
          similar_products: [
            { name: "Linear", url: "https://linear.app", why: "Issue tracking for support" },
          ],
        },
      },
      emailContext,
    );
<<<<<<< HEAD
    expect(email.content).not.toContain("https://linear.app");
    expect(email.content.match(/Best Regards,/g)).toHaveLength(1);
    expect(email).not.toHaveProperty("similarProducts");
=======
    expect(email.content).toContain("https://linear.app");
    expect(email.similarProducts[0]?.name).toBe("Linear");
>>>>>>> 38a3d0b (update the full logic)
  });
});

describe("extractQuestions", () => {
  it("finds direct questions and answers them in order", () => {
    expect(
      extractQuestions("Can you start Monday? Do you have React experience?\nWhat is your rate?"),
    ).toEqual([
      "Can you start Monday?",
      "Do you have React experience?",
      "What is your rate?",
    ]);
  });
});

async function render(ppd: ProposalPpd) {
  const compiled = compileProposalPdfme(ppd);
  const bytes = await generate({
    template: compiled.template,
    inputs: compiled.inputs,
    plugins: { text, line, rectangle },
    options: {
      font: {
        SourceSans3: { data: readFileSync(fontPath("SourceSans3-Regular.ttf")), fallback: true },
        SourceSans3Semibold: { data: readFileSync(fontPath("SourceSans3-Semibold.ttf")) },
      },
    },
  });
  return { compiled, pdf: await PDFDocument.load(bytes) };
}

describe("compileProposalPdfme · layout", () => {
  it("renders the example as A4 pages with Source Sans", async () => {
    const example = JSON.parse(
      readFileSync(fileURLToPath(new URL("../examples/ppd-example.json", import.meta.url)), "utf8"),
    ) as ProposalPpd;
    const { compiled, pdf } = await render(example);
    expect(compiled.pages).toBeGreaterThanOrEqual(1);
    expect(pdf.getPageCount()).toBe(compiled.pages);
    expect(JSON.stringify(compiled.inputs)).not.toContain("Secret Agency");
    const names = compiled.template.schemas
      .flat()
      .filter((field) => field.type === "text")
      .map((field) => field.name)
      .sort();
    expect(Object.keys(compiled.inputs[0] ?? {}).sort()).toEqual(names);
    expect(Object.values(compiled.inputs[0] ?? {})).toContain(`Page 1 of ${compiled.pages}`);
  }, 30000);

  it("keeps every page instead of clipping after page two", async () => {
    const sections = Array.from({ length: 8 }, (_, index) => ({
      id: `section-${index}`,
      title: `Section ${index + 1}`,
      blocks: [
        {
          type: "paragraph",
          items: [
            "This paragraph explains the work in plain English and names the deliverables, the sequence and the acceptance criteria. ".repeat(12),
          ],
        },
      ],
    }));
    const ppd = sanitizePpd(rawPpd(), context());
    ppd.sections = sections as ProposalPpd["sections"];
    ppd.closing = "Thank you.";
    const { compiled, pdf } = await render(ppd);
    expect(compiled.pages).toBeGreaterThan(2);
    expect(pdf.getPageCount()).toBe(compiled.pages);
    const values = Object.values(compiled.inputs[0] ?? {});
    expect(values).toContain("Thank you.");
    for (let index = 1; index <= sections.length; index += 1) {
      expect(values).toContain(`SECTION ${index}`);
    }
    compiled.template.schemas.forEach((page, index) => {
      const footer = page.find((field) => field.name.startsWith("footer_page"));
      expect(footer).toBeTruthy();
      expect(compiled.inputs[0]?.[footer?.name ?? ""]).toBe(`Page ${index + 1} of ${compiled.pages}`);
    });
    for (const page of compiled.template.schemas) {
      for (const field of page) {
        expect(field.position.y).toBeGreaterThanOrEqual(0);
        expect(field.position.y + field.height).toBeLessThanOrEqual(297);
        expect(field.position.x).toBeGreaterThanOrEqual(0);
        expect(field.position.x + field.width).toBeLessThanOrEqual(210);
      }
    }
  }, 30000);
});