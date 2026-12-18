import { withApi } from "@/server/http/handler";
import { ok } from "@/server/http/responses";
import { requireApiKey } from "@/server/http/auth";
import { parseOrThrow } from "@/server/http/errors";
import { sendDraftSchema } from "@/lib/validation/outreach";
import { sendDraft } from "@/server/services/draft.service";
import { requireParamId } from "@/server/http/id";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Route params: `withApi<P>` wraps P as `{ params: Promise<P> }`. */
type Ctx = { id: string };

/**
 * POST /api/drafts/:id/send — deliver a reviewed draft as plain text over SMTP
 * with the stored sender account, write an `email_logs` row and move the lead
 * to `sent`. Follow-ups are queued from here.
 *
 * Body: {} | { "senderAccountId": "uuid" }
 */
export const POST = withApi<Ctx>(async (request, { params }) => {
  await requireApiKey(request);
  const id = requireParamId((await params).id, "draft id");
  const body = await request.text();
  const input = parseOrThrow(
    sendDraftSchema,
    body.trim() ? JSON.parse(body) : {},
  );
  return ok(
    await sendDraft(id, {
      ...(input.senderAccountId ? { senderAccountId: input.senderAccountId } : {}),
    }),
  );
});
