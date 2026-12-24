import { Circle, Hand, House, MousePointer2, PanelLeft, Redo2, RectangleHorizontal, Settings2, Spline, SquareDashed, Undo2, Columns3 } from "lucide-react";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { Viewer } from "@/canvas/Viewer";
import { chord, isMac, isTauri } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { usePrefs } from "@/state/prefs";
import { goHome, openImage, redo, undo, useStudio, type PanelTab, type Tool } from "@/state/studio";
import { Assistant } from "./Assistant";
import { ChannelPanel } from "./ChannelPanel";
import { ExportPanel } from "./ExportPanel";
import { Guide } from "./Guide";
import { Button } from "./ui/button";
import { Select, Tooltip } from "./ui/controls";

// Charts are the heaviest dependency; load them when results are first shown.
const Results = lazy(() => import("./Results").then((m) => ({ default: m.Results })));

export function Studio({ onSettings }: { onSettings: () => void }) {
  const panels = usePrefs((s) => s.panels);
  const setPanels = usePrefs((s) => s.setPanels);
  const [left, setLeft] = useState(true);
  return (
    <div className="flex h-full flex-col">
      <Toolbar onSettings={onSettings} left={left} onLeft={() => setLeft(!left)} />
      <Group orientation="horizontal" className="min-h-0 flex-1" defaultLayout={left && panels ? panels : undefined} onLayoutChanged={(layout) => left && setPanels(layout)} key={left ? "with" : "without"}>
        {left && (
          <>
            <Panel id="channels" defaultSize={264} minSize={220} maxSize={380} groupResizeBehavior="preserve-pixel-size"><ChannelPanel /></Panel>
            <Divider />
          </>
        )}
        <Panel id="viewer" minSize={320}><main className="size-full"><Viewer /></main></Panel>
        <Divider />
        <Panel id="inspector" defaultSize={384} minSize={320} maxSize={640} groupResizeBehavior="preserve-pixel-size"><Inspector /></Panel>
      </Group>
    </div>
  );
}

const Divider = () => <Separator className="relative w-px bg-line outline-none after:absolute after:inset-y-0 after:-inset-x-[3px] after:transition-colors hover:after:bg-line-strong focus-visible:after:bg-text data-[separator=active]:after:bg-line-strong" />;

const TOOLS: { tool: Tool; label: string; key: string; icon: ReactNode }[] = [
  { tool: "select", label: "Select and move", key: "V", icon: <MousePointer2 /> },
  { tool: "pan", label: "Pan", key: "Space", icon: <Hand /> },
  { tool: "rect", label: "Rectangle region", key: "R", icon: <RectangleHorizontal /> },
  { tool: "ellipse", label: "Ellipse region", key: "E", icon: <Circle /> },
  { tool: "polygon", label: "Polygon region", key: "P", icon: <Spline /> },
];

