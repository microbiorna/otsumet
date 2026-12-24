import { brand } from "./site";

export const PLANS = {
  "pro-year": { name: "Academic Pro", item: "Academic Pro license, one researcher, 12 months", price: 120, seats: true },
  "pro-month": { name: "Academic Pro, monthly", item: "Academic Pro license, one researcher, 1 month", price: 15, seats: true },
  lab: { name: "Lab", item: "Lab license, all members of one research group, 12 months", price: 800, seats: false },
  enterprise: { name: "Enterprise", item: "Enterprise license, scope as described below", price: null, seats: false },
  commercial: { name: "Commercial license", item: "Commercial license, scope as described below", price: null, seats: false },
} as const satisfies Record<string, { name: string; item: string; price: number | null; seats: boolean }>;
export type PlanId = keyof typeof PLANS;

export interface Request { name: string; email: string; institution: string; address: string; vat: string; people: string; order: string; note: string }
export interface Quote { number: string; date: Date; validUntil: Date; plan: PlanId; quantity: number; total: number | null; to: Request }

const VALID_DAYS = 30;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1: the number gets read aloud and retyped

export function makeQuote(plan: PlanId, to: Request, now = new Date(), random: () => number = Math.random): Quote {
  const { price, seats } = PLANS[plan];
  const quantity = seats ? Math.max(1, Math.round(Number(to.people)) || 1) : 1;
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("");
  const tail = Array.from({ length: 4 }, () => LETTERS[Math.floor(random() * LETTERS.length)]).join("");
  const validUntil = new Date(now);
  validUntil.setDate(validUntil.getDate() + VALID_DAYS);
  return { number: `Q-${day}-${tail}`, date: now, validUntil, plan, quantity, total: price === null ? null : price * quantity, to };
}

export const money = (v: number | null) => (v === null ? "To be quoted" : `USD ${v.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
export const longDate = (d: Date) => d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

export const TERMS = `This proforma states the list price for the details given. It is not a tax invoice, and nothing is due until ${brand.name} confirms the order by email. Taxes and bank charges are not included. License terms: ${brand.url}/licensing/`;

/** The same document as plain text, for the email body and the clipboard. */
export function quoteText(q: Quote): string {
  const { item, price } = PLANS[q.plan];
  const optional = (label: string, value: string) => (value.trim() ? [`${label}: ${value.trim()}`] : []);
  return [
    `PROFORMA QUOTE ${q.number}`, `Date: ${longDate(q.date)}`, `Valid until: ${longDate(q.validUntil)}`, "",
    `From: ${brand.name}, ${brand.copyrightHolder}`, brand.url, brand.licensingEmail, "",
    `To: ${q.to.institution}`, `Attention: ${q.to.name}`, `Email: ${q.to.email}`, `Billing address: ${q.to.address.replace(/\s*\n\s*/g, ", ")}`,
    ...optional("VAT or tax ID", q.to.vat), ...optional("Purchase order", q.to.order), "",
    `Item: ${brand.name} ${item}`, `Quantity: ${q.quantity}`, `Unit price: ${money(price)}`, `Total: ${money(q.total)}`,
    ...(PLANS[q.plan].seats ? [] : [`People who will use it: ${q.to.people}`]), ...optional("Note", q.to.note), "", TERMS,
  ].join("\n");
}

export const quoteMail = (q: Quote) =>
  `mailto:${brand.licensingEmail}?subject=${encodeURIComponent(`Quote request ${q.number}: ${brand.name} ${PLANS[q.plan].name}`)}&body=${encodeURIComponent(quoteText(q).replaceAll("\n", "\r\n"))}`;
