"use client";

import { Check } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { brand } from "@/lib/site";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

const ENDPOINT = process.env.NEXT_PUBLIC_QUOTE_ENDPOINT;
const input = "mt-1.5 w-full rounded-lg border border-line-strong bg-bg px-3 py-2.5 text-[15px] transition-colors placeholder:text-faint hover:border-faint focus-visible:border-text focus-visible:outline-none";

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block text-[15px] font-medium">{label}{children}{hint && <span className="mt-1 block text-sm font-normal text-faint">{hint}</span>}</label>
);

/** Posts to NEXT_PUBLIC_QUOTE_ENDPOINT when it is set, otherwise opens the visitor's own email app. */
export function QuoteDialog({ plan, trigger }: { plan: string; trigger: ReactNode }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "mail" | "failed">("idle");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (ENDPOINT) {
      setState("sending");
      const ok = await fetch(ENDPOINT, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...data, plan }) }).then((r) => r.ok, () => false);
      return setState(ok ? "sent" : "failed");
    }
    const lines = [`Plan: ${plan}`, `Document: ${data.document}`, `Institution: ${data.institution}`, `Billing address: ${data.address}`, `VAT or tax ID: ${data.vat || "none"}`, `People: ${data.people}`, `Name: ${data.name}`, `Email: ${data.email}`, "", data.note ?? ""];
    location.href = `mailto:${brand.email}?subject=${encodeURIComponent(`${data.document}: ${brand.name} ${plan}`)}&body=${encodeURIComponent(lines.join("\n"))}`;
    setState("mail");
  };
  return (
    <Dialog trigger={trigger} title="Request a quote or invoice" description={`For ${plan}. Most purchasing departments need the billing details below.`}>
      {state === "sent" || state === "mail" ? (
        <div role="status" className="flex flex-col items-start gap-4">
          <Check className="size-6" />
          <p>{state === "sent" ? "Request sent. We reply to the address you gave." : <>Your email app should now show the request. Send it from there. If nothing opened, write to <a className="underline underline-offset-4" href={`mailto:${brand.email}`}>{brand.email}</a>.</>}</p>
          <Button size="sm" onClick={() => setState("idle")}>Edit the request</Button>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your name"><input name="name" required autoComplete="name" className={input} /></Field>
            <Field label="Work email"><input name="email" type="email" required autoComplete="email" className={input} /></Field>
          </div>
          <Field label="Institution"><input name="institution" required autoComplete="organization" className={input} /></Field>
          <Field label="Billing address"><textarea name="address" required rows={3} autoComplete="street-address" className={input} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="VAT or tax ID"><input name="vat" placeholder="optional" className={input} /></Field>
            <Field label="People"><input name="people" type="number" min={1} max={9999} defaultValue={5} required className={input} /></Field>
            <Field label="Document"><select name="document" className={input}><option>Quote</option><option>Invoice</option></select></Field>
          </div>
          <Field label="Anything else"><textarea name="note" rows={2} placeholder="Purchase order number, supplier forms, deadline" className={input} /></Field>
          {state === "failed" && <p role="alert" className="border-l-2 border-text pl-3 text-[15px]">The request could not be sent. Try again, or write to {brand.email}.</p>}
          <Button type="submit" variant="solid" disabled={state === "sending"}>{state === "sending" ? "Sending" : "Send request"}</Button>
        </form>
      )}
    </Dialog>
  );
}
