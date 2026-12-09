"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function InviteAccountForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const { data } = await apiFetch<{ invited: boolean; email: string }>("/api/auth/invite", {
        method: "POST",
        body: { email },
      });
      setMessage(`Invitation sent to ${data.email}. Their account and data will be private.`);
      setEmail("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send invitation");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="card max-w-xl space-y-4 p-5">
      <Field label="Invitee email">
        <Input
          type="email"
          required
          maxLength={320}
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="person@example.com"
        />
      </Field>
      <p className="text-xs text-muted">
        Each invited person signs in to a separate private account. Leads, sender profiles,
        prompts, and email history are not shared.
      </p>
      {message ? <p role="status" className="text-sm text-brand">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <Button type="submit" loading={loading}>
        Send invitation
      </Button>
    </form>
  );
}
