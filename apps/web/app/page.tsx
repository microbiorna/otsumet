import Link from "next/link";
import { Agreement } from "@/components/agreement";
import { Instrument } from "@/components/instrument";
import { Showcase } from "@/components/showcase";
import { Button } from "@/components/ui/button";
import example from "@/data/example.json";
import { brand, fill } from "@/lib/site";
import { comparisons, provenance } from "@/lib/validation";

/** One blot with eight lanes, a target and a loading control, as done with ImageJ's Gel Analyzer. */
const FIJI_ROUTE: [string, number][] = [
  ["Rectangle tool: outline lane 1", 1],
  ["Analyze ▸ Gels ▸ Select First Lane", 1],
  ["Analyze ▸ Gels ▸ Select Next Lane", 7],
  ["Analyze ▸ Gels ▸ Plot Lanes", 1],
  ["Straight line tool: draw a baseline under each peak", 16],
  ["Wand tool: click inside each peak", 16],
  ["Copy the results into a spreadsheet", 1],
  ["Divide each target band by its loading control", 8],
  ["Divide each lane by the mean of the controls", 8],
];
const OUR_ROUTE = [
  ["Open the blot", "Raw 16-bit TIFF, straight from the imager."],
  ["Find lanes and bands", "Profiles, valleys and areas are computed at once. Drag anything that looks off."],
  ["Name the loading control and the control group", "Fold changes, the chart and the methods paragraph appear."],
] as const;

const Section = ({ id, title, lead, children }: { id?: string; title: string; lead?: React.ReactNode; children: React.ReactNode }) => (
  <section id={id} className="shell pt-28 sm:pt-36">
    <h2 className="max-w-[20ch] text-[clamp(1.9rem,4vw,2.9rem)] leading-[1.08]">{title}</h2>
    {lead && <p className="mt-5 max-w-[60ch] text-lg text-muted">{lead}</p>}
    {children}
  </section>
);

