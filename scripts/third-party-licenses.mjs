#!/usr/bin/env node
/**
 * Collects the license texts of everything inside the installers into one file, which Tauri bundles.
 *
 *   node scripts/third-party-licenses.mjs           after the engine and the interface are built; Tauri runs it
 *   node scripts/third-party-licenses.mjs --check   writes nothing; every dependency on every system must have a text
 *
 * Output: apps/desktop/src-tauri/binaries/THIRD-PARTY-LICENSES.txt
 * It stops the build when something in the installers has no license text or is of unknown origin.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crateFolders, download, newest, shippedCrates, TARGETS } from "./lib/crates.mjs";
import { compose, LEGAL, missing } from "./lib/notices.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const shell = join(root, "apps/desktop/src-tauri");
const cache = join(root, "node_modules/.cache/crates");
const brand = JSON.parse(readFileSync(join(root, "brand.config.json"), "utf8"));
const read = (...path) => readFileSync(join(root, ...path), "utf8");
const fail = (message) => { console.error(message); process.exit(1); };
const run = (command, args) => {
  const r = spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout.trim() : null;
};

/** Published without a license file; the text comes from the project's repository. */
const VENDORED = [
  [/^(objc2|block2$|dispatch2$)/, ["objc2.txt"]],
  [/^alloc-stdlib$/, ["alloc-stdlib.txt"]],
  [/^webview2-com-sys$/, ["webview2-com.txt", "webview2-loader.txt"]], // links Microsoft's loader into the app
  [/^webview2-com$/, ["webview2-com.txt"]],
];
const vendored = (name) => VENDORED.find(([pattern]) => pattern.test(name))?.[1].map((f) => read("scripts/licenses", f)) ?? [];

/** The libraries behind each imagecodecs module we bundle; the package carries texts for some 60 more that we leave out. */
const CODECS = {
  _imcd: [], _shared: [], _zlib: ["zlib"], _zstd: ["zstd"], _deflate: ["libdeflate"], _png: ["libpng", "zlib"], _jpeg: ["libjpeg-turbo"], _jpegls: ["charls"],
  _jpegxl: ["libjxl", "highway", "brotli", "lcms2"], _jpeg2k: ["openjpeg", "lcms2"], _jpegxr: ["jxrlib"], _lzma: ["liblzma"], _lz4: ["lz4"], _lerc: ["lerc"], _webp: ["libwebp"],
};

/** Libraries that belong to Python itself but may lie outside its folder, and Microsoft's runtime, which asks for no notice. */
const WITH_PYTHON = /^(lib(crypto|ssl|mpdec|zstd|lzma|bz2|ffi|expat|z)[.-]|python3\d*\.dll$)/i;
const MICROSOFT = /^(vcruntime|msvcp|ucrtbase|concrt|api-ms-win-)/i;

/** Compiled for browsers or firmware only, although the wheels list them. */
const OTHER_SYSTEMS = /^(wasm-bindgen|js-sys$|web-sys$|wasi$|wasip|wit-bindgen|r-efi$)/;

const crateUrl = (name, version = "") => `https://crates.io/crates/${name}${version && `/${version}`}`;
const legal = (files) => files.filter((f) => LEGAL.test(f.name)).map((f) => f.text);

async function fromCratesIo(crates) {
  const queue = [...crates];
  const done = [];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let c; (c = queue.shift()); ) {
      const texts = legal(await download(c.name, c.fetch ?? c.version, cache));
      done.push({ ...c, url: crateUrl(c.name, c.version), texts: texts.length ? texts : vendored(c.name) });
    }
  }));
  return done;
}

