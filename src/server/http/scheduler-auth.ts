import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";

/**
 * True when the request comes from a scheduler: Vercel's cron marker, or
 * `Authorization: Bearer $CRON_SECRET` (cron, CI, `curl`). A scheduler cannot
 * hold a session cookie, so maintenance routes accept this instead.
 */
export function schedulerCaller(request: NextRequest): boolean {
  if (request.headers.get("x-vercel-cron") === "1") return true;
  const secret = getServerEnv().CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return bearer.length > 0 && secretsEqual(bearer, secret);
}

function secretsEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
