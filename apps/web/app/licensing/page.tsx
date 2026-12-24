import { Check, Minus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { QuoteDialog } from "@/components/quote-form";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/site";

export const metadata: Metadata = { title: "Licensing", description: `${brand.name} is available under the GNU AGPL-3.0 or a commercial license. What each one allows, side by side.` };

const ROWS: [string, boolean | string, boolean | string][] = [
  ["Analyze your own data and publish the results", true, true],
  ["Use it at a company, unmodified", true, true],
  ["Change the code for use on your own computers", true, true],
  ["Keep your changes private when you distribute the program", false, true],
  ["Offer it over a network without publishing your source", false, true],
  ["Embed the engine in closed-source software", false, "OEM terms"],
  ["Ship it with an instrument", "With full source", "OEM terms"],
  ["Accepted by policies that forbid AGPL software", false, true],
  ["Warranty and support in writing", false, true],
  ["Quote, purchase order and invoice", false, true],
  ["Price", "Free", "See pricing"],
];

const Cell = ({ v }: { v: boolean | string }) => (typeof v === "string" ? <>{v}</> : v ? <><Check className="inline size-[18px]" aria-hidden /><span className="sr-only">Yes</span></> : <><Minus className="inline size-[18px] text-faint" aria-hidden /><span className="sr-only">No</span></>);

export default function Licensing() {
  return (
    <div className="shell pt-14 sm:pt-20">
      <h1 className="max-w-[18ch] text-[clamp(2.4rem,6vw,4.2rem)] leading-[1]">Two licenses. Pick the one that fits.</h1>
      <p className="mt-6 max-w-[60ch] text-lg text-muted">The program is open source under the GNU AGPL-3.0. If its conditions do not suit you, the copyright holder also offers a commercial license. The software is the same.</p>
      <div className="mt-12">
        <table className="w-full max-sm:text-[15px]">
          <thead>
            <tr className="border-b text-left align-bottom">
              <th scope="col" className="w-1/2 pb-4"><span className="sr-only">What you want to do</span></th>
              <th scope="col" className="pb-4 pr-4 font-semibold sm:text-lg">AGPL-3.0</th>
              <th scope="col" className="pb-4 font-semibold sm:text-lg">Commercial</th>
            </tr>
          </thead>
          <tbody>{ROWS.map(([what, a, b]) => <tr key={what} className="border-b"><th scope="row" className="py-3.5 pr-6 text-left font-normal">{what}</th><td className="py-3.5 pr-4 text-muted"><Cell v={a} /></td><td className="py-3.5"><Cell v={b} /></td></tr>)}</tbody>
        </table>
      </div>
      <div className="grid gap-x-16 gap-y-12 pt-20 lg:grid-cols-2">
        <section>
          <h2 className="text-2xl">What the AGPL asks of you</h2>
          <p className="mt-4 text-muted">Use is unrestricted. If you give the program to others, or let them use a modified version over a network, you must offer them the complete source under the same license. Images you analyze and results you export are not affected.</p>
          <p className="mt-4"><a href={`${brand.githubUrl}/blob/main/LICENSE`} className="underline decoration-line-strong underline-offset-4 hover:decoration-text">Read the AGPL-3.0</a></p>
        </section>
        <section>
          <h2 className="text-2xl">When to choose the commercial license</h2>
          <p className="mt-4 text-muted">When you sell a product that contains the engine, run it as a service, need written terms, or work under a policy that rules out the AGPL. It takes effect with a signed order.</p>
          <p className="mt-4"><a href={`${brand.githubUrl}/blob/main/COMMERCIAL-LICENSE.md`} className="underline decoration-line-strong underline-offset-4 hover:decoration-text">Read the commercial terms</a></p>
        </section>
        <section>
          <h2 className="text-2xl">Why both are possible</h2>
          <p className="mt-4 text-muted">One copyright holder, a contributor agreement for every outside change, and no third-party GPL code. Fiji plugins are GPL, so their source was not used; equivalence was established by comparing results. An automated check rejects dependencies with incompatible licenses.</p>
        </section>
        <section>
          <h2 className="text-2xl">Not sure?</h2>
          <p className="mt-4 text-muted">Describe what you plan to do and you will get a straight answer. If the free license is enough, we will say so.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <QuoteDialog plan="Commercial license" trigger={<Button variant="solid">Ask about a commercial license</Button>} />
            <Button asChild><Link href="/pricing/">See pricing</Link></Button>
          </div>
        </section>
      </div>
    </div>
  );
}