async function engine() {
  const windows = process.platform === "win32";
  const python = [join(root, ".venv", windows ? "Scripts/python.exe" : "bin/python"), process.env.PYTHON].find((p) => p && existsSync(p));
  if (!python) fail("No .venv found. Run `make setup` first, or set PYTHON.");
  const toc = join(root, "services/engine/build/engine/Analysis-00.toc");
  if (!check && !existsSync(toc)) fail("Build the engine first: make build-sidecar");
  const r = spawnSync(python, [join(root, "scripts/lib/bundled_python.py"), ...(check ? [] : [toc])], { encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, PYTHONUTF8: "1" } });
  if (r.status !== 0) fail(r.stderr);
  const { python: interpreter, packages, stray } = JSON.parse(r.stdout);

  const unknown = stray.filter((f) => !WITH_PYTHON.test(f) && !MICROSOFT.test(f));
  if (unknown.length) fail(`The engine contains files of unknown origin: ${unknown.join(", ")}`);
  // The license audit only sees locked packages, so nothing else may slip in from the computer that builds.
  const plain = (name) => name.toLowerCase().replaceAll(/[-_.]+/g, "-");
  const locked = new Set([...read("services/engine/requirements.lock").matchAll(/^([\w.-]+)==/gm)].map((m) => plain(m[1])));
  const extra = packages.filter((p) => !check && !locked.has(plain(p.name)));
  if (extra.length) fail(`The engine contains packages that are not in requirements.lock: ${extra.map((p) => p.name).join(", ")}`);

  const crates = new Map();
  const listed = [];
  let codec;
  for (const p of packages.filter((x) => !["analysis-engine", "ruff"].includes(x.name))) { // ours, and a developer tool
    let texts = p.texts;
    if (p.name === "imagecodecs") {
      codec = (name) => texts.find((t) => t.file.endsWith(`/LICENSE-${name}`))?.text ?? fail(`imagecodecs no longer carries a license text for ${name}`);
      const used = check ? Object.keys(CODECS) : [...new Set(p.files.map((f) => /^imagecodecs[\\/](_\w+)\.[^\\/]*(so|pyd)$/.exec(f)?.[1]).filter(Boolean))];
      const strange = used.filter((m) => !CODECS[m]);
      if (strange.length) fail(`Which libraries are behind imagecodecs' ${strange.join(", ")}? Add them to CODECS.`);
      listed.push({ ...p, texts: [texts.find((t) => t.file.endsWith("/licenses/LICENSE")).text, ...[...new Set(used.flatMap((m) => CODECS[m]))].map(codec)] });
      continue;
    }
    listed.push({ ...p, texts: texts.map((t) => t.text) });
    for (const c of p.crates.filter((c) => !OTHER_SYSTEMS.test(c.name))) {
      crates.set(`${c.name} ${c.version}`, { name: c.name, version: c.version, license: c.licenses?.[0]?.expression ?? c.licenses?.[0]?.license?.id });
    }
  }
  if (!codec) fail("imagecodecs is missing; its texts also cover the compression libraries inside Python.");
  if (!interpreter.text) fail("Python's own license text was not found.");
  listed.push({
    name: "Python", version: interpreter.version, license: "PSF-2.0, with OpenSSL (Apache-2.0) and other libraries under permissive licenses", url: "https://www.python.org/",
    texts: [interpreter.text, read("scripts/licenses/python-incorporated.rst"), ...["bzip2", "liblzma", "zstd"].map(codec)],
  });
  return [
    { title: "Analysis engine", packages: listed },
    { title: "Rust libraries inside the engine's Python packages", packages: await fromCratesIo(crates.values()) },
  ];
}

