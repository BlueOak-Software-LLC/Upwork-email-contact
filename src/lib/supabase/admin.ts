import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import type { Database } from "@/types/database";
import { getServerEnv } from "@/lib/env";
import { createClient as createSessionClient } from "@/lib/supabase/server";

let admin: SupabaseClient<Database> | null = null;

/**
 * Service-role client: BYPASSES Row Level Security.
 * Only import from `src/server/**` and `src/app/api/**` — never from a
 * component that can render on the client.
 *
 * Memoised per warm isolate (not per request) — safe because the client holds
 * no user state, only the service credential.
 */
export function getAdminClient(): SupabaseClient<Database> {
  if (admin) return admin;
  const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } =
    getServerEnv();
  admin = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-supabase-from": "upwork-email-contact" } },
  });
  return admin;
}

/**
 * Use the signed-in user's JWT so Postgres RLS keeps account data private.
 * The master API key remains a privileged integration credential; in local
 * development the historical open mode continues to use the service client.
 */
export async function getDatabaseClient() {
  const env = getServerEnv();
  const requestHeaders = await headers();
  const presentedKey = requestHeaders.get("x-api-key");
  if (env.API_MASTER_KEY && presentedKey && sameSecret(presentedKey, env.API_MASTER_KEY)) {
    return getAdminClient();
  }

  const sessionClient = await createSessionClient();
  const {
    data: { user },
    error,
  } = await sessionClient.auth.getUser();
  if (error && error.name !== "AuthSessionMissingError") throw error;
  if (user) return sessionClient;
  if (env.NODE_ENV !== "production") return getAdminClient();
  throw new Error("An authenticated account is required to access application data.");
}

function sameSecret(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
