import type { Metadata } from "next";
import Link from "next/link";
import { Plans } from "@/components/plans";
import { brand } from "@/lib/site";

export const metadata: Metadata = { title: "Pricing", description: `${brand.name} is free for every measurement. Paid plans add folder runs, Excel, publication figures and commercial terms.` };

const QUESTIONS: [string, React.ReactNode][] = [
  ["Can I publish results from the free version?", "Yes. The numbers are the same in every plan, there is no watermark, and your results belong to you. Please cite the software."],
  ["What stops working when a paid plan ends?", "Folder runs, Excel export, publication figures and language models. Your files, protocols and every measurement feature stay available."],
  ["Is an AGPL program allowed at my company?", <>Often it is, for internal use without modification. If your policy forbids it, or you want to embed the engine or keep changes private, you need the <Link href="/licensing/" className="underline underline-offset-4">commercial license</Link>.</>],
  ["How do I buy a license?", <>Choose a plan above and create a proforma quote. Send it to <a href={`mailto:${brand.licensingEmail}`} className="underline underline-offset-4">{brand.licensingEmail}</a>. We confirm the order and the payment details by email, and your license follows by email once the order is confirmed.</>],
  ["Can we pay by purchase order or bank transfer?", "Yes, for Lab and Enterprise. Request a quote and send it to your purchasing department; the license follows once the order is confirmed."],
  ["Does it work on instrument computers without internet?", "Yes. All analysis runs on the computer itself, and so does the license check. Paste the license from the email into Settings; the program contacts no server for it."],
];

export default function Pricing() {
  return (
    <div className="shell pt-14 sm:pt-20">
      <h1 className="max-w-[16ch] text-[clamp(2.4rem,6vw,4.2rem)] leading-[1]">Measuring is free. Volume and paperwork cost money.</h1>
      <p className="mt-6 max-w-[58ch] text-lg text-muted">Accuracy is not a paid feature. You pay for running whole folders, for publication files, and for the terms your institution needs.</p>
      <Plans />
      <section className="grid gap-x-16 gap-y-8 pt-24 lg:grid-cols-[1fr_2fr]">
        <h2 className="text-3xl">Before you ask your PI</h2>
        <div>
          {QUESTIONS.map(([q, a]) => (
            <details key={q} className="group border-b">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 text-lg font-medium">{q}<span aria-hidden className="relative size-3.5 shrink-0 before:absolute before:inset-x-0 before:top-1/2 before:h-px before:bg-text after:absolute after:inset-y-0 after:left-1/2 after:w-px after:bg-text after:transition-transform group-open:after:scale-y-0" /></summary>
              <p className="max-w-[65ch] pb-5 text-muted">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
