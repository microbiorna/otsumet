"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { ToggleGroup } from "radix-ui";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { QuoteDialog } from "./quote-form";
import { Button } from "./ui/button";

const CHECKOUT = { month: process.env.NEXT_PUBLIC_CHECKOUT_PRO_MONTHLY, year: process.env.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY };

export function Plans() {
  const [period, setPeriod] = useState<"month" | "year">("year");
  const link = CHECKOUT[period];
  const plans: { name: string; who: string; price: string; per: string; note: string; action: ReactNode; items: string[]; strong?: boolean }[] = [
    {
      name: "Free", who: "Students, and anyone under the AGPL", price: "$0", per: "", note: "No account, no time limit",
      action: <Button asChild className="w-full"><Link href="/download/">Download</Link></Button>,
      items: ["Every measurement, without limits", "Blots, cells, colocalization, regions", "CSV tables and audit record", "Methods paragraph", "Built-in assistant, offline"],
    },
    {
      name: "Academic Pro", who: "One researcher", price: period === "year" ? "$120" : "$15", per: period === "year" ? "per year" : "per month", note: period === "year" ? "$10 a month, billed once a year" : "Cancel whenever you like", strong: true,
      action: link ? <Button asChild variant="solid" className="w-full"><a href={link}>Buy Academic Pro</a></Button> : <QuoteDialog plan={`Academic Pro, ${period === "year" ? "yearly" : "monthly"}`} trigger={<Button variant="solid" className="w-full">Get Academic Pro</Button>} />,
      items: ["Everything in Free", "Whole folders in one run", "Excel workbooks", "Figures as SVG and 300 dpi PNG", "Claude, OpenAI or Ollama as assistant"],
    },
    {
      name: "Lab", who: "One principal investigator and their group", price: "$800", per: "per year", note: "Every group member, one invoice",
      action: <QuoteDialog plan="Lab, yearly" trigger={<Button className="w-full">Official quote or invoice</Button>} />,
      items: ["Everything in Academic Pro", "All members of the group", "Shared protocols, so everyone measures alike", "Offline license for computers without internet", "Purchase orders accepted"],
    },
    {
      name: "Enterprise", who: "Biotech, pharma, core facilities, OEM", price: "Custom", per: "", note: "Commercial license, not AGPL",
      action: <QuoteDialog plan="Biotech / Enterprise" trigger={<Button className="w-full">Ask for a quote</Button>} />,
      items: ["Commercial and closed-source use", "On-premises and air-gapped sites", "Embedding in your own product", "Help with validation documents", "Support terms in writing"],
    },
  ];
  return (
    <>
      <ToggleGroup.Root type="single" value={period} onValueChange={(v) => v && setPeriod(v as typeof period)} aria-label="Billing period for Academic Pro" className="mt-9 inline-flex rounded-lg border border-line-strong p-1">
        {(["year", "month"] as const).map((p) => <ToggleGroup.Item key={p} value={p} className="h-9 rounded-md px-4 text-[15px] text-muted transition-colors hover:text-text data-[state=on]:bg-hover data-[state=on]:text-text">{p === "year" ? "Pay yearly" : "Pay monthly"}</ToggleGroup.Item>)}
      </ToggleGroup.Root>
      <div className="mt-7 grid border-t md:grid-cols-2 xl:grid-cols-4">
        {plans.map((p) => (
          <section key={p.name} aria-labelledby={`plan-${p.name}`} className={cn("flex flex-col border-b px-0 py-8 md:border-r md:px-7 md:odd:pl-7 xl:last:border-r-0", p.strong && "md:bg-panel")}>
            <h2 id={`plan-${p.name}`} className="text-xl">{p.name}</h2>
            <p className="mt-1 text-[15px] text-muted xl:min-h-12">{p.who}</p>
            <p className="mt-6 flex items-baseline gap-2"><span className="text-[2.6rem] leading-none font-semibold tracking-[-0.04em]">{p.price}</span>{p.per && <span className="text-[15px] text-muted">{p.per}</span>}</p>
            <p className="mt-2 text-sm text-faint xl:min-h-10">{p.note}</p>
            <div className="mt-6">{p.action}</div>
            <ul className="mt-7 flex flex-col gap-2.5 text-[15px]">
              {p.items.map((i) => <li key={i} className="grid grid-cols-[20px_1fr] gap-1.5"><Check className="mt-1 size-4 text-muted" aria-hidden />{i}</li>)}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
