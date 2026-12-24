import type { AiProviderInfo, AiResponse } from "@workspace/shared-types";
import { ArrowUp, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { engine } from "@/lib/engine";
import { useFeature } from "@/state/prefs";
import { applyRecipe, useStudio } from "@/state/studio";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/controls";

type Provider = AiProviderInfo["id"];
interface Turn { id: number; text: string; answer?: AiResponse; error?: string; applied?: boolean }

const EXAMPLES = {
  western_blot: ["Normalize to GAPDH, lanes 1-2 are control, 3-4 siRNA", "Use rolling ball 40 and 8 lanes"],
  other: ["Count nuclei and score positive cells in the marker channel", "Colocalization of channel 2 and channel 3 in slice 4"],
};

let nextId = 1;

/** Proposes settings and waits. Nothing runs until the user presses the button on a recipe. */
export function Assistant() {
  const image = useStudio((s) => s.image)!;
  const mode = useStudio((s) => s.mode);
  const allowed = useFeature("assistant_models");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<AiProviderInfo[]>([]);
  const [provider, setProvider] = useState<Provider>("rules");
  // Session memory only. The key is never written to disk by the interface or the engine.
  const [keys, setKeys] = useState<Partial<Record<Provider, string>>>({});
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    engine.providers().then(setProviders, () => {});
  }, []);
  useEffect(() => {
    if (turns.length) void end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns]);

  const info = providers.find((p) => p.id === provider);
  const needsKey = (provider === "anthropic" || provider === "openai") && !info?.ready;

  const ask = async (request: string) => {
    const words = request.trim();
    if (!words || busy) return;
    const id = nextId++;
    setTurns((t) => [...t, { id, text: words }]);
    setText("");
    setBusy(true);
    const finish = (patch: Partial<Turn>) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    try {
      const model = provider === "ollama" ? (info?.models[0] ?? null) : null;
      finish({ answer: await engine.ask({ text: words, image_id: image.id, provider, model, api_key: keys[provider] || null }) });
    } catch (e) {
      finish({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const examples = mode === "western_blot" ? EXAMPLES.western_blot : EXAMPLES.other;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!turns.length && (
          <div className="p-2">
            <h3 className="font-medium">Describe the analysis in your own words</h3>
            <p className="mt-1.5 text-muted">The assistant fills in the settings and shows them to you. It never sees the image and cannot report numbers. Measuring starts when you approve.</p>
            <ul className="mt-4 flex flex-col gap-1.5">
              {examples.map((e) => <li key={e}><button type="button" onClick={() => void ask(e)} className="w-full rounded-md border border-line-strong px-2.5 py-2 text-left text-muted transition-colors hover:bg-hover hover:text-text">{e}</button></li>)}
            </ul>
          </div>
        )}
        <ol className="flex flex-col gap-4">
          {turns.map((t) => (
            <li key={t.id} className="flex flex-col gap-2 animate-[pop-in_.22s_var(--ease)]">
              <p className="selectable self-end rounded-lg bg-raised px-3 py-2">{t.text}</p>
              {t.error && <p className="border-l-2 border-danger pl-2 text-muted">{t.error}</p>}
              {t.answer && <RecipeCard answer={t.answer} applied={!!t.applied} onApply={() => { void applyRecipe(t.answer!.recipe); setTurns((all) => all.map((x) => (x.id === t.id ? { ...x, applied: true } : x))); }} />}
              {!t.answer && !t.error && <Waiting />}
            </li>
          ))}
        </ol>
        <div ref={end} />
      </div>
      <form className="border-t p-3" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
        <div className="relative">
          <textarea
            value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="Describe the analysis" placeholder="For example: count nuclei, skip those on the edge"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(text); } }}
            className="selectable w-full resize-none rounded-md border border-line-strong bg-bg py-2 pr-10 pl-2.5 placeholder:text-faint focus-visible:border-text focus-visible:outline-none"
          />
          <Button type="submit" variant="solid" size="icon-sm" className="absolute right-2 bottom-3.5" aria-label="Send" disabled={!text.trim() || busy}><ArrowUp /></Button>
        </div>
        <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-2">
          <Select<Provider> label="Assistant" className="w-32" value={provider} onChange={setProvider} options={(providers.length ? providers : [{ id: "rules" as const, label: "Built-in", detail: "" }]).map((p) => ({ value: p.id, label: p.label, detail: p.detail }))} />
          {needsKey ? <Input type="password" aria-label={`${info?.label} API key`} placeholder="API key, kept until you quit" value={keys[provider] ?? ""} onChange={(e) => setKeys((k) => ({ ...k, [provider]: e.target.value }))} /> : <p className="truncate text-xs text-faint">{info?.detail}</p>}
        </div>
        {provider !== "rules" && <p className="mt-2 text-xs text-faint">{allowed ? (provider === "ollama" ? "Runs on this computer. Nothing is sent out." : "Sends your words and the channel names, never pixels or the file name.") : "Language models are part of the Pro and Lab plans. The built-in assistant is free."}</p>}
      </form>
    </div>
  );
}

const Waiting = () => <div className="relative h-0.5 w-40 overflow-hidden rounded-full bg-line" role="status" aria-label="Working"><span className="absolute inset-y-0 w-1/4 animate-[sweep_1.1s_linear_infinite] bg-muted" /></div>;

function RecipeCard({ answer, applied, onApply }: { answer: AiResponse; applied: boolean; onApply: () => void }) {
  const { recipe, steps, warnings } = answer;
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-line-strong">
      <div className="p-3">
        <p className="selectable">{recipe.message}</p>
        {warnings.map((w) => <p key={w} className="mt-2 border-l-2 border-notice pl-2 text-xs text-muted">{w}</p>)}
        {steps.length > 0 && (
          <ol className="mt-3 flex flex-col gap-1.5">
            {steps.map((s, i) => <li key={s} className="grid grid-cols-[18px_1fr] text-muted"><span className="num text-xs leading-[19px] text-faint">{i + 1}</span><span className="selectable">{s}</span></li>)}
          </ol>
        )}
        {!!recipe.assumptions?.length && (
          <div className="mt-3 border-t pt-2.5">
            <h4 className="text-xs font-medium text-muted">Assumed, because you did not say</h4>
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-xs text-muted marker:text-faint">{recipe.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
      </div>
      {recipe.understood && (
        <div className="border-t p-2">
          <div className="flex items-center gap-2">
            <Button variant="solid" size="sm" className="flex-1" disabled={applied} onClick={onApply}>{applied ? <><Check />Applied</> : "Apply and measure"}</Button>
            <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide JSON" : "Show JSON"}</Button>
          </div>
          {open && <pre className="num selectable mt-2 max-h-52 overflow-auto rounded-md bg-bg p-2.5 text-[11px] text-muted">{JSON.stringify(recipe[recipe.kind!], null, 2)}</pre>}
        </div>
      )}
    </div>
  );
}
