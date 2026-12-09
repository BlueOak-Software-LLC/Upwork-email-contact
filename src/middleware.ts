import { updateSession } from "@/lib/supabase/middleware";
import type { NextRequest } from "next/server";

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|apple-icon|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

export async function middleware(request: NextRequest) {
  return updateSession(request);
}
