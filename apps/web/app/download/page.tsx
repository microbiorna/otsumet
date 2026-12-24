import type { Metadata } from "next";
import { Command, Downloads } from "@/components/downloads";
import { brand } from "@/lib/site";

export const metadata: Metadata = { title: "Download", description: `Download ${brand.name} for macOS (Apple silicon and Intel) and Windows, verify the file, or build it from source.` };

export default function DownloadPage() {
  return (
    <div className="shell pt-14 sm:pt-20">
      <h1 className="text-[clamp(2.4rem,6vw,4.2rem)] leading-[1]">Download {brand.name}</h1>
      <p className="mt-6 max-w-[58ch] text-lg text-muted">One installer with everything inside. You do not need Python, Java or Fiji, and your images never leave the computer.</p>
      <Downloads />
      <section id="source" className="grid gap-x-16 gap-y-6 pt-20 lg:grid-cols-[1fr_1.6fr]">
        <div>
          <h2 className="text-3xl">Build it from source</h2>
          <p className="mt-4 text-muted">You need Python 3.12, Node 22 and Rust. A build from source has every feature unlocked, as the AGPL intends.</p>
        </div>
        {brand.repoPublic ? (
          <div className="grid min-w-0 grid-cols-1 gap-4">
            <Command label="Get the code" text={`git clone ${brand.repoUrl}.git`} />
            <Command label="Install dependencies" text={`cd ${brand.slug} && make setup`} />
            <Command label="Build the installer for this computer" text="make app" />
          </div>
        ) : <p className="max-w-[60ch] text-muted">The source code is released under the AGPL together with the first public version. Until then, write to <a className="underline underline-offset-4" href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> if you want to review it.</p>}
      </section>
    </div>
  );
}
