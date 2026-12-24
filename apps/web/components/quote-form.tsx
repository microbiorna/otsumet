"use client";

import { Check, Copy, Mail, Pencil, Printer } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { longDate, makeQuote, money, PLANS, quoteMail, quoteText, TERMS, type PlanId, type Quote, type Request } from "@/lib/quote";
import { brand } from "@/lib/site";
import { Mark } from "./mark";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

const input = "mt-1.5 w-full rounded-lg border border-line-strong bg-bg px-3 py-2.5 text-[15px] transition-colors placeholder:text-faint hover:border-faint focus-visible:border-text focus-visible:outline-none";

const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="block text-[15px] font-medium">{label}{children}</label>;

/** Everything happens in the visitor's browser: the site has no server, and the details are not sent anywhere until they send the email. */
export function QuoteDialog({ plan, trigger }: { plan: PlanId; trigger: ReactNode }) {
  const [draft, setDraft] = useState<Partial<Request>>({});
  const [quote, setQuote] = useState<Quote | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as unknown as Request;
    setDraft(data);
    setQuote(makeQuote(plan, data));
  };
  const { name, seats } = PLANS[plan];
  return (
    <Dialog
      trigger={trigger} title={quote ? "Your proforma quote" : "Request an official quote or invoice"}
      description={quote ? "Print it for your purchasing department, and send it to us so we can confirm the order." : `For ${name}. You get a proforma quote right away; nothing leaves this page until you send it.`}
    >
      {quote ? <Proforma quote={quote} onEdit={() => setQuote(null)} /> : (
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your name"><input name="name" required maxLength={80} autoComplete="name" defaultValue={draft.name} className={input} /></Field>
            <Field label="Work email"><input name="email" type="email" required maxLength={120} autoComplete="email" defaultValue={draft.email} className={input} /></Field>
          </div>
          <Field label="Institution"><input name="institution" required maxLength={120} autoComplete="organization" defaultValue={draft.institution} className={input} /></Field>
          <Field label="Billing address"><textarea name="address" required rows={3} maxLength={300} autoComplete="street-address" defaultValue={draft.address} className={input} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={seats ? "Researchers" : "People"}><input name="people" type="number" min={1} max={9999} defaultValue={draft.people ?? (seats ? 1 : 5)} required className={input} /></Field>
            <Field label="VAT or tax ID"><input name="vat" maxLength={40} placeholder="optional" defaultValue={draft.vat} className={input} /></Field>
            <Field label="Purchase order"><input name="order" maxLength={40} placeholder="optional" defaultValue={draft.order} className={input} /></Field>
          </div>
          <Field label="Anything else"><textarea name="note" rows={2} maxLength={500} placeholder="What you plan to do with it, supplier forms, deadline" defaultValue={draft.note} className={input} /></Field>
          <Button type="submit" variant="solid">Create proforma quote</Button>
        </form>
      )}
    </Dialog>
  );
}

function Proforma({ quote, onEdit }: { quote: Quote; onEdit: () => void }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const paper = useRef<HTMLElement>(null);
  // The form was scrolled down to its button, so the quote would open in the middle.
  useEffect(() => {
    paper.current?.focus({ preventScroll: true });
    paper.current?.closest("[data-dialog]")?.scrollTo(0, 0);
  }, []);
  const { item, price, seats } = PLANS[quote.plan];
  const { to } = quote;
  const copy = () => navigator.clipboard.writeText(quoteText(quote)).then(() => setCopied("yes"), () => setCopied("failed")).finally(() => setTimeout(() => setCopied(null), 2500));
  return (
    <div>
      <article ref={paper} tabIndex={-1} aria-label="Proforma quote" data-proforma className="outline-none rounded-lg border border-line-strong p-5 text-[15px] sm:p-6">
        <header className="flex items-start justify-between gap-6">
          <p className="flex items-center gap-2.5 text-lg font-semibold"><Mark className="size-7" />{brand.name}</p>
          <div className="text-right"><p className="font-semibold">Proforma quote</p><p className="num text-sm whitespace-nowrap">{quote.number}</p></div>
        </header>
        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5">
          <div><dt className="text-sm text-faint">Date</dt><dd>{longDate(quote.date)}</dd></div>
          <div><dt className="text-sm text-faint">Valid until</dt><dd>{longDate(quote.validUntil)}</dd></div>
          <div className="col-span-2 sm:col-span-1 print:col-span-1"><dt className="text-sm text-faint">From</dt><dd>{brand.copyrightHolder}<br />{brand.name}, {brand.domain}<br /><span className="break-all">{brand.licensingEmail}</span></dd></div>
          <div className="col-span-2 min-w-0 sm:col-span-1 print:col-span-1"><dt className="text-sm text-faint">To</dt><dd className="break-words whitespace-pre-line">{to.institution}{"\n"}{to.address}{"\n"}Attn. {to.name}{"\n"}{to.email}{to.vat && `\nVAT or tax ID ${to.vat}`}{to.order && `\nPurchase order ${to.order}`}</dd></div>
        </dl>
        <table className="mt-6 w-full">
          <thead><tr className="border-b text-left text-sm text-faint"><th scope="col" className="pb-2 font-normal">Item</th><th scope="col" className="pb-2 text-right font-normal">Quantity</th><th scope="col" className="pb-2 text-right font-normal">Unit price</th></tr></thead>
          <tbody><tr className="border-b align-top"><th scope="row" className="py-3 pr-4 text-left font-normal">{brand.name} {item}{!seats && <span className="block text-sm text-muted">For {to.people} {to.people === "1" ? "person" : "people"}</span>}</th><td className="num py-3 text-right text-sm">{quote.quantity}</td><td className="num py-3 pl-4 text-right text-sm whitespace-nowrap">{money(price)}</td></tr></tbody>
          <tfoot><tr><th scope="row" colSpan={2} className="pt-3 text-left font-semibold">Total, taxes not included</th><td className="num pt-3 pl-4 text-right font-semibold whitespace-nowrap">{money(quote.total)}</td></tr></tfoot>
        </table>
        {to.note && <p className="mt-5 break-words whitespace-pre-line"><span className="block text-sm text-faint">Note</span>{to.note}</p>}
        <p className="mt-6 border-t pt-4 text-sm text-muted">{TERMS}</p>
      </article>
      <div data-print="hide" className="mt-5 grid gap-2.5 sm:grid-cols-2">
        <Button asChild variant="solid"><a href={quoteMail(quote)}><Mail aria-hidden />Email to {brand.name}</a></Button>
        <Button onClick={() => window.print()}><Printer aria-hidden />Print or save as PDF</Button>
        <Button onClick={() => void copy()}>{copied === "yes" ? <Check aria-hidden /> : <Copy aria-hidden />}{copied === "yes" ? "Copied" : "Copy as text"}</Button>
        <Button onClick={onEdit}><Pencil aria-hidden />Change details</Button>
      </div>
      <p data-print="hide" role="status" className="mt-4 text-sm text-muted">{copied === "failed" ? "The browser blocked copying. Use Print, or select the text above." : <>If no email window opens, copy the text and send it to <a className="underline underline-offset-4" href={`mailto:${brand.licensingEmail}`}>{brand.licensingEmail}</a>.</>}</p>
    </div>
  );
}
