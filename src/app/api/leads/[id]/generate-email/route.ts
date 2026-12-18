import type { NextRequest } from "next/server";
import { withApi } from "@/server/http/handler";
import { created } from "@/server/http/responses";
import { requireApiKey } from "@/server/http/auth";
import { ApiError, parseOrThrow } from "@/server/http/errors";
import { generateEmailSchema } from "@/lib/validation/outreach";
import { prepareChatGptJob } from "@/server/services/chatgpt.service";
import { requireParamId } from "@/server/http/id";

export const dynamic = "force-dynamic";
type Ctx = { id: string };

async function readJsonOrEmpty(request: NextRequest) {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw ApiError.badRequest("Body must be valid JSON");
  }
}

/**
 * POST /api/leads/:id/generate-email
 * Prepares the cold-email prompt for one recipient. The signed-in ChatGPT
 * session writes it; finalising opens the draft for a person to review.
 */
export const POST = withApi<Ctx>(async (request, { params }) => {
  const auth = await requireApiKey(request);
  const id = requireParamId((await params).id, "lead id");
  const input = parseOrThrow(generateEmailSchema, await readJsonOrEmpty(request));

  const result = await prepareChatGptJob({
    leadId: id,
    proposalId: input.proposalId,
    contactId: input.contactId,
    toEmail: input.toEmail,
    cc: input.cc,
    senderAccountId: input.senderAccountId,
    createDraft: input.createDraft,
    createdBy: auth.kind === "user" ? auth.id : auth.kind === "service" ? auth.label : "anonymous",
  });

  return created({
    job: result.dto,
    next: `Run the prompt in ChatGPT, then POST /api/chatgpt/jobs/${result.dto.id}/complete with the answer`,
  });
});
