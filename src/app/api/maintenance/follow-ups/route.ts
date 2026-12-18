import type { NextRequest } from "next/server";
import { withApi } from "@/server/http/handler";
import { ok } from "@/server/http/responses";
import { isPlatformAdmin, requireApiKey } from "@/server/http/auth";
import { ApiError } from "@/server/http/errors";
import { schedulerCaller } from "@/server/http/scheduler-auth";
import { sendDueFollowUps } from "@/server/services/follow-up.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/maintenance/follow-ups — send queued follow-ups that are due.
 *
 * Call it from a scheduler every hour or so. Same callers as
 * `/api/maintenance/purge`: a `CRON_SECRET` bearer token, Vercel's cron marker,
 * or a platform administrator / API key.
 */
export const POST = withApi(async (request: NextRequest) => {
  if (!schedulerCaller(request)) {
    const auth = await requireApiKey(request);
    if (auth.kind !== "service" && !(auth.kind === "user" && (await isPlatformAdmin(auth.email)))) {
      throw ApiError.forbidden("Only a platform administrator can run follow-ups.");
    }
  }
  return ok(await sendDueFollowUps());
});