function Toolbar({ onSettings, left, onLeft }: { onSettings: () => void; left: boolean; onLeft: () => void }) {
  const { image, tool, mode, past, future } = useStudio();
  const tools = mode === "western_blot" ? [...TOOLS, { tool: "lane" as Tool, label: "Draw a lane", key: "L", icon: <Columns3 /> }] : [...TOOLS, { tool: "background" as Tool, label: "Background region", key: "B", icon: <SquareDashed /> }];
  const series = image?.series_names ?? [];
  return (
    <header data-tauri-drag-region className={cn("grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b bg-panel px-2", isTauri && isMac && "pl-20")}>
      <div data-tauri-drag-region className="flex min-w-0 items-center gap-1">
        <Tooltip label="Start screen"><Button variant="ghost" size="icon" aria-label="Start screen" onClick={goHome}><House /></Button></Tooltip>
        <Tooltip label={left ? "Hide channels" : "Show channels"} keys={chord("B")}><Button variant="ghost" size="icon" aria-label="Toggle channel panel" aria-pressed={left} onClick={onLeft} data-shortcut="toggle-left"><PanelLeft /></Button></Tooltip>
        <h1 className="ml-1.5 truncate font-medium" title={image?.path ?? undefined}>{image?.name}</h1>
        {series.length > 1 && image?.path && <Select label="Series" className="ml-2 w-40" value={String(image.series)} options={series.map((n, i) => ({ value: String(i), label: n }))} onChange={(v) => void openImage(image.path!, mode, Number(v))} />}
      </div>
      <div role="toolbar" aria-label="Tools" className="flex items-center gap-0.5">
        {tools.map((t) => (
          <Tooltip key={t.tool} label={t.label} keys={t.key}>
            <Button variant="ghost" size="icon" aria-label={t.label} aria-pressed={tool === t.tool} className={cn(tool === t.tool && "bg-hover text-text")} onClick={() => useStudio.setState({ tool: t.tool })}>{t.icon}</Button>
          </Tooltip>
        ))}
        <i className="mx-1.5 h-4 w-px bg-line-strong" />
        <Tooltip label="Undo" keys={chord("Z")}><Button variant="ghost" size="icon" aria-label="Undo" disabled={!past.length} onClick={undo}><Undo2 /></Button></Tooltip>
        <Tooltip label="Redo" keys={chord("Z", true)}><Button variant="ghost" size="icon" aria-label="Redo" disabled={!future.length} onClick={redo}><Redo2 /></Button></Tooltip>
      </div>
      <div data-tauri-drag-region className="flex items-center justify-end">
        <Tooltip label="Settings and shortcuts" keys={chord(",")}><Button variant="ghost" size="icon" aria-label="Settings" onClick={onSettings}><Settings2 /></Button></Tooltip>
      </div>
    </header>
  );
}

const TABS: { id: PanelTab; label: string }[] = [
  { id: "guide", label: "Guide" },
  { id: "results", label: "Results" },
  { id: "assistant", label: "Assistant" },
  { id: "export", label: "Export" },
];

function Inspector() {
  const { tab, running, error } = useStudio();
  return (
    <aside aria-label="Analysis" className="flex h-full flex-col bg-panel">
      <div role="tablist" aria-label="Analysis" className="relative flex h-10 shrink-0 items-stretch border-b px-1.5">
        {TABS.map((t, i) => (
          <button
            key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="tabpanel" tabIndex={tab === t.id ? 0 : -1} onClick={() => useStudio.setState({ tab: t.id })}
            onKeyDown={(e) => {
              const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
              if (!d) return;
              const next = TABS[(i + d + TABS.length) % TABS.length]!;
              useStudio.setState({ tab: next.id });
              document.getElementById(`tab-${next.id}`)?.focus();
            }}
            className={cn("relative px-2.5 transition-colors after:absolute after:inset-x-2.5 after:-bottom-px after:h-px after:transition-colors", tab === t.id ? "text-text after:bg-text" : "text-muted hover:text-text")}
          >
            {t.label}
          </button>
        ))}
        {running && <span role="status" aria-label="Analyzing" className="absolute inset-x-0 -bottom-px h-px overflow-hidden"><span className="absolute inset-y-0 w-1/4 animate-[sweep_1.1s_linear_infinite] bg-text" /></span>}
      </div>
      {error && (
        <div role="alert" className="flex items-start justify-between gap-3 border-b px-3 py-2.5">
          <p className="selectable border-l-2 border-danger pl-2">{error}</p>
          <Button size="sm" variant="ghost" onClick={() => useStudio.setState({ error: null })}>Dismiss</Button>
        </div>
      )}
      <div role="tabpanel" id="tabpanel" aria-labelledby={`tab-${tab}`} className="flex min-h-0 flex-1 flex-col">
        {tab === "guide" ? <Guide /> : tab === "results" ? <Suspense fallback={null}><Results /></Suspense> : tab === "export" ? <ExportPanel /> : null}
        {/* Stays mounted, so the conversation survives a look at the results. */}
        <div className={cn("min-h-0 flex-1 flex-col", tab === "assistant" ? "flex" : "hidden")}><Assistant /></div>
      </div>
    </aside>
  );
}
