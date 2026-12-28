import type { Health } from "@workspace/shared-types";
import { useEffect, useState, type FormEvent } from "react";
import { brand } from "@/lib/brand";
import { engine } from "@/lib/engine";
import { chord, isTauri, openNotices } from "@/lib/platform";
import { usePrefs, type Theme } from "@/state/prefs";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Input, Segmented } from "./ui/controls";

const PLANS = { free: "Free", pro: "Pro", lab: "Lab", developer: "Developer build" } as const;

const SHORTCUTS: [string, string][] = [
  ["Pan", "Space + drag"], ["Zoom to the cursor", "Wheel or pinch"], ["Fit image", chord("0")], ["Actual size", chord("1")], ["Show or hide channel", "1 – 5"], ["Show one channel alone", "Alt + 1 – 5"],
  ["Measure", "M"], ["Select, rectangle, ellipse, polygon", "V R E P"], ["Lane, background region", "L B"], ["Previous, next slice", "[ ]"], ["Outlines on or off", "O"], ["Delete selection", "Delete"], ["Undo, redo", `${chord("Z")}  ${chord("Z", true)}`],
  ["Open image", chord("O")],
];

export function Settings({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { theme, setTheme } = usePrefs();
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    if (open) engine.health().then(setHealth, () => setHealth(null));
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Settings">
      <div className="flex flex-col gap-6">
        <section className="flex items-center justify-between gap-4">
          <h3 className="font-medium">Appearance</h3>
          <Segmented<Theme> label="Theme" className="w-60" value={theme} onChange={setTheme} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "system", label: "System" }]} />
        </section>
        <License />
        <section>
          <h3 className="mb-2 font-medium">Shortcuts</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
            {SHORTCUTS.map(([what, keys]) => <div key={what} className="contents"><dt className="text-muted">{what}</dt><dd className="num text-right text-xs leading-[19px]">{keys}</dd></div>)}
          </dl>
        </section>
        <footer className="border-t pt-3 text-xs leading-[1.6] text-faint">
          <p>{brand.name} {brand.version}. {health ? `Engine ${health.version} is running${health.cellpose ? `, Cellpose on ${health.cellpose_device?.toUpperCase()}` : ""}.` : "The engine is not responding."}</p>
          <p>© {brand.copyrightYear} {brand.copyrightHolder}. AGPL-3.0 or commercial license. For research use only, not for diagnosis.</p>
          {isTauri && <Notices />}
        </footer>
      </div>
    </Dialog>
  );
}

function Notices() {
  const [error, setError] = useState<string | null>(null);
  return (
    <p>
      <button type="button" className="underline decoration-line-strong underline-offset-3 hover:text-text" onClick={() => openNotices().then(() => setError(null), (e: unknown) => setError(String(e)))}>Licenses of the included software</button>
      {error && <span role="alert" className="ml-2">The file did not open: {error}</span>}
    </p>
  );
}

function License() {
  const { license, setLicense } = usePrefs();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    await work().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    setBusy(false);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      setLicense(await engine.activate(key));
      setKey("");
    });
  };
  const paid = license?.plan === "pro" || license?.plan === "lab";
  return (
    <section>
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="font-medium">License</h3>
        <p className="text-muted">{license ? PLANS[license.plan] : "Checking"}{license?.holder && `, ${license.holder}`}</p>
      </div>
      {license?.message && <p className="mt-1 text-xs text-faint">{license.message}</p>}
      {paid ? (
        <div className="mt-2 flex items-center justify-between gap-4">
          <p className="text-muted">{license.valid_until ? `Valid until ${new Date(license.valid_until).toLocaleDateString(undefined, { timeZone: "UTC" })}.` : "Does not expire."}</p>
          <Button size="sm" disabled={busy} onClick={() => void attempt(async () => setLicense(await engine.deactivate()))}>Remove license</Button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-2">
          <div className="flex gap-2">
            <Input value={key} onChange={(e) => setKey(e.target.value)} aria-label="License" placeholder="Paste your license, LIC1.…" className="num text-xs" />
            <Button type="submit" size="sm" disabled={busy || key.trim().length < 8}>Activate</Button>
          </div>
          <p className="mt-1.5 text-xs text-faint">Pro and Lab add folder runs, Excel, publication figures and language models. Every measurement is free.</p>
          <p className="mt-1 text-xs text-faint">To get a license, write to <span className="selectable">{brand.licensingEmail}</span>. It arrives by email and is checked on this computer, without internet.</p>
        </form>
      )}
      {error && <p role="alert" className="mt-2 border-l-2 border-danger pl-2 text-muted">{error}</p>}
    </section>
  );
}
