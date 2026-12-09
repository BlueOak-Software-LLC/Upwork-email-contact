import type { NextRequest } from "next/server";
import { withApi } from "@/server/http/handler";
import { ok } from "@/server/http/responses";
import { requireApiKey } from "@/server/http/auth";
import { leadsRepo } from "@/server/db/leads.repo";
import { requireParamId } from "@/server/http/id";

export const dynamic = "force-dynamic";

type Ctx = { id: string };

export const POST = withApi<Ctx>(async (request: NextRequest, { params }) => {
  await requireApiKey(request);
  const id = requireParamId((await params).id, "lead id");
  return ok({ read_at: await leadsRepo.markRead(id) });
});
