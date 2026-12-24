import { useEffect, useRef, useState } from "react";
import { isTauri, setPathPrompt } from "@/lib/platform";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Input } from "./ui/controls";

/** Browser development only: stands in for the native file dialogs. */
export function PathPrompt() {
  const [ask, setAsk] = useState<{ title: string; suggestion: string } | null>(null);
  const answer = useRef<(v: string | null) => void>(() => {});
  useEffect(() => {
    if (isTauri) return;
    setPathPrompt((title, suggestion) => new Promise((resolve) => {
      answer.current = resolve;
      setAsk({ title, suggestion });
    }));
    return () => setPathPrompt(null);
  }, []);
  const close = (v: string | null) => {
    answer.current(v);
    setAsk(null);
  };
  if (!ask) return null;
  return (
    <Dialog open onOpenChange={() => close(null)} title={ask.title} description="The browser preview cannot open system file dialogs, so type the full path.">
      <form onSubmit={(e) => { e.preventDefault(); close(String(new FormData(e.currentTarget).get("path")).trim() || null); }} className="flex gap-2">
        <Input name="path" autoFocus defaultValue={ask.suggestion} aria-label="Path" className="num text-xs" />
        <Button type="submit" size="sm" variant="solid">Continue</Button>
      </form>
    </Dialog>
  );
}
