import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Batch } from "@/components/Batch";
import { PathPrompt } from "@/components/PathPrompt";
import { Settings } from "@/components/Settings";
import { Studio } from "@/components/Studio";
import { DropVeil, openFromDialog, Welcome } from "@/components/Welcome";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/controls";
import { camera } from "@/canvas/view-store";
import { connect, engine } from "@/lib/engine";
import { hasCommand, isTauri, onFilesDropped } from "@/lib/platform";
import { applyTheme, usePrefs } from "@/state/prefs";
import { openImage, redo, removeSelected, run, setPlane, toggleChannel, undo, useStudio, type Tool } from "@/state/studio";

const TOOL_KEYS: Record<string, Tool> = { v: "select", r: "rect", e: "ellipse", p: "polygon", l: "lane", b: "background" };

function onKeyDown(e: KeyboardEvent, openSettings: () => void) {
  if ((e.target as HTMLElement).closest("input, textarea, [contenteditable]") || document.querySelector("[role=dialog]")) return;
  const s = useStudio.getState();
  const key = e.key.toLowerCase();
  const studio = s.screen === "studio" && !!s.image;
  const act = (fn: () => void) => {
    e.preventDefault();
    fn();
  };
  if (hasCommand(e)) {
    if (key === "o") act(() => void openFromDialog());
    else if (key === ",") act(openSettings);
    else if (!studio) return;
    else if (key === "0") act(() => camera.fit());
    else if (key === "1") act(() => camera.actualSize());
    else if (key === "=" || key === "+") act(() => camera.zoomBy(1.4));
    else if (key === "-") act(() => camera.zoomBy(1 / 1.4));
    else if (key === "z") act(e.shiftKey ? redo : undo);
    else if (key === "y") act(redo);
    else if (key === "b") act(() => document.querySelector<HTMLElement>("[data-shortcut=toggle-left]")?.click());
    return;
  }
  if (!studio) return;
  const digit = /^Digit([1-5])$/.exec(e.code); // by position, so Alt and non-US layouts still work
  if (digit && !e.shiftKey) act(() => toggleChannel(Number(digit[1]) - 1, e.altKey));
  else if (e.altKey) return;
  else if (key === "m") act(() => { useStudio.setState({ tab: "results" }); void run(); });
  else if (key === "o") act(() => useStudio.setState({ showMask: !s.showMask }));
  else if (key === "[") act(() => setPlane({ z: s.z - 1 }));
  else if (key === "]") act(() => setPlane({ z: s.z + 1 }));
  else if (key === "delete" || key === "backspace") act(removeSelected);
  else if (key === "escape") act(() => useStudio.setState({ tool: "select", selectedRegion: null, selectedBand: null, selectedCell: null }));
  else if (key in TOOL_KEYS) {
    const tool = TOOL_KEYS[key]!;
    if ((tool === "lane") === (s.mode === "western_blot") || (tool !== "lane" && tool !== "background")) act(() => useStudio.setState({ tool }));
  }
}

export function App() {
  const screen = useStudio((s) => s.screen);
  const [settings, setSettings] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [state, setState] = useState<"starting" | "ready" | { failed: string }>("starting");

  const start = () => {
    setState("starting");
    connect().then(async () => {
      usePrefs.getState().setLicense(await engine.license());
      setState("ready");
    }).catch((e: unknown) => {
      const failed = e instanceof Error ? e.message : String(e);
      setState({ failed });
      if (isTauri) void invoke("report_failure", { message: `${failed} (${e instanceof Error && e.cause ? String(e.cause) : "no further detail"})` });
    });
  };
  useEffect(start, []);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: light)");
    const sync = () => applyTheme(usePrefs.getState().theme);
    media.addEventListener("change", sync);
    const keys = (e: KeyboardEvent) => onKeyDown(e, () => setSettings(true));
    window.addEventListener("keydown", keys);
    let release = () => {};
    let gone = false;
    void onFilesDropped((paths) => {
      setHovering(false);
      if (paths[0]) void openImage(paths[0]);
    }, setHovering).then((off) => (gone ? off() : (release = off)));
    return () => {
      gone = true;
      release();
      media.removeEventListener("change", sync);
      window.removeEventListener("keydown", keys);
    };
  }, []);

  if (state !== "ready") return <Boot failed={state === "starting" ? null : state.failed} onRetry={start} />;
  return (
    <TooltipProvider delayDuration={450} skipDelayDuration={200}>
      {screen === "welcome" ? <Welcome onSettings={() => setSettings(true)} /> : screen === "batch" ? <Batch /> : <Studio onSettings={() => setSettings(true)} />}
      <Settings open={settings} onOpenChange={setSettings} />
      <PathPrompt />
      <DropVeil show={hovering} />
    </TooltipProvider>
  );
}

function Boot({ failed, onRetry }: { failed: string | null; onRetry: () => void }) {
  return (
    <main data-tauri-drag-region className="grid h-full place-items-center p-8">
      {failed ? (
        <div role="alert" className="flex max-w-[46ch] flex-col items-start gap-3">
          <h1 className="text-[15px] font-semibold">The analysis engine did not start</h1>
          <p className="selectable text-muted">{failed}</p>
          <Button onClick={onRetry}>Try again</Button>
        </div>
      ) : (
        <div role="status" className="flex flex-col items-center gap-3 text-muted animate-[fade-in_.4s_.5s_both]">
          <div className="relative h-px w-44 overflow-hidden bg-line"><span className="absolute inset-y-0 w-1/4 animate-[sweep_1.1s_linear_infinite] bg-text" /></div>
          Starting the analysis engine
        </div>
      )}
    </main>
  );
}
