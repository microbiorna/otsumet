#!/usr/bin/env node
/** Fails if a dependency's license could endanger dual licensing. Build-only exceptions are listed with a reason. */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const COPYLEFT = /GPL|GNU (Affero|General|Lesser)|MPL|Mozilla|EUPL|CDDL|SSPL|CC-BY-(SA|NC)/i;
const PERMISSIVE = /MIT|BSD|ISC|Apache|0BSD|Unlicense|CC0|CC-BY-4\.0|Python|PSF|HPND|BlueOak|Zlib|OFL|SIL OPEN FONT|MIT-CMU|Unicode-3\.0/i;
/** None of these is part of what users receive. */
const BUILD_ONLY = {
  lightningcss: "MPL-2.0 CSS compiler, build only", "@img/sharp": "LGPL image library pulled in by Next.js; unused, the site is a static export",
  pyinstaller: "GPL with an exception that allows any license for the bundled program", "pyinstaller-hooks-contrib": "same project",
};
/** Shipped, but harmless to dual licensing. MPL-2.0 covers only its own files, which are used unchanged. */
const TOLERATED = { "option-ext": "MPL-2.0, one small file; Tauri needs it to find the user's folders" };
const excused = (name) => [...Object.keys(BUILD_ONLY), ...Object.keys(TOLERATED)].some((k) => name.toLowerCase().startsWith(k));
const found = [];

const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
for (const [path, p] of Object.entries(lock.packages)) {
  if (!path.includes("node_modules/") || p.link) continue;
  let license = p.license;
  const manifest = join(root, path, "package.json");
  if (!license && existsSync(manifest)) license = JSON.parse(readFileSync(manifest, "utf8")).license;
  found.push({ name: path.split("node_modules/").pop(), license: typeof license === "string" ? license : "" });
}
const python = join(root, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const code = `import json;from importlib.metadata import distributions
print(json.dumps([{"name":d.metadata["Name"],"license":" ".join(filter(None,[d.metadata.get("License-Expression"),(d.metadata.get("License") or "")[:80]]+[c for c in d.metadata.get_all("Classifier") or [] if c.startswith("License")]))} for d in distributions()]))`;
if (existsSync(python)) found.push(...JSON.parse(execFileSync(python, ["-c", code], { encoding: "utf8" })).filter((p) => p.name !== "analysis-engine"));

// Rust crates that end up in the app, for every system we ship; build scripts and macros are left out.
const shell = join(root, "apps/desktop/src-tauri");
const crates = new Map();
for (const target of ["aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-pc-windows-msvc"]) {
  const tree = spawnSync("cargo", ["tree", "--locked", "--target", target, "-e", "normal,no-proc-macro", "--prefix", "none", "-f", "{p}\t{l}"], { cwd: shell, encoding: "utf8", maxBuffer: 1 << 26 });
  if (tree.error) break; // no Rust on this computer; CI has it
  if (tree.status !== 0) { console.error(tree.stderr); process.exit(1); }
  for (const line of tree.stdout.split("\n").filter((l) => l.includes("\t") && !l.startsWith("desktop-shell "))) {
    const [crate, license] = line.replace(" (*)", "").split("\t");
    crates.set(crate, { name: crate.split(" ")[0], license });
  }
}
found.push(...crates.values());
if (!crates.size) console.log("Rust is not installed, so the crates were not checked.");

const bad = found.filter((p) => !excused(p.name) && COPYLEFT.test(p.license) && !/\bOR\b/.test(p.license));
const unknown = found.filter((p) => !excused(p.name) && !COPYLEFT.test(p.license) && !PERMISSIVE.test(p.license));
for (const p of bad) console.error(`not allowed: ${p.name} (${p.license.trim()})`);
for (const p of unknown) console.error(`unknown license, check by hand: ${p.name} (${p.license.trim() || "none stated"})`);
if (bad.length || unknown.length) process.exit(1);
console.log(`${found.length} dependencies are permissively licensed (${Object.keys(BUILD_ONLY).length} build-only exceptions, ${Object.keys(TOLERATED).length} tolerated).`);