function ui() {
  const report = join(root, "apps/desktop/dist/.vite/license.json");
  if (!existsSync(report)) fail("Build the interface first: npm run build -w apps/desktop");
  const packages = JSON.parse(readFileSync(report, "utf8")).map((p) => ({ ...p, license: p.identifier, url: `https://www.npmjs.com/package/${p.name}/v/${p.version}`, texts: [p.text ?? ""] }));
  // Vite reports scripts only. The fonts and the base styles come in through CSS.
  for (const [, name] of read("apps/desktop/src/styles.css").matchAll(/^@import "((?:@[\w.-]+\/)?[\w.-]+)/gm)) {
    const folder = join(root, "node_modules", name);
    const { version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    const texts = readdirSync(folder).filter((f) => LEGAL.test(f)).map((f) => readFileSync(join(folder, f), "utf8"));
    packages.push({ name, version, license, url: `https://www.npmjs.com/package/${name}/v/${version}`, texts });
  }
  return [{ title: "Interface", packages }];
}

async function app() {
  const host = run("rustc", ["-vV"])?.match(/^host: (.+)$/m)[1];
  if (!host) return check ? (console.log("Rust is not installed, so the crates were not checked."), []) : fail("Rust is not installed.");
  const targets = check ? TARGETS : [process.env.TAURI_ENV_TARGET_TRIPLE || host];
  const crates = new Map();
  for (const target of targets) {
    const folders = crateFolders(shell, target);
    for (const c of shippedCrates(shell, target)) {
      const folder = folders.get(`${c.name} ${c.version}`);
      const files = readdirSync(folder, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => ({ name: f.name, get text() { return readFileSync(join(folder, f.name), "utf8"); } }));
      const texts = legal(files);
      crates.set(`${c.name} ${c.version}`, { ...c, url: crateUrl(c.name, c.version), texts: texts.length ? texts : vendored(c.name) });
    }
  }
  // The standard library is linked in as well. Its own parts share one license; the crates below it have their own.
  const sysroot = run("rustc", ["--print", "sysroot"]);
  const own = /^(alloc|compiler_builtins|core|getopts|panic_\w+|proc_macro|profiler_builtins|rustc_std_workspace_\w+|std|std_detect|sysroot|test|unwind)$/;
  const libs = readdirSync(join(sysroot, "lib/rustlib", check ? host : targets[0], "lib")).map((f) => /^lib(\w+)-[0-9a-f]+\.rlib$/.exec(f)?.[1]).filter((n) => n && !own.test(n));
  const inside = [];
  for (const lib of new Set(libs)) {
    const hyphens = lib.replaceAll("_", "-");
    const version = await newest(hyphens);
    const name = version ? hyphens : lib;
    inside.push({ name, version: "", fetch: version ?? (await newest(lib)) ?? fail(`crates.io does not know ${lib}`), license: "MIT OR Apache-2.0" });
  }
  const text = (name) => readFileSync(join(sysroot, "share/doc/rust/licenses", `${name}.txt`), "utf8");
  return [
    { title: "Desktop app", packages: [...crates.values()] },
    { title: "Rust standard library", packages: [
      { name: "Rust standard library", version: run("rustc", ["--version"]).split(" ")[1], license: "MIT OR Apache-2.0, with Unicode data (Unicode-3.0)", url: "https://github.com/rust-lang/rust",
        texts: [text("MIT").replace("<year> <copyright holders>", "The Rust Project Developers (see https://thanks.rust-lang.org)"), text("Unicode-3.0")] },
      ...await fromCratesIo(inside),
    ] },
  ];
}

const sections = [...ui(), ...await engine(), ...await app()];
const without = missing(sections);
if (without.length) fail(`No license text for: ${without.join(", ")}\nAdd the text from the project's repository to scripts/licenses/ and name it in VENDORED.`);
const count = sections.reduce((n, s) => n + s.packages.length, 0);
if (check) {
  console.log(`${count} packages have a license text.`);
} else {
  const heading = `Third-party software in ${brand.name} ${brand.version}`;
  const intro = `
${brand.name} contains the software listed below, written by others and used unchanged. Each
license applies to that software only; the license of ${brand.name} itself is in LICENSE.txt.
The address under each name leads to its source code. That includes option-ext, whose
license, the Mozilla Public License 2.0, asks for this.`;
  const out = join(shell, "binaries/THIRD-PARTY-LICENSES.txt");
  const body = compose({ heading, intro, sections });
  writeFileSync(out, body);
  console.log(`${out} (${count} packages, ${(body.length / 1e3).toFixed(0)} kB)`);
}
