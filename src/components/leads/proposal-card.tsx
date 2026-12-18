"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSenderAccounts } from "@/lib/api/outreach-hooks";
import { useChatGptSession } from "@/components/chatgpt/session-provider";
import type { LeadContactRow, ProposalRow } from "@/types/lead";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/utils";

const SENDER_PREF_KEY = "sender-profile:preferred";

/**
 * Starts a cold email for one recipient. The ChatGPT session writes the text,
 * the reviewer reads it in the draft list below and clicks send. Nothing is
 * sent from here.
 */
export function ProposalCard({
  leadId,
  proposal,
  contact,
  contacts,
  onContactChange,
}: {
  leadId: string;
  proposal: ProposalRow | null;
  contact: LeadContactRow | null;
  contacts: LeadContactRow[];
  onContactChange: (id: string) => void;
}) {
  const senderAccounts = useSenderAccounts();
  const { enqueue, connection, jobs } = useChatGptSession();
  const [requesting, setRequesting] = useState(false);

  const [recipientMode, setRecipientMode] = useState<"lead" | "custom">("lead");
  const [customEmail, setCustomEmail] = useState("");
  const [cc, setCc] = useState("");
  const [senderAccountId, setSenderAccountId] = useState("");

  const defaultSenderId = useMemo(() => {
    const rows = senderAccounts.data ?? [];
    return rows.find((row) => row.is_default)?.id ?? rows[0]?.id ?? "";
  }, [senderAccounts.data]);

  // Each person gets their own sender on a new email. The browser remembers
  // the profile explicitly picked here; otherwise the workspace default wins.
  const preferredSenderId = useRef<string | null>(null);
  useEffect(() => {
    try {
      preferredSenderId.current = window.localStorage.getItem(SENDER_PREF_KEY);
    } catch {
      /* private mode — fall back to the workspace default */
    }
  }, []);

  useEffect(() => {
    if (senderAccountId) return;
    const rows = senderAccounts.data ?? [];
    const preferred = rows.find((row) => row.id === preferredSenderId.current)?.id;
    const next = preferred || defaultSenderId;
    if (next) setSenderAccountId(next);
  }, [senderAccountId, defaultSenderId, senderAccounts.data]);

  const pickSender = (id: string) => {
    setSenderAccountId(id);
    try {
      window.localStorage.setItem(SENDER_PREF_KEY, id);
    } catch {
      /* ignore quota / private mode */
    }
  };

  const recipientEmail =
    recipientMode === "custom"
      ? customEmail.trim()
      : (contact?.normalized_value ?? contact?.contact_value ?? "");
  const hasRecipient = recipientMode === "custom" ? recipientEmail.includes("@") : Boolean(contact);

  const emailRunning = jobs.some(
    (job) =>
      job.kind === "email_draft" &&
      (job.status === "queued" || job.status === "running" || job.status === "completing"),
  );

  const requestEmailDraft = async () => {
    setRequesting(true);
    try {
      await enqueue({
        leadId,
        kind: "email_draft",
        ...(recipientMode === "custom" ? { toEmail: recipientEmail } : { contactId: contact?.id ?? null }),
        senderAccountId: senderAccountId || null,
        cc: cc.trim()
          ? cc.split(",").map((value) => value.trim()).filter(Boolean)
          : undefined,
      });
    } catch {
      // The provider already showed the error toast.
    } finally {
      setRequesting(false);
    }
  };

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Write a cold email</h3>
          <p className="text-[11px] text-muted">
            Written in your ChatGPT session. You read it below and click send; follow-ups go out on
            days 4, 9 and 15 only if there is no reply.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {proposal ? (
            <span className="text-[11px] text-muted">
              {proposal.provider}
              {proposal.model ? `/${proposal.model}` : ""}
            </span>
          ) : null}
          <Button
            size="sm"
            loading={requesting || emailRunning}
            disabled={requesting || emailRunning || !hasRecipient}
            onClick={() => void requestEmailDraft()}
          >
            Generate email draft
          </Button>
        </div>
      </div>

      <div className="grid gap-3 rounded-lg bg-canvas p-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Your profile" hint="Supplies the name, role and contact block in the sign-off.">
            <select
              aria-label="Sender profile"
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm focus-ring"
              value={senderAccountId}
              onChange={(event) => pickSender(event.target.value)}
            >
              {(senderAccounts.data ?? []).map((account) => (
                <option key={account.id} value={account.id}>
                  {account.display_name || account.label}
                  {account.role_title ? ` · ${account.role_title}` : ""}
                  {account.is_default ? " · default" : ""}
                </option>
              ))}
            </select>
          </Field>
          {(senderAccounts.data ?? []).length === 0 ? (
            <p className="mt-1 text-[11px] text-warn">
              No sender profile yet — add one in Settings → Senders &amp; profile so the email signs
              with your real details.
            </p>
          ) : null}
        </div>

        <Field
          label="Send to"
          hint={
            contacts.length === 0
              ? "No address on this lead yet — pick Custom email."
              : "Custom addresses are stored as manual contacts on the lead."
          }
        >
          <div className="flex gap-2" role="group" aria-label="Recipient source">
            <Button
              size="sm"
              variant={recipientMode === "lead" ? "primary" : "ghost"}
              aria-pressed={recipientMode === "lead"}
              onClick={() => setRecipientMode("lead")}
            >
              From lead
            </Button>
            <Button
              size="sm"
              variant={recipientMode === "custom" ? "primary" : "ghost"}
              aria-pressed={recipientMode === "custom"}
              onClick={() => setRecipientMode("custom")}
            >
              Custom email
            </Button>
          </div>
        </Field>

        {recipientMode === "lead" ? (
          <Field label="Contact">
            <select
              aria-label="Recipient contact"
              disabled={contacts.length === 0}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm focus-ring"
              value={contact?.id ?? ""}
              onChange={(e) => onContactChange(e.target.value)}
            >
              <option value="">Select an email contact</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.normalized_value ?? c.contact_value} · {c.list_type}
                  {c.contact_type === "manual" ? " · manual" : ""}
                  {c.confidence ? ` · ${c.confidence}` : ""}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Custom email address">
            <Input
              type="email"
              value={customEmail}
              placeholder="client@example.com"
              list={`lead-emails-${leadId}`}
              onChange={(e) => setCustomEmail(e.target.value)}
            />
            <datalist id={`lead-emails-${leadId}`}>
              {contacts
                .filter((c) => c.is_email)
                .map((c) => (
                  <option key={c.id} value={c.normalized_value ?? c.contact_value} />
                ))}
            </datalist>
          </Field>
        )}

        <Field label="Cc (optional, comma separated)" hint="Used when the email draft is generated.">
          <Input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="boss@yourdomain.com" />
        </Field>

        <div className="flex items-end gap-1 text-xs text-muted">
          →{" "}
          <span className={cn("truncate", recipientEmail ? "text-ink" : "text-warn")}>
            {recipientEmail || "no recipient chosen"}
          </span>
          {recipientEmail ? <CopyButton value={recipientEmail} size="icon" label="Copy address" /> : null}
        </div>
      </div>

      {connection !== "connected" ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <Badge tone="warn">ChatGPT extension not connected</Badge>
          <span className="text-muted">The request is kept and runs once the extension connects.</span>
        </div>
      ) : null}
    </section>
  );
}
