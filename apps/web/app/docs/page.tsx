import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Copy } from "@/components/copy";
import { Tex } from "@/components/math";
import { Toc } from "@/components/toc";
import { references, type ReferenceId } from "@/lib/references";
import { brand } from "@/lib/site";
import { comparisons, provenance } from "@/lib/validation";

export const metadata: Metadata = { title: "Documentation", description: `Every formula ${brand.name} uses, how closely each matches Fiji, and how to cite the software.` };

const SECTIONS = [
  { id: "raw", title: "Raw pixels" }, { id: "regions", title: "Region statistics" }, { id: "ctcf", title: "CTCF" }, { id: "threshold", title: "Thresholds" }, { id: "background", title: "Background" },
  { id: "watershed", title: "Watershed" }, { id: "blot", title: "Western blots" }, { id: "colocalization", title: "Colocalization" }, { id: "assistant", title: "Assistant" }, { id: "batch", title: "Protocols and folders" },
  { id: "files", title: "File formats" }, { id: "equivalence", title: "Fiji equivalence report" }, { id: "cite", title: "How to cite" }, { id: "references", title: "References" },
];

const order = Object.keys(references) as ReferenceId[];
const Cite = ({ of }: { of: ReferenceId }) => <a href={`#ref-${of}`} className="underline decoration-line-strong underline-offset-4 hover:decoration-text">{references[of][0].split(/[ ,]/)[0]} {references[of][3]}</a>;
const C = ({ children }: { children: ReactNode }) => <code className="num rounded bg-raised px-1.5 py-0.5 text-[0.88em]">{children}</code>;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section id={id} className="border-t pt-12 pb-14 first:border-t-0 first:pt-0 [&_h3]:mt-9 [&_h3]:mb-2 [&_h3]:text-xl [&_p]:my-4 [&_p]:text-muted [&_strong]:font-medium [&_strong]:text-text [&_li]:text-muted"><h2 className="mb-5 text-3xl">{title}</h2>{children}</section>;
}

