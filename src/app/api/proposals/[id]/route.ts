import type { NextRequest } from "next/server";
import { withApi } from "@/server/http/handler";
import { ok } from "@/server/http/responses";
import { requireApiKey } from "@/server/http/auth";
import { ApiError, parseOrThrow } from "@/server/http/errors";
import { editProposalSchema } from "@/lib/validation/outreach";
import { proposalsRepo } from "@/server/db/outreach.repo";
import { leadsRepo } from "@/server/db/leads.repo";
import { logger } from "@/lib/logger";
import { requireParamId } from "@/server/http/id";

export const dynamic = "force-dynamic";

/** Route params: `withApi<P>` wraps P as `{ params: Promise<P> }`. */
type Ctx = { id: string };

async function readJson(request: NextRequest) {
  try {
    return await request.json();
  } catch {
    throw ApiError.badRequest("Body must be valid JSON");
  }
}

/** GET /api/proposals/:id — one email container with its stored copy. */
export const GET = withApi<Ctx>(async (request, { params }) => {
  await requireApiKey(request);
  const id = requireParamId((await params).id, "proposal id");
  return ok({ proposal: await proposalsRepo.byId(id) });
});

/**
 * PATCH /api/proposals/:id — hand-edit the cold email before it is sent.
 *   { "emailSubject": "…", "emailContent": "…" }
 */
export const PATCH = withApi<Ctx>(async (request, { params }) => {
  await requireApiKey(request);
  const id = requireParamId((await params).id, "proposal id");
  const input = parseOrThrow(editProposalSchema, await readJson(request));
  await proposalsRepo.byId(id);

  const patch: { email_subject?: string; email_content?: string } = {};
  if (input.emailSubject !== undefined) patch.email_subject = input.emailSubject;
  if (input.emailContent !== undefined) patch.email_content = input.emailContent;

  const proposal = await proposalsRepo.update(id, patch);
  logger.info("proposal_edited", { proposalId: id, fields: Object.keys(patch) });

  return ok({ proposal, warnings: [], lead: await leadsRepo.detail(proposal.lead_id) });
});
