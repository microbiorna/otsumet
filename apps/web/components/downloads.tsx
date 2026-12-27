"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import release from "@/data/release.json";
import { brand, CHECKSUMS, downloads, fileUrl, type Platform } from "@/lib/site";
import { cn } from "@/lib/utils";
import { Copy } from "./copy";
import { Button } from "./ui/button";

const HASHES = release.sha256 as Record<string, string>;

/** Browsers report every Mac as Intel, so the chip has to be inferred. */
async function detect(): Promise<Platform | null> {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|Android/i.test(ua)) return null;
  if (/Windows/i.test(ua)) return "windows";
  if (!/Mac/i.test(ua)) return null;
  const hints = (navigator as { userAgentData?: { getHighEntropyValues(h: string[]): Promise<{ architecture?: string }> } }).userAgentData;
  const arch = await hints?.getHighEntropyValues(["architecture"]).then((v) => v.architecture, () => undefined);
  if (arch) return arch === "arm" ? "mac-arm" : "mac-intel";
  const gl = document.createElement("canvas").getContext("webgl");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  return /Intel|AMD|Radeon/i.test(gpu) ? "mac-intel" : "mac-arm";
}

export function Downloads() {
  const [mine, setMine] = useState<Platform | null>(null);
  useEffect(() => void detect().then(setMine), []);
  const order = (Object.keys(downloads) as Platform[]).sort((a, b) => Number(b === mine) - Number(a === mine));
  return (
    <>
      <ul className="mt-9 border-t">
        {order.map((id) => {
          const d = downloads[id];
          return (
            <li key={id} className={cn("grid items-center gap-x-8 gap-y-5 border-b py-7 md:grid-cols-[1fr_auto]", id === mine && "md:-mx-6 md:bg-panel md:px-6")}>
              <div>
                <h2 className="text-2xl">{d.os}, {d.chip}</h2>
                <p className="mt-1 text-muted">{d.detail}{id === mine && <span className="text-text">. This looks like your computer.</span>}</p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {d.files.map((f, i) => (
                  <Button key={f.name} asChild variant={id === mine && i === 0 ? "solid" : "outline"}><a href={fileUrl(f.name)}><Download aria-hidden />{f.label}</a></Button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <section id="first-start" className="grid gap-x-16 gap-y-6 pt-20 lg:grid-cols-[1fr_1.6fr]">
        <div>
          <h2 className="text-3xl">The first start</h2>
          <p className="mt-4 text-muted">Version {release.version} does not carry an Apple or Microsoft certificate, so your system stops it once. <a href="#verify" className="underline underline-offset-4">Check the file</a>, then let it through.</p>
        </div>
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          <Command label="macOS: drag the app into Applications, then run this in Terminal" text={`xattr -cr /Applications/${brand.name.replaceAll(" ", "\\ ")}.app`} />
          <div>
            <p className="mb-1.5 text-sm text-muted">Windows: when SmartScreen appears</p>
            <p className="rounded-lg border bg-panel px-4 py-3">Choose <strong className="font-medium">More info</strong>, then <strong className="font-medium">Run anyway</strong>.</p>
          </div>
        </div>
      </section>
      <section id="verify" className="grid gap-x-16 gap-y-6 pt-20 lg:grid-cols-[1fr_1.6fr]">
        <div>
          <h2 className="text-3xl">Check the file</h2>
          <p className="mt-4 text-muted">Compare the SHA-256 of your download with the one listed here. If they differ, delete the file. The same list is in <a href={fileUrl(CHECKSUMS)} className="underline underline-offset-4">{CHECKSUMS}</a>.</p>
        </div>
        <div className="min-w-0">
          <dl className="border-t">
            {Object.values(downloads).flatMap((d) => d.files).map((f) => (
              <div key={f.name} className="border-b py-3">
                <dt className="num text-sm break-all">{f.name}</dt>
                <dd className="num mt-1 text-sm break-all text-muted">{HASHES[f.name] ?? <span className="font-sans break-normal">See {CHECKSUMS}</span>}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 grid min-w-0 grid-cols-1 gap-4">
            <Command label="macOS" text={`shasum -a 256 ~/Downloads/${downloads["mac-arm"].files[0].name}`} />
            <Command label="Windows PowerShell" text={`Get-FileHash $HOME\\Downloads\\${downloads.windows.files[0].name}`} />
          </div>
        </div>
      </section>
    </>
  );
}

export function Command({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-sm text-muted">{label}</p>
      <div className="flex items-start justify-between gap-3 rounded-lg border bg-panel py-2 pr-2 pl-4">
        <pre tabIndex={0} className="num min-w-0 overflow-x-auto py-1.5 text-sm">{text}</pre>
        <Copy text={text} />
      </div>
    </div>
  );
}
