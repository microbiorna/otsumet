import katex from "katex";

/** Typeset at build time as MathML, which browsers render and screen readers can read. No client code, no fonts. */
export function Tex({ children, block }: { children: string; block?: boolean }) {
  const html = katex.renderToString(children, { output: "mathml", displayMode: block, throwOnError: true });
  if (!block) return <span dangerouslySetInnerHTML={{ __html: html }} />;
  return <div tabIndex={0} role="group" aria-label="Formula" className="my-6 overflow-x-auto rounded-lg border bg-panel px-5 py-5 text-lg" dangerouslySetInnerHTML={{ __html: html }} />;
}
