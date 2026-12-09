"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const { error: signInError } = await createClient().auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (signInError) throw signInError;
      router.replace("/");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in");
    } finally {
      setLoading(false);
    }
  }

  async function sendPasswordLink() {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      if (!email.trim()) throw new Error("Enter your account email first.");
      const { error: resetError } = await createClient().auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        { redirectTo: `${window.location.origin}/auth/callback?next=%2Faccept-invite` },
      );
      if (resetError) throw resetError;
      setNotice("If that account exists, a password setup link has been sent.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send the setup link");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div>
          <h1 className="text-lg font-semibold">Sign in</h1>
          <p className="text-sm text-muted">
            Use your invited account email and password.
          </p>
        </div>

        <Field label="Work email">
          <Input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
          />
        </Field>
        <Field label="Password">
          <Input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>

        {notice ? (
          <p role="status" className="rounded-lg bg-brand/10 p-3 text-sm text-brand">
            {notice}
          </p>
        ) : null}
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

        <Button type="submit" className="w-full justify-center" loading={loading}>
          Sign in
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="w-full justify-center"
          disabled={loading}
          onClick={sendPasswordLink}
        >
          Set or reset password by email
        </Button>
        <p className="text-center text-xs text-muted">
          Have an invitation?{" "}
          <Link href="/accept-invite" className="text-brand hover:underline">
            Accept it
          </Link>
        </p>
      </form>
    </main>
  );
}
