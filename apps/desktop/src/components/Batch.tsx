import type { BatchStatus, Protocol } from "@workspace/shared-types";
import { ArrowLeft, Check, CircleAlert, FileJson, Folder } from "lucide-react";
import { useEffect, useState } from "react";
import { engine } from "@/lib/engine";
import { isMac, isTauri, pickFolder, pickProtocol, revealFile } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { useFeature } from "@/state/prefs";
import { currentProtocol, goHome, useStudio } from "@/state/studio";
import { Button } from "./ui/button";
import { Select, Toggle } from "./ui/controls";

const KINDS = { western_blot: "Western blot", immunofluorescence: "Cells", colocalization: "Colocalization" } as const;
const last = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export function Batch() {
  const allowed = useFeature("batch");
  const image = useStudio((s) => s.image);
  const [folder, setFolder] = useState<string | null>(null);
  const [recursive, setRecursive] = useState(false);
  const [protocol, setProtocol] = useState<Protocol>(() => (image && currentProtocol(`Settings from ${image.name}`)) || { name: "Standard cell count", kind: "immunofluorescence", immunofluorescence: {} });
  const [status, setStatus] = useState<BatchStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = status?.state === "running";

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void engine.batch(status.id).then(setStatus, (e: Error) => setError(e.message)), 350);
    return () => clearInterval(timer);
  }, [running, status?.id]);

  const attempt = async (work: () => Promise<void>) => {
    setError(null);
    await work().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  const load = () => attempt(async () => {
    const path = await pickProtocol();
    if (path) setProtocol(await engine.loadProtocol(path));
  });
  const start = () => attempt(async () => setStatus(await engine.startBatch({ folder: folder!, protocol, recursive })));

  return (
    <div className="flex h-full flex-col">
      <header data-tauri-drag-region className={cn("flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-2", isTauri && isMac && "pl-20")}>
        <Button variant="ghost" size="icon" aria-label="Back to start screen" onClick={goHome}><ArrowLeft /></Button>
        <h1 className="font-medium">Run a protocol on a folder</h1>
      </header>
      <main className="grid min-h-0 flex-1 md:grid-cols-[340px_1fr]">
        <div className="flex flex-col gap-6 overflow-y-auto border-r bg-panel p-5">
          <section>
            <h2 className="mb-2 font-medium">Images</h2>
            <Button className="w-full justify-start" onClick={() => void attempt(async () => { const f = await pickFolder(); if (f) { setFolder(f); setStatus(null); } })}><Folder /><span className="truncate">{folder ? last(folder) : "Choose folder"}</span></Button>
            {folder && <p className="selectable mt-1.5 text-xs break-all text-faint">{folder}</p>}
            <div className="mt-2"><Toggle label="Include subfolders" checked={recursive} onChange={setRecursive} /></div>
          </section>
          <section>
            <h2 className="mb-2 font-medium">Protocol</h2>
            <div className="mb-2 rounded-md border px-3 py-2"><p className="truncate">{protocol.name}</p><p className="text-xs text-faint">{KINDS[protocol.kind]}</p></div>
            <Button className="w-full" onClick={() => void load()}><FileJson />Load protocol file</Button>
            <p className="mt-3 mb-1 text-xs text-faint">Or start from the defaults for</p>
            <Select label="Default protocol" value={null} placeholder="Choose an analysis" options={Object.entries(KINDS).map(([value, label]) => ({ value: value as keyof typeof KINDS, label }))} onChange={(kind) => setProtocol({ name: `Standard ${KINDS[kind].toLowerCase()}`, kind, [kind]: {} })} />
            <p className="mt-3 text-xs leading-[1.5] text-faint">Lanes, bands and cells are found afresh in every image. Regions drawn by hand belong to one image and are left out.</p>
          </section>
          <div className="mt-auto">
            {error && <p role="alert" className="mb-3 border-l-2 border-danger pl-2">{error}</p>}
            {!allowed && <p className="mb-3 border-l-2 border-notice pl-2 text-muted">Folder runs are part of the Pro and Lab plans. Enter a license in Settings.</p>}
            {running ? <Button className="w-full" variant="danger" onClick={() => void engine.cancelBatch(status.id)}>Stop</Button> : <Button className="w-full" variant="solid" disabled={!folder || !allowed} onClick={() => void start()}>Measure folder</Button>}
          </div>
        </div>
        <div className="flex min-h-0 flex-col">
          {status ? <Progress status={status} /> : <div className="m-auto max-w-[46ch] p-8 text-center text-muted">Choose a folder and a protocol. You get one table, an Excel workbook, an audit record with every file's hash, and a methods paragraph. A file that fails is listed and skipped.</div>}
        </div>
      </main>
    </div>
  );
}

function Progress({ status }: { status: BatchStatus }) {
  const done = status.state !== "running";
  const title = { running: `Measuring ${status.completed + 1 > status.total ? status.total : status.completed + 1} of ${status.total}`, done: `Finished ${status.total - status.failed} of ${status.total}`, cancelled: `Stopped after ${status.completed} of ${status.total}`, failed: "The run failed" }[status.state];
  return (
    <>
      <div className="border-b p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold" role="status">{title}</h2>
            <p className="mt-0.5 text-muted">{status.message || (status.failed ? `${status.failed} could not be measured. The reasons are listed below.` : done ? "Every image was measured." : "You can leave this screen; the run continues.")}</p>
          </div>
          {done && status.outputs[0] && isTauri && <Button onClick={() => void revealFile(status.outputs[0]!)}>Show results</Button>}
        </div>
        <div className="mt-4 h-[3px] overflow-hidden rounded-full bg-line"><div className="h-full origin-left bg-text transition-transform duration-300 ease-out" style={{ transform: `scaleX(${status.completed / Math.max(status.total, 1)})` }} /></div>
        {done && !isTauri && status.outputs[0] && <p className="selectable mt-3 text-xs break-all text-faint">{status.outputs[0].replace(/[\\/][^\\/]+$/, "")}</p>}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-2">
        {status.files.map((f) => (
          <li key={f.path} className="grid grid-cols-[16px_1fr_auto] items-start gap-x-2.5 rounded-md px-3 py-1.5">
            <span className="grid h-[19px] place-items-center">{f.status === "done" ? <Check className="size-3.5" aria-label="Done" /> : f.status === "failed" ? <CircleAlert className="size-3.5 text-danger" aria-label="Failed" /> : <i className={cn("size-1.5 rounded-full", f.status === "running" ? "bg-text" : "bg-line-strong")} />}</span>
            <div className="min-w-0"><p className={cn("truncate", f.status === "pending" && "text-faint")}>{f.name}</p>{f.message && <p className="selectable text-xs text-muted">{f.message}</p>}</div>
            <span className="num text-xs leading-[19px] text-faint">{f.status === "done" ? `${f.rows} rows` : ""}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
