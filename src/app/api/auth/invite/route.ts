import { z } from "zod";
import type { NextRequest } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { withApi } from "@/server/http/handler";
import { created } from "@/server/http/responses";
import { requirePlatformAdmin } from "@/server/http/auth";
import { ApiError, parseOrThrow } from "@/server/http/errors";

export const dynamic = "force-dynamic";

const inviteSchema = z.object({
  email: z.string().trim().email().max(320),
});

export const POST = withApi(async (request: NextRequest) => {
  await requirePlatformAdmin(request);
  const body = parseOrThrow(inviteSchema, await request.json());
  const origin = new URL(request.url).origin;
  const redirectTo = `${origin}/auth/callback?next=%2Faccept-invite`;
  const { data, error } = await getAdminClient().auth.admin.inviteUserByEmail(
    body.email.toLowerCase(),
    { redirectTo },
  );
  if (error) {
    throw ApiError.upstream(`Could not invite ${body.email}: ${error.message}`);
  }
  if (!data.user) throw ApiError.upstream("Supabase did not return the invited account.");
  return created({ invited: true, email: data.user.email ?? body.email.toLowerCase() });
});
