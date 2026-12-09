import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/server/http/errors";

export type AuthContext =
  | { kind: "service"; label: string }
  | { kind: "user"; id: string; email?: string }
  | { kind: "anonymous" };

function safeEqual(a: string, b: string) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Two accepted credentials:
 *  1. `x-api-key` matching API_MASTER_KEY (server-to-server: scripts, Zapier, cron)
 *  2. a valid Supabase user session cookie (the dashboard itself)
 *
 * When API_MASTER_KEY is unset we run in "open dev" mode and accept everything,
 * which keeps `npm run dev` friction-free. Production builds must set it
 * (`requireApiKey` throws otherwise).
 */
export async function authenticate(request: NextRequest): Promise<AuthContext> {
  const env = getServerEnv();
  const headerKey = request.headers.get("x-api-key");
  if (env.API_MASTER_KEY && headerKey && safeEqual(headerKey, env.API_MASTER_KEY)) {
    return { kind: "service", label: "api-key" };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    return { kind: "user", id: user.id, email: user.email ?? undefined };
  }

  return { kind: "anonymous" };
}

/**
 * Guard used by every /api route.
 *
 * - production: `API_MASTER_KEY` is mandatory, anonymous callers are rejected
 * - development: with no `API_MASTER_KEY` set the routes are open, so the
 *   dashboard works before you have credentials (never deploy that way)
 */
export async function requireApiKey(request: NextRequest): Promise<AuthContext> {
  const ctx = await authenticate(request);
  if (ctx.kind !== "anonymous") return ctx;

  const { API_MASTER_KEY, NODE_ENV } = getServerEnv();

  if (!API_MASTER_KEY && NODE_ENV !== "production") {
    logger.warn("api_open_dev_mode", {
      path: new URL(request.url).pathname,
      note: "API_MASTER_KEY unset — allowed because NODE_ENV is not production",
    });
    return ctx;
  }

  if (!API_MASTER_KEY) {
    throw ApiError.forbidden(
      "API_MASTER_KEY is not configured; set it before exposing this endpoint.",
    );
  }
  throw ApiError.unauthorized("Provide the `x-api-key` header or sign in.");
}

export async function isPlatformAdmin(email: string | null | undefined) {
  if (!email) return false;
  const admins = getServerEnv().PLATFORM_ADMIN_EMAILS.split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (admins.includes(email.toLowerCase())) return true;

  const { data, error } = await getAdminClient().auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (error) throw ApiError.upstream(`Could not resolve the initial platform administrator: ${error.message}`);
  const oldest = data.users
    .filter((user) => Boolean(user.email))
    .sort((left, right) => left.created_at.localeCompare(right.created_at))[0];
  return oldest?.email?.toLowerCase() === email.toLowerCase();
}

export async function requirePlatformAdmin(request: NextRequest) {
  const auth = await requireApiKey(request);
  if (auth.kind !== "user" || !(await isPlatformAdmin(auth.email))) {
    throw ApiError.forbidden("Only a platform administrator can invite accounts.");
  }
  return auth;
}

export function clientIp(request: NextRequest) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}
