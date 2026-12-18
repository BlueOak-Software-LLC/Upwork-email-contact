import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The email service deliberately sends plain text only. Tracking pixels,
 * HTML, rewritten links and attachments are not added to cold emails.
 */

const calls: string[] = [];
const open = vi.fn(async (_input: unknown) => "log-1");
const finalize = vi.fn(async (_id: string, _result: unknown) => true);
const create = vi.fn(async (_input: unknown) => "log-2");
const providerSend = vi.fn(async (_message: unknown) => ({
  provider: "resend" as const,
  providerMessageId: "<rs-1>",
}));

vi.mock("@/server/db/email-logs.repo", () => ({
  emailLogsRepo: {
    open: async (input: unknown) => {
      calls.push("open");
      return open(input);
    },
    finalize: async (id: string, result: unknown) => {
      calls.push("finalize");
      return finalize(id, result);
    },
    create: async (input: unknown) => {
      calls.push("create");
      return create(input);
    },
  },
}));

vi.mock("@/server/db/sender-accounts.repo", () => ({
  senderAccountsRepo: {
    credentials: vi.fn(async () => null),
    incrementSent: vi.fn(async () => undefined),
    defaultAccountId: vi.fn(async () => null),
    getPublic: vi.fn(async () => null),
  },
}));

vi.mock("@/server/db/contacts.repo", () => ({
  contactsRepo: {
    byId: vi.fn(async () => null),
    markContacted: vi.fn(async () => undefined),
  },
}));

vi.mock("@/server/services/email-registry", () => ({
  resolveEmailProvider: () => ({
    name: "resend",
    send: async (message: unknown) => {
      calls.push("provider");
      return providerSend(message);
    },
  }),
}));

vi.mock("@/server/services/smtp.service", () => ({
  sendViaSmtp: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const BASE_ENV: Record<string, string> = {
  NEXT_PUBLIC_SUPABASE_URL: "https://test.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-long-enough",
  SUPABASE_SERVICE_ROLE_KEY: "secret-key-long-enough-here",
  RESEND_API_KEY: "fake-key-for-tests-only",
  EMAIL_PROVIDER: "resend",
  EMAIL_FROM: "Outreach <hello@example.com>",
};

async function loadService(overrides: Record<string, string> = {}) {
  vi.resetModules();
  Object.assign(process.env, BASE_ENV, { NODE_ENV: "test" }, overrides);
  return (await import("@/server/services/email.service")).sendEmail;
}

const message = (over: Record<string, unknown> = {}) =>
  ({
    to: "client@example.com",
    subject: "Engineering question",
    text: "Hi Sam,\n\nI noticed your migration.",
    updateContact: false,
    skipLog: false,
    ...over,
  }) as never;

beforeEach(() => {
  calls.length = 0;
  open.mockClear();
  finalize.mockClear();
  create.mockClear();
  providerSend.mockClear();
  open.mockResolvedValue("log-1");
  finalize.mockResolvedValue(true);
  create.mockResolvedValue("log-2");
  providerSend.mockResolvedValue({
    provider: "resend",
    providerMessageId: "<rs-1>",
  });
});

describe("plain-text email delivery", () => {
  it("opens the audit row before calling the provider", async () => {
    const sendEmail = await loadService();
    const results = await sendEmail(message());

    expect(calls).toEqual(["open", "provider", "finalize"]);
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({
        toEmail: "client@example.com",
        status: "queued",
        provider: "resend",
      }),
    );
    expect(results[0]).toEqual(
      expect.objectContaining({
        tracked: false,
        trackingToken: null,
        pixelUrl: null,
      }),
    );
  });

  it("sends only the plain-text body and never adds HTML or tracking", async () => {
    const sendEmail = await loadService();
    await sendEmail(message());

    expect(providerSend).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "Hi Sam,\n\nI noticed your migration.",
      }),
    );
    const sent = providerSend.mock.calls[0]![0] as Record<string, unknown>;
    expect(sent).not.toHaveProperty("html");
    expect(sent).not.toHaveProperty("attachments");
  });

  it("sends each recipient separately without a tracking pixel", async () => {
    const sendEmail = await loadService();
    const results = await sendEmail(
      message({ to: ["a@example.com", "b@example.com"] }),
    );

    expect(providerSend).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(2);
    expect(results.every((result) => result.tracked === false)).toBe(true);
  });

  it("does not write an audit row when skipLog is requested", async () => {
    const sendEmail = await loadService();
    await sendEmail(message({ skipLog: true }));

    expect(calls).toEqual(["provider"]);
  });

  it("marks a rejected send failed and throws", async () => {
    const sendEmail = await loadService();
    providerSend.mockRejectedValueOnce(new Error("mailbox unavailable"));

    await expect(sendEmail(message())).rejects.toThrow(/rejected every recipient/);
    expect(finalize).toHaveBeenCalledWith(
      "log-1",
      expect.objectContaining({
        status: "failed",
        error: "mailbox unavailable",
      }),
    );
  });
});