export default function Home() {
  const actions = FIJI_ROUTE.reduce((n, [, k]) => n + k, 0);
  return (
    <>
      <section className="shell pt-14 sm:pt-20">
        <h1 className="text-[clamp(2.35rem,6.6vw,5rem)] leading-[1]">The picture changes. <span className="block">The measurement doesn’t.</span></h1>
        <div className="mt-7 flex flex-wrap items-end justify-between gap-x-12 gap-y-7">
          <p className="max-w-[54ch] text-lg text-muted">{brand.name} measures western blots, fluorescence images and confocal stacks with ImageJ’s math, always on the raw pixels. Below is real 16-bit data. Make it as bright as you like and try to move the number.</p>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="solid"><Link href="/download/">Download for macOS and Windows</Link></Button>
            <Button asChild><Link href="/docs/#equivalence">Read the validation</Link></Button>
          </div>
        </div>
        <div className="mt-11"><Instrument /></div>
      </section>

      <Section title="One window from raw file to finished figure" lead="A step-by-step guide on the right, the image in the middle, and nothing hidden in a menu.">
        <Showcase />
      </Section>

      <Section title={`${actions} actions in Fiji, three here`} lead="The same blot, eight lanes with a target and a loading control, measured with the same method.">
        <div className="mt-12 grid gap-x-16 gap-y-12 lg:grid-cols-2">
          <div>
            <h3 className="text-lg">With ImageJ’s Gel Analyzer</h3>
            <table className="mt-4 w-full text-[15px]">
              <tbody>
                {FIJI_ROUTE.map(([step, times]) => (
                  <tr key={step} className="border-b">
                    <th scope="row" className="py-2.5 pr-4 text-left font-normal text-muted">{step}</th>
                    <td className="num py-2.5 text-right text-sm">{times}×</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th scope="row" className="py-3 text-left font-medium">Total</th><td className="num py-3 text-right font-medium">{actions}</td></tr></tfoot>
            </table>
          </div>
          <div>
            <h3 className="text-lg">With {brand.name}</h3>
            <ol className="mt-4 flex flex-col">
              {OUR_ROUTE.map(([title, text], i) => (
                <li key={title} className="grid grid-cols-[2.25rem_1fr] border-b py-5 first:pt-2.5">
                  <span className="num text-muted">{i + 1}</span>
                  <div><p className="font-medium">{title}</p><p className="mt-1 text-[15px] text-muted">{text}</p></div>
                </li>
              ))}
            </ol>
            <Fold />
          </div>
        </div>
      </Section>

      <Section id="validation" title="Checked against Fiji, number by number" lead={<>We ran the same images through Fiji with ImageJ <span className="num text-base">{provenance.imagej}</span> and recorded what it said. Every build of {brand.name} has to reproduce those numbers before it ships.</>}>
        <div className="mt-12 grid gap-x-16 gap-y-12 lg:grid-cols-[1fr_400px]">
          <div className="overflow-x-auto">
            <table className="w-full text-[15px]">
              <thead><tr className="border-b text-left text-sm text-faint"><th scope="col" className="pb-2.5 font-normal">Operation</th><th scope="col" className="pb-2.5 font-normal max-sm:hidden">Compared</th><th scope="col" className="pb-2.5 text-right font-normal">Largest difference</th></tr></thead>
              <tbody>
                {comparisons.map((c) => (
                  <tr key={c.id} className="border-b align-top">
                    <th scope="row" className="py-3 pr-4 text-left font-medium">{c.name}<span className="block font-normal text-muted sm:hidden">{c.compared}</span></th>
                    <td className="py-3 pr-4 text-muted max-sm:hidden">{c.compared}</td>
                    <td className="py-3 text-right">{c.difference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="mt-10 grid gap-x-10 gap-y-6 sm:grid-cols-3">
              {[["Exact", "RawIntDen, area and mean on test objects with known answers"], ["99.9% or better", "CTCF of cells whose true signal is known"], ["99% or better", "Fold changes of blots with designed ratios"]].map(([k, v]) => <div key={k}><dt className="text-xl font-semibold tracking-[-0.02em]">{k}</dt><dd className="mt-1 text-[15px] text-muted">{v}</dd></div>)}
            </dl>
            <p className="mt-8"><Link href="/docs/#equivalence" className="underline decoration-line-strong underline-offset-4 hover:decoration-text">Full report, including where we differ on purpose</Link></p>
          </div>
          <Agreement />
        </div>
      </Section>

      <Section title="An assistant that cannot make up a number" lead="It never sees your image, and its answer has no field for a result. It fills in settings, you read them, and only then does the engine measure.">
        <div className="mt-12 grid overflow-hidden rounded-xl border border-line-strong lg:grid-cols-[1fr_1.15fr_1fr]">
          <Pane title="You write"><p className="text-lg leading-[1.5]">“{example.request}”</p></Pane>
          <Pane title="It proposes"><ol className="flex flex-col gap-2 text-[15px]">{example.steps.map((s, i) => <li key={s} className="grid grid-cols-[1.5rem_1fr] text-muted"><span className="num text-sm leading-6 text-faint">{i + 1}</span>{s}</li>)}</ol></Pane>
          <Pane title="You approve, the engine measures">
            <dl className="flex flex-col gap-4">
              <div><dt className="text-[15px] text-muted">Nuclei</dt><dd className="text-4xl font-semibold tracking-[-0.03em]">{example.result.cells}</dd></div>
              <div><dt className="text-[15px] text-muted">Marker positive</dt><dd className="text-4xl font-semibold tracking-[-0.03em]">{example.result.percent}%</dd><dd className="num mt-1 text-sm text-faint">{example.result.positive} of {example.result.cells}</dd></div>
            </dl>
          </Pane>
        </div>
        <p className="mt-5 max-w-[68ch] text-[15px] text-muted">The built-in assistant works offline and understands English and Turkish. Claude, OpenAI or a local Ollama model are optional; they receive your words and the channel names, never pixels or file names.</p>
      </Section>

      <Section title="Every number can say where it came from" lead="Results carry the file’s fingerprint, each setting and the exact version. The methods paragraph is written from that record, not from memory.">
        <div className="mt-12 grid gap-x-16 gap-y-10 lg:grid-cols-[1.35fr_1fr]">
          <blockquote className="border-l-2 border-text pl-6 text-[17px] leading-[1.7] text-pretty">{fill(example.methods)}</blockquote>
          <dl className="h-fit text-[15px]">
            {[["Input file", example.audit.file], ["Input SHA-256", example.audit.sha256], ["Pixel type", example.audit.dtype], ["Engine version", brand.version], ["Results SHA-256", example.audit.results_sha256]].map(([k, v]) => (
              <div key={k} className="border-b py-3 first:pt-0"><dt className="text-muted">{k}</dt><dd className="num mt-0.5 text-sm break-all">{v}</dd></div>
            ))}
          </dl>
        </div>
      </Section>

      <section className="shell pt-28 sm:pt-36">
        <div className="flex flex-wrap items-center justify-between gap-8 border-t pt-12">
          <h2 className="max-w-[22ch] text-[clamp(1.7rem,3.4vw,2.4rem)] leading-[1.1]">Try it on a blot you have already measured in Fiji</h2>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="solid"><Link href="/download/">Download</Link></Button>
            <Button asChild><Link href="/pricing/">See pricing</Link></Button>
          </div>
        </div>
      </section>
    </>
  );
}

const Pane = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="border-b bg-panel p-6 last:border-b-0 sm:p-7 lg:border-r lg:border-b-0 lg:last:border-r-0">
    <h3 className="mb-4 text-[15px] font-medium tracking-normal text-muted">{title}</h3>
    {children}
  </div>
);

/** What the three steps give for the demo blot, next to the ratios it was built with. */
function Fold() {
  return (
    <table className="mt-7 w-full text-[15px]">
      <caption className="pb-2 text-left text-muted">Result for the demo blot, whose true ratios are known</caption>
      <thead><tr className="border-b text-sm text-faint"><th scope="col" className="py-2 text-left font-normal">Group</th><th scope="col" className="py-2 text-right font-normal">Designed</th><th scope="col" className="py-2 text-right font-normal">Measured</th></tr></thead>
      <tbody>{example.fold.map((f) => <tr key={f.group} className="border-b"><th scope="row" className="py-2 text-left font-normal">{f.group}</th><td className="num py-2 text-right text-sm text-muted">{f.design.toFixed(2)}</td><td className="num py-2 text-right text-sm">{f.mean.toFixed(3)}</td></tr>)}</tbody>
    </table>
  );
}
