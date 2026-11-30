import { describe, expect, it } from "vitest";
import { emailSignatureLines } from "@/lib/email-signature";
import { updateContactSchema } from "@/lib/validation/contact";
import { createSenderAccountSchema, updateSenderAccountSchema } from "@/lib/validation/outreach";

describe("sender account validation", () => {
  it("keeps create defaults for a new mailbox", () => {
    const parsed = createSenderAccountSchema.parse({
      label: "Gmail",
      fromEmail: "luan@example.com",
      smtpHost: "smtp.gmail.com",
      smtpPassword: "app-password",
    });
    expect(parsed.smtpPort).toBe(587);
    expect(parsed.smtpSecure).toBe(false);
    expect(parsed.dailyLimit).toBe(50);
    expect(parsed.isDefault).toBe(false);
  });

  it("does not reset SMTP settings when only the profile is patched", () => {
    const parsed = updateSenderAccountSchema.parse({
      roleTitle: "Senior Software Engineer",
      experienceSummary: "Built React and Node products.",
    });
    expect(parsed).toEqual({
      roleTitle: "Senior Software Engineer",
      experienceSummary: "Built React and Node products.",
    });
    expect(parsed).not.toHaveProperty("smtpPort");
    expect(parsed).not.toHaveProperty("smtpSecure");
    expect(parsed).not.toHaveProperty("dailyLimit");
    expect(parsed).not.toHaveProperty("isDefault");
  });
});

describe("canonical email signature", () => {
  it("uses only the sender profile WhatsApp number as a digits-only wa.me link", () => {
    expect(emailSignatureLines({
      name: "Luan Le",
      role: "Senior Software Engineer",
      company: "Luan Labs",
      website: "https://luanle.dev/",
      whatsapp: "https://wa.me/84 (90) 123-4567?text=hello",
    })).toEqual([
      "Best Regards,",
      "Luan Le",
      "WhatsApp: [+84901234567](https://wa.me/84901234567)",
      "Senior Software Engineer | [Luan Labs](https://luanle.dev)",
    ]);
  });

  it("does not invent a WhatsApp link when the profile has no number", () => {
    expect(emailSignatureLines({
      name: "Luan Le",
      role: "Engineer",
      company: "Luan Labs",
      website: "javascript:alert(1)",
    })).toEqual([
      "Best Regards,",
      "Luan Le",
      "Engineer | Luan Labs",
    ]);
  });
});

describe("contact PATCH validation", () => {
  it("leaves status, source and tags alone when only notes change", () => {
    expect(updateContactSchema.parse({ notes: "called twice" })).toEqual({
      notes: "called twice",
    });
  });
});