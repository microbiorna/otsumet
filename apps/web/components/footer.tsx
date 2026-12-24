import Link from "next/link";
import { brand, nav } from "@/lib/site";
import { Mark } from "./mark";

export function Footer() {
  const columns: { title: string; links: [string, string][] }[] = [
    { title: "Product", links: [["Download", "/download/"], ...nav.map((n) => [n.label, n.href] as [string, string])] },
    { title: "Evidence", links: [["Equivalence report", "/docs/#equivalence"], ["Formulas", "/docs/#regions"], ["How to cite", "/docs/#cite"]] },
    {
      title: "Contact",
      links: [["Support", `mailto:${brand.supportEmail}`], ["Licenses and invoices", `mailto:${brand.licensingEmail}`], ...(brand.repoPublic ? [["Source code", brand.repoUrl] as [string, string]] : [])],
    },
  ];
  return (
    <footer className="mt-24 border-t">
      <div className="shell grid gap-10 py-14 sm:grid-cols-[1.6fr_repeat(3,1fr)]">
        <div className="max-w-[34ch]">
          <p className="flex items-center gap-2.5 font-semibold"><Mark className="size-6" />{brand.name}</p>
          <p className="mt-3 text-sm text-muted">For research use only. Not a medical device, and not for diagnosis or treatment decisions.</p>
        </div>
        {columns.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="text-sm font-medium tracking-normal">{c.title}</h2>
            <ul className="mt-3 flex flex-col gap-2 text-sm">
              {c.links.map(([label, href]) => <li key={href}><Link href={href} className="text-muted transition-colors hover:text-text">{label}</Link></li>)}
            </ul>
          </nav>
        ))}
      </div>
      <div className="shell text-sm text-faint">
        <p className="border-t py-6">© {brand.copyrightYear} {brand.copyrightHolder}. Available under the AGPL-3.0 or a commercial license. ImageJ and Fiji are independent projects that do not endorse this one.</p>
      </div>
    </footer>
  );
}
