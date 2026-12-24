import type { ExportRequest, ReportResponse } from "@workspace/shared-types";
import { Check, Copy, FileJson, FileSpreadsheet, FileText, Image as ImageIcon, Lock } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { engine } from "@/lib/engine";
import { fileStem } from "@/lib/format";
import { isTauri, pickSavePath, revealFile } from "@/lib/platform";
import { useFeature } from "@/state/prefs";
import { currentAnalysisId, currentProtocol, useStudio } from "@/state/studio";
import { Button } from "./ui/button";
import { Empty } from "./ui/empty";

type Format = ExportRequest["format"];

const FORMATS: { format: Format; title: string; text: string; icon: ReactNode; feature?: string }[] = [
  { format: "csv", title: "CSV table", text: "Every measurement at full precision", icon: <FileText /> },
  { format: "xlsx", title: "Excel workbook", text: "Tables, summary, settings and methods", icon: <FileSpreadsheet />, feature: "xlsx" },
  { format: "svg", title: "Figure, SVG", text: "Vector, with editable text", icon: <ImageIcon />, feature: "figures" },
  { format: "png", title: "Figure, PNG", text: "300 dpi on white", icon: <ImageIcon />, feature: "figures" },
  { format: "json", title: "Audit record", text: "File hash, settings, version and results", icon: <FileJson /> },
];

export function ExportPanel() {
  const id = useStudio(currentAnalysisId);
  const image = useStudio((s) => s.image)!;
  const mode = useStudio((s) => s.mode);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [note, setNote] = useState<{ text: string; path?: string; bad?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const unlocked = { xlsx: useFeature("xlsx"), figures: useFeature("figures") } as Record<string, boolean>;
  useEffect(() => {
    let live = true;
    if (id) engine.report(id).then((r) => live && setReport(r), () => live && setReport(null));
    else setReport(null);
    return () => {
      live = false;
    };
  }, [id]);
  if (!id || !report) return <div className="min-h-0 flex-1 overflow-y-auto"><Empty title="Nothing to export yet" text="Run an analysis first. Its table, figure, audit record and methods paragraph will be ready here." /></div>;

  const name = `${fileStem(image.name)}-${{ western_blot: "blot", immunofluorescence: "cells", colocalization: "colocalization", measurement: "regions" }[mode]}`;
  const attempt = async (work: () => Promise<void>) => {
    setNote(null);
    try {
      await work();
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : String(e), bad: true });
    }
  };
  const save = (format: Format) => attempt(async () => {
    if (!isTauri) {
      const url = URL.createObjectURL(await engine.render(id, format));
      Object.assign(document.createElement("a"), { href: url, download: `${name}.${format}` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return setNote({ text: `Downloaded ${name}.${format}` });
    }
    const path = await pickSavePath(`${name}.${format}`, format);
    if (!path) return;
    const done = await engine.export({ analysis_id: id, format, path, overwrite: true }); // the save dialog has already asked
    setNote({ text: `Saved ${done.path.split(/[\\/]/).pop()}`, path: done.path });
  });
  const saveProtocol = () => attempt(async () => {
    const protocol = currentProtocol(name);
    const path = protocol && (await pickSavePath(`${name}-protocol.json`, "json"));
    if (!protocol || !path) return;
    const done = await engine.saveProtocol(path, protocol);
    setNote({ text: `Saved ${done.path.split(/[\\/]/).pop()}`, path: done.path });
  });
  const copy = async () => {
    await navigator.clipboard.writeText(report.methods);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <section className="border-b p-3">
        <h3 className="mb-2 font-medium">Save results</h3>
        <ul className="-mx-1">
          {FORMATS.map((f) => {
            const locked = !!f.feature && !unlocked[f.feature];
            return (
              <li key={f.format}>
                <button type="button" onClick={() => (locked ? setNote({ text: `${f.title} is part of the Pro and Lab plans. Enter a license in Settings.`, bad: true }) : void save(f.format))} className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-hover [&_svg]:size-4 [&_svg]:text-faint">
                  {f.icon}
                  <span className="flex-1"><span className="block">{f.title}</span><span className="block text-xs text-faint">{f.text}</span></span>
                  {locked && <Lock aria-label="Needs a paid plan" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div aria-live="polite">
          {note && (
            <p className={`mt-2 flex items-center justify-between gap-2 border-l-2 pl-2 ${note.bad ? "border-danger" : "border-text"}`}>
              <span className="text-muted">{note.text}</span>
              {note.path && isTauri && <Button size="sm" onClick={() => void revealFile(note.path!)}>Show</Button>}
            </p>
          )}
        </div>
      </section>
      <section className="border-b p-3">
        <header className="mb-2 flex items-center justify-between">
          <h3 className="font-medium">Materials &amp; Methods</h3>
          <Button size="sm" onClick={() => void copy()}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}</Button>
        </header>
        <p className="selectable leading-[1.6] text-muted">{report.methods}</p>
      </section>
      {mode !== "measurement" && (
        <section className="p-3">
          <h3 className="font-medium">Reuse these settings</h3>
          <p className="mt-1 mb-2 text-muted">Save them as a protocol and run it on a whole folder from the start screen.</p>
          <Button onClick={() => void saveProtocol()}>Save protocol</Button>
        </section>
      )}
    </div>
  );
}
