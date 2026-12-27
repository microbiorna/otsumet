import brandConfig from "@brand";
import release from "@/data/release.json";

export const brand = brandConfig;

/** Fills the brand into text that scripts/make-site-data.py stored with placeholders. */
export const fill = (text: string) =>
  text.replaceAll("{{name}}", brand.name).replaceAll("{{url}}", brand.url).replaceAll("{{holder}}", brand.copyrightHolder).replaceAll("{{version}}", brand.version);

export type Platform = "mac-arm" | "mac-intel" | "windows";
interface Target { os: string; chip: string; detail: string; files: [{ label: string; name: string }, ...{ label: string; name: string }[]] }

/** The version visitors get, which may be older than the one in brand.config.json while the next is being made. */
const file = (rest: string) => `${brand.name}_${release.version}_${rest}`;

/** File names follow Tauri's bundler. The release workflow uploads exactly these. */
export const downloads: Record<Platform, Target> = {
  "mac-arm": { os: "macOS", chip: "Apple silicon", detail: "M1 or newer, macOS 14 or later", files: [{ label: "Download .dmg", name: file("aarch64.dmg") }] },
  "mac-intel": { os: "macOS", chip: "Intel", detail: "64-bit Intel, macOS 14 or later", files: [{ label: "Download .dmg", name: file("x64.dmg") }] },
  windows: {
    os: "Windows", chip: "64-bit", detail: "Windows 10 or 11",
    files: [{ label: "Download installer (.exe)", name: file("x64-setup.exe") }, { label: "MSI for managed computers", name: file("x64_en-US.msi") }],
  },
};

/** Installers and checksums live under one address, set by releasesBaseUrl in brand.config.json. */
export const fileUrl = (name: string) => `${brand.releasesBaseUrl.replaceAll("{version}", release.version)}/${encodeURIComponent(name.replaceAll(" ", "."))}`;
export const CHECKSUMS = "SHA256SUMS.txt";

export const nav = [
  { href: "/docs/", label: "Docs" },
  { href: "/pricing/", label: "Pricing" },
  { href: "/licensing/", label: "Licensing" },
];