function Table({ head, rows, wide }: { head: string[]; rows: ReactNode[][]; wide?: boolean }) {
  return (
    <div className="my-6 overflow-x-auto" tabIndex={0} role="region" aria-label={`Table: ${head.join(", ")}`}>
      <table className={wide ? "w-full min-w-[600px] text-[15px]" : "w-full text-[15px]"}>
        <thead><tr className="border-b text-left text-sm text-faint">{head.map((h) => <th key={h} scope="col" className="pr-5 pb-2.5 font-normal last:pr-0">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-b align-top">{r.map((c, k) => (k === 0 ? <th key={k} scope="row" className="py-3 pr-5 text-left font-medium">{c}</th> : <td key={k} className="py-3 pr-5 text-muted last:pr-0">{c}</td>))}</tr>)}</tbody>
      </table>
    </div>
  );
}

const key = brand.slug.replaceAll("-", "");
const BIBTEX = `@software{${key}${brand.copyrightYear},
  author  = {${brand.copyrightHolder}},
  title   = {${brand.name}},
  version = {${brand.version}},
  year    = {${brand.copyrightYear}},
  url     = {https://${brand.domain}}
}`;
const [first, ...last] = brand.copyrightHolder.split(" ");
const APA = `${last.join(" ")}, ${first?.[0]}. (${brand.copyrightYear}). ${brand.name} (Version ${brand.version}) [Computer software]. https://${brand.domain}`;

function Snippet({ label, text }: { label: string; text: string }) {
  return (
    <div className="my-5">
      <div className="flex items-center justify-between rounded-t-lg border border-b-0 bg-raised py-1 pr-1 pl-4 text-[15px] font-medium">{label}<Copy text={text} label={`Copy ${label}`} /></div>
      <pre className="num overflow-x-auto rounded-b-lg border bg-panel p-4 text-sm leading-[1.7] whitespace-pre-wrap">{text}</pre>
    </div>
  );
}

export default function Docs() {
  return (
    <div className="shell pt-14 sm:pt-20">
      <h1 className="max-w-[16ch] text-[clamp(2.4rem,6vw,4.2rem)] leading-[1]">What each number means</h1>
      <p className="mt-6 max-w-[60ch] text-lg text-muted">Every formula the engine uses, the ImageJ rule it follows, and the measured difference between the two.</p>
      <div className="mt-14 grid gap-x-16 lg:grid-cols-[210px_minmax(0,1fr)]">
        <Toc items={SECTIONS} />
        <article className="max-w-[76ch] min-w-0">
          <Section id="raw" title="Raw pixels">
            <p>Images are held in memory exactly as they were stored: 8-bit, 16-bit or 32-bit. The array is locked against writing. Measurements are calculated in 64-bit floating point, and sums over integer images are exact.</p>
            <p>Brightness, contrast, gamma and color are applied by the graphics card while drawing. They are not part of any request to the engine, and an automated test confirms that changing them leaves every result identical to the last digit.</p>
            <p>Smoothing and background flattening can help to <strong>find</strong> nuclei. Intensities are then read from the untouched image under the resulting outline.</p>
          </Section>

          <Section id="regions" title="Region statistics">
            <p>Definitions follow ImageJ’s <C>Analyze ▸ Measure</C>. A region holds <Tex>{"N"}</Tex> pixels with values <Tex>{"I_i"}</Tex>; <Tex>{"p"}</Tex> is the pixel size.</p>
            <h3>IntDen and RawIntDen</h3>
            <Tex block>{"\\mathrm{RawIntDen} = \\sum_{i=1}^{N} I_i \\qquad\\qquad \\mathrm{IntDen} = \\mathrm{Area} \\times \\mathrm{Mean} = p^2 \\sum_{i=1}^{N} I_i"}</Tex>
            <p>RawIntDen is a plain sum of stored values. IntDen is calibrated, so it depends on the pixel size: the two are equal only when the image has no calibration. Report which one you used, and never compare IntDen between images with different pixel sizes without saying so.</p>
            <Table head={["Value", "Definition"]} rows={[
              ["Area", <Tex key="a">{"N p^2"}</Tex>],
              ["Mean", <Tex key="m">{"\\tfrac{1}{N}\\sum I_i"}</Tex>],
              ["StdDev", <><Tex>{"\\sqrt{\\tfrac{1}{N-1}\\sum (I_i-\\mathrm{Mean})^2}"}</Tex>, the sample standard deviation</>],
              ["Median", "For integer images, the first level at which the cumulative count exceeds N/2"],
              ["Mode", "The most frequent level; the lowest one if several tie"],
              ["%Area", "Share of pixels that are not zero"],
              ["Perimeter", <>Length of the outline along pixel edges, minus <Tex>{"2-\\sqrt{2}"}</Tex> for every cut corner</>],
              ["Circularity", <><Tex>{"4\\pi\\,\\mathrm{Area}/\\mathrm{Perimeter}^2"}</Tex>, capped at 1</>],
              ["Feret, MinFeret", "Largest and smallest distance between parallel lines touching the outline"],
            ]} />
          </Section>

          <Section id="ctcf" title="CTCF">
            <p>Corrected total cell fluorescence removes the background each cell sits on:</p>
            <Tex block>{"\\mathrm{CTCF} = \\mathrm{RawIntDen} - N \\times \\overline{I}_{\\mathrm{background}}"}</Tex>
            <p>Draw a background region to use its mean, as in the manual method. Without one, the mean is taken over pixels at least two nuclear radii from any nucleus, leaving out values more than three standard deviations from the median. The value used is listed with the results.</p>
          </Section>

          <Section id="threshold" title="Thresholds">
            <p>Seven methods are available: ImageJ’s Default, <Cite of="otsu" />, <Cite of="li" />, <Cite of="yen" />, Triangle (<Cite of="zack" />), IsoData (<Cite of="ridler" />) and Moments (<Cite of="tsai" />).</p>
            <h3>Histogram</h3>
            <p><strong>256 bins</strong> is ImageJ’s default. The image is mapped to 8 bits between its minimum and maximum, the method runs on 256 bins, and bin <Tex>{"t"}</Tex> is scaled back. On a dark background the signal starts one bin higher:</p>
            <Tex block>{"T = I_{\\min} + \\frac{t+1}{255}\\,(I_{\\max}-I_{\\min})"}</Tex>
            <p><strong>16-bit</strong> matches ImageJ’s option of the same name: one bin per gray level, and pixels at or above <Tex>{"t"}</Tex> count as signal. The two modes can give quite different levels on the same image, so the choice is part of the audit record.</p>
          </Section>

          <Section id="background" title="Background">
            <h3>Rolling ball</h3>
            <p>A ball of the given radius rolls along the underside of the intensity surface; whatever it cannot reach is signal (<Cite of="sternberg" />). In array terms it is a gray-scale opening with the ball’s height map <Tex>{"B"}</Tex>:</p>
            <Tex block>{"\\mathrm{bg}(x) = \\max_{u}\\Bigl[\\min_{v}\\bigl(I(x+u+v) - B(v)\\bigr) + B(u)\\Bigr]"}</Tex>
            <p>Like ImageJ, the image is smoothed with a 3 × 3 mean first and reduced by a factor of 2, 4 or 8 for radii above 10, 30 and 100 pixels. Choose a radius larger than the largest object you want to keep.</p>
            <h3>Sliding paraboloid</h3>
            <p>The ball is replaced by a parabola with the same curvature at its tip, slid along rows, columns and both diagonals. It handles any radius without reducing the image, and copes better with corners. One detail is deliberately less precise than it could be: the estimate for the four image corners repeats ImageJ’s single-precision rounding, because its result depends on it.</p>
          </Section>

          <Section id="watershed" title="Watershed">
            <p>Touching nuclei are separated the way ImageJ’s <C>Process ▸ Binary ▸ Watershed</C> does it. Each pixel gets its distance to the nearest background pixel. Peaks that stand out by more than half a pixel seed one object each, and the seeds grow downhill until they are one pixel apart.</p>
            <p>If nuclei are missing or fused in dense tissue, the optional Cellpose model (<Cite of="stringer" />) can replace this step. It has to be installed separately, and the audit record says which one was used.</p>
          </Section>

          <Section id="blot" title="Western blots">
            <h3>Profile integration, as in ImageJ’s Gel Analyzer</h3>
            <p>Each lane of width <Tex>{"w"}</Tex> is averaged across to a profile <Tex>{"P(y)"}</Tex>. A band spans the rows between its two valleys, <Tex>{"a"}</Tex> and <Tex>{"b"}</Tex>, which are joined by a straight baseline:</p>
            <Tex block>{"S = \\sum_{y=a}^{b}\\Bigl[P(y) - P(a) - \\frac{y-a}{b-a}\\bigl(P(b)-P(a)\\bigr)\\Bigr]"}</Tex>
            <p>ImageJ measures this area on a plotted curve, so its unit depends on the size of the plot. Here it is computed from the numbers. The reported volume is <Tex>{"S \\times w"}</Tex>, which makes it comparable with the two-dimensional methods below.</p>
            <h3>Two-dimensional sums</h3>
            <p><strong>Rolling ball</strong> subtracts a curved background from the blot, removes the small floor that noise leaves behind, and adds up the band’s rectangle. <strong>Local edge</strong> subtracts the median of four rows just above and below each band.</p>
            <h3>Normalization and fold change</h3>
            <Tex block>{"F_{\\ell} = \\frac{S_{\\ell}^{\\mathrm{target}} / S_{\\ell}^{\\mathrm{loading}}}{\\operatorname{mean}_{k \\in \\mathrm{control}}\\bigl(S_{k}^{\\mathrm{target}} / S_{k}^{\\mathrm{loading}}\\bigr)}"}</Tex>
            <p>A missing band is measured at its row’s position and reported as close to zero, not left out. Saturated pixels trigger a warning, because the true signal is then unknown.</p>
          </Section>

          <Section id="colocalization" title="Colocalization">
            <h3>Pearson</h3>
            <Tex block>{"r = \\frac{\\sum (A_i-\\overline{A})(B_i-\\overline{B})}{\\sqrt{\\sum (A_i-\\overline{A})^2 \\; \\sum (B_i-\\overline{B})^2}}"}</Tex>
            <h3>Manders</h3>
            <p><Tex>{"M_1"}</Tex> is the share of channel A’s intensity found where channel B is present, and <Tex>{"M_2"}</Tex> the reverse (<Cite of="manders" />). Without thresholds, “present” means above zero, which camera offset makes true almost everywhere. Use the thresholded versions.</p>
            <Tex block>{"tM_1 = \\frac{\\sum_{B_i \\ge T_B} A_i}{\\sum A_i} \\qquad\\qquad tM_2 = \\frac{\\sum_{A_i \\ge T_A} B_i}{\\sum B_i}"}</Tex>
            <h3>Costes’ automatic thresholds</h3>
            <p>Both thresholds slide down the orthogonal regression line <Tex>{"T_B = m\\,T_A + b"}</Tex> until the pixels below them are no longer correlated (<Cite of="costes" />):</p>
            <Tex block>{"m = \\frac{\\sigma_B^2 - \\sigma_A^2 + \\sqrt{(\\sigma_B^2-\\sigma_A^2)^2 + 4\\,\\sigma_{AB}^2}}{2\\,\\sigma_{AB}}, \\qquad b = \\overline{B} - m\\,\\overline{A}"}</Tex>
            <p>If the channels are not positively correlated, the method does not apply, and the app says so instead of printing a number. Prefer a single optical section: a projection stacks signals from different depths.</p>
          </Section>

          <Section id="assistant" title="Assistant">
            <p>The assistant turns a sentence into settings. Its output follows a fixed schema that has no field for a measurement, unknown fields are rejected, and channel and slice numbers are checked against the open image. The steps you approve are written by the program from the checked settings, not by a language model.</p>
            <Table wide head={["Assistant", "Runs", "Receives"]} rows={[
              ["Built-in", "On your computer, no setup", "Nothing leaves the app"],
              ["Ollama", "On your computer", "Your words and channel names"],
              ["Claude or OpenAI", "At the provider, with your API key", "Your words, channel names, image size and pixel size. Never pixels or file names"],
            ]} />
            <p>API keys are used for the request and forgotten when you quit. If a model’s answer fails the checks, the built-in assistant takes over and tells you.</p>
          </Section>

          <Section id="batch" title="Protocols and folders">
            <p>Save the settings of any analysis as a protocol, a small JSON file you can share or attach to a paper. Running it on a folder gives one table for all images, an Excel workbook, an audit record with every file’s SHA-256, and a methods paragraph. Lanes, bands and cells are found afresh in each image. A file that cannot be read is listed with the reason and skipped.</p>
          </Section>

          <Section id="files" title="File formats">
            <Table wide head={["Format", "Read as"]} rows={[
              ["TIFF, OME-TIFF, ImageJ TIFF", "8, 16 or 32-bit, several channels, Z and time, with calibration"],
              ["Zeiss .czi, Leica .lif", "Original bit depth, scenes or series, channel names, calibration"],
              ["PNG", "8 or 16-bit"],
              ["JPEG", "Accepted with a warning: compression has already changed the intensities"],
            ]} />
            <p>Print resolutions such as 300 dpi are not mistaken for a pixel size. If a file has none, lengths are given in pixels until you enter one.</p>
          </Section>

          <Section id="equivalence" title="Fiji equivalence report">
            <p>The reference numbers come from Fiji with ImageJ {provenance.imagej} and Coloc 2 {provenance.coloc2}, recorded on {provenance.generated}. The images, the ImageJ macros that measured them and Fiji’s output are in the repository under <C>tests/validation</C>. The comparison runs on every change to the code.</p>
            <Table wide head={["Operation", "Compared", "Largest difference"]} rows={comparisons.map((c) => [c.name, c.compared, c.difference])} />
            <p>The remaining differences are rounding: ImageJ calculates backgrounds in 32-bit floating point and rounds 16-bit results to whole gray levels. For Costes’ thresholds, Coloc 2’s own two search modes differ by one gray level on the same images.</p>
            <h3>Where we differ on purpose</h3>
            <p><strong>Moments with the 16-bit histogram.</strong> ImageJ {provenance.imagej} multiplies gray levels in 32-bit integers, which overflow above 1,290 and give a meaningless threshold. We return the correct one. A test shows that the overflow explains the difference exactly.</p>
            <p><strong>Perimeter of a mask.</strong> ImageJ traces outlines in two slightly different ways. We follow <C>Analyze Particles</C>; <C>Edit ▸ Selection ▸ Create Selection</C> gives perimeters up to 0.5% different on our test cells, and more for rectangles and objects with holes.</p>
            <h3>Tests against known answers</h3>
            <Table wide head={["What", "Required on every build"]} rows={[
              ["RawIntDen, area, mean, min, max", "Exact on objects with known pixels"],
              ["CTCF", "Within 0.1% of the signal the cells were built with"],
              ["Fold change, all three methods", "Within 1% of the designed 0.5×, 2× and 3×"],
              ["Pearson, Manders", "Within 0.001% of the designed coefficients"],
              ["Display settings", "No change in any digit"],
            ]} />
            <h3>Run it yourself</h3>
            <p>Open <C>tests/validation/macros/run_all.ijm</C> in Fiji and choose the <C>tests/validation</C> folder. It measures the same images and writes the same CSV files, which you can then compare.</p>
          </Section>

          <Section id="cite" title="How to cite">
            <p>Cite the software with its version, and ImageJ for the algorithms it follows (<Cite of="schneider" />). The app writes a matching methods paragraph for every analysis.</p>
            <Snippet label="BibTeX" text={BIBTEX} />
            <Snippet label="APA" text={APA} />
          </Section>

          <Section id="references" title="References">
            <ol className="flex flex-col gap-3.5 text-[15px]">
              {order.map((id) => {
                const [who, title, where, year, doi] = references[id];
                return <li key={id} id={`ref-${id}`}>{who} ({year}). {title}. <em>{where}</em>. <a href={`https://doi.org/${doi}`} className="break-all underline decoration-line-strong underline-offset-4 hover:decoration-text">doi:{doi}</a></li>;
              })}
            </ol>
          </Section>
        </article>
      </div>
    </div>
  );
}
