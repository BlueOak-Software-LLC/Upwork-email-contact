import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { isPlatformAdmin } from "@/server/http/auth";
import { InviteAccountForm } from "@/components/settings/invite-account-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Accounts" };

export default async function AccountsPage() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw error;

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-xl font-semibold">Private accounts</h2>
        <p className="text-sm text-muted">
          Platform administrators can invite people to create independent accounts.
        </p>
      </header>
      {await isPlatformAdmin(user?.email) ? (
        <InviteAccountForm />
      ) : (
        <p role="alert" className="card max-w-xl p-5 text-sm text-muted">
          Only configured platform administrators can send account invitations.
        </p>
      )}
    </div>
  );
}
