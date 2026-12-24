import { FolderOpen, Settings2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import batchImage from "@/assets/demo-batch.webp";
import blotImage from "@/assets/demo-blot.webp";
import cellsImage from "@/assets/demo-cells.webp";
import { brand } from "@/lib/brand";
import { chord, isMac, isTauri, pickImage } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { usePrefs } from "@/state/prefs";
import { dismissError, openBatch, openDemo, openImage, useStudio, type Mode } from "@/state/studio";
import { Button } from "./ui/button";

const MODE_NAMES: Record<Mode, string> = { western_blot: "Blot", immunofluorescence: "Cells", colocalization: "Colocalization", measurement: "Regions" };

export async function openFromDialog(mode?: Mode) {
  const path = await pickImage();
  if (path) await openImage(path, mode);
}

export function Welcome({ onSettings }: { onSettings: () => void }) {
  const { opening, error, image } = useStudio();
  return (
    <div className="flex h-full flex-col">
      <header data-tauri-drag-region className={cn("flex h-11 shrink-0 items-center justify-between px-4", isTauri && isMac && "pl-20")}>
        <span className="font-semibold tracking-[-0.01em]">{brand.name}</span>
        <Button variant="ghost" size="icon" aria-label="Settings" onClick={onSettings}><Settings2 /></Button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-[1180px] gap-x-12 gap-y-8 px-8 py-[clamp(20px,6vh,72px)] lg:grid-cols-[250px_1fr]">
          <div className="flex flex-col gap-8">
            <div>
              <h1 className="text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] text-balance">What are you measuring today?</h1>
              <div className="mt-5 flex flex-col gap-2">
                <Button variant="solid" className="h-9 w-full" disabled={!!opening} onClick={() => void openFromDialog()}><FolderOpen />Open image<kbd className="num ml-auto text-[11px] font-normal opacity-60">{chord("O")}</kbd></Button>
                {image && <Button className="h-9 w-full" onClick={() => useStudio.setState({ screen: "studio" })}>Back to {image.name}</Button>}
              </div>
              <p className="mt-3 text-xs leading-[1.5] text-faint">TIFF, OME-TIFF, CZI, LIF, PNG or JPEG.{isTauri && " You can also drop a file on this window."}</p>
              {opening && <p role="status" className="mt-3 text-muted">Opening {opening}…</p>}
              {error && (
                <div role="alert" className="mt-4 flex items-start justify-between gap-2">
                  <p className="selectable min-w-0 border-l-2 border-danger pl-2 break-words">{error}</p>
                  <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={dismissError}><X /></Button>
                </div>
              )}
            </div>
            <Recents />
          </div>
          <div className="grid content-start gap-4 sm:grid-cols-2">
            <Workflow
              wide image={blotImage} ratio="aspect-[980/410]" alt="Western blot with a target band row and a GAPDH row in eight lanes" title="Western blot"
              text="Find lanes and bands, normalize to a loading control, compare groups." onOpen={() => void openFromDialog("western_blot")} onDemo={() => void openDemo("western_blot")}
            />
            <Workflow
              image={cellsImage} ratio="aspect-[1240/632]" alt="Fluorescence image of cells with blue nuclei, green and magenta vesicles" title="Cells and confocal stacks"
              text="Count nuclei, measure CTCF, score positive cells, test colocalization." onOpen={() => void openFromDialog("immunofluorescence")} onDemo={() => void openDemo("immunofluorescence")}
            />
            <Workflow image={batchImage} ratio="aspect-[1240/632]" alt="Contact sheet of eight cell images" title="Whole folder" text="Run a saved protocol on every image and get one table." openLabel="Choose folder" onOpen={openBatch} />
          </div>
        </div>
      </main>
    </div>
  );
}

function Workflow({ title, text, image, alt, ratio, openLabel = "Open image", onOpen, onDemo, wide }: { title: string; text: string; image: string; alt: string; ratio: string; openLabel?: string; onOpen: () => void; onDemo?: () => void; wide?: boolean }) {
  const busy = useStudio((s) => !!s.opening);
  return (
    <article className={cn("flex flex-col overflow-hidden rounded-lg border bg-panel transition-colors duration-200 hover:border-line-strong", wide && "sm:col-span-2 md:grid md:grid-cols-[1.75fr_1fr]")}>
      <div className={cn("overflow-hidden border-b bg-black", ratio, wide && "md:border-r md:border-b-0")}><img src={image} alt={alt} draggable={false} className="size-full object-cover" /></div>
      <div className="flex flex-1 flex-col p-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
        <p className="mt-1 text-muted text-pretty">{text}</p>
        <div className="mt-auto flex gap-2 pt-4">
          {onDemo && <Button disabled={busy} onClick={onDemo}>Try the demo</Button>}
          <Button disabled={busy} onClick={onOpen}>{openLabel}</Button>
        </div>
      </div>
    </article>
  );
}

function Recents() {
  const { recents, removeRecent } = usePrefs();
  if (!recents.length) return null;
  return (
    <section>
      <h2 className="mb-1.5 font-medium">Recent</h2>
      <ul className="-mx-2">
        {recents.map((r) => (
          <li key={r.path} className="group flex items-center rounded-md hover:bg-raised">
            <button type="button" title={r.path} onClick={() => void openImage(r.path, r.mode)} className="flex min-w-0 flex-1 items-baseline justify-between gap-3 px-2 py-1.5 text-left">
              <span className="truncate">{r.name}</span><span className="text-xs text-faint">{MODE_NAMES[r.mode]}</span>
            </button>
            <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Remove ${r.name} from recent files`} onClick={() => removeRecent(r.path)}><X /></Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Full-window target while a file hovers. */
export function DropVeil({ show }: { show: boolean }): ReactNode {
  const [visible, setVisible] = useState(false);
  useEffect(() => setVisible(show), [show]);
  if (!visible) return null;
  return <div className="pointer-events-none fixed inset-2 z-50 grid place-items-center rounded-lg border-2 border-dashed border-text bg-bg/85 text-[15px] font-medium animate-[fade-in_.12s]">Drop to open</div>;
}
