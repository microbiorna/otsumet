/** Which Rust crates end up in the app, and the files inside a published crate. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";

export const TARGETS = ["aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-pc-windows-msvc"];

const cargo = (cwd, args) => {
  const r = spawnSync("cargo", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.error) return null; // no Rust on this computer; CI has it
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
};

/** Crates linked into the app for one system: build scripts and macros are left out. Null without Rust. */
export function shippedCrates(shell, target) {
  const tree = cargo(shell, ["tree", "--locked", "--target", target, "-e", "normal,no-proc-macro", "--prefix", "none", "-f", "{p}\t{l}"]);
  if (tree === null) return null;
  const crates = new Map();
  for (const line of tree.split("\n").filter((l) => l.includes("\t") && !l.startsWith("desktop-shell "))) {
    const [crate, license] = line.replace(" (*)", "").split("\t");
    const [name, version] = crate.split(" ");
    crates.set(`${name} ${version}`, { name, version: version.slice(1), license });
  }
  return [...crates.values()];
}

/** Where cargo keeps the source of each crate, by "name version". */
export function crateFolders(shell, target) {
  const meta = JSON.parse(cargo(shell, ["metadata", "--locked", "--format-version", "1", "--filter-platform", target]));
  return new Map(meta.packages.map((p) => [`${p.name} ${p.version}`, dirname(p.manifest_path)]));
}

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      if (r.status === 404 || r.status === 403) return null;
      throw new Error(`${url} -> ${r.status}`);
    } catch (e) {
      if (attempt === 4) throw e;
      await new Promise((ok) => setTimeout(ok, attempt * 1500));
    }
  }
}

/** A published crate from crates.io, kept in `cache`; published crates never change. */
export async function download(name, version, cache) {
  const file = join(cache, `${name}-${version}.crate`);
  if (!existsSync(file)) {
    const body = await get(`https://static.crates.io/crates/${name}/${name}-${encodeURIComponent(version)}.crate`);
    if (!body) throw new Error(`crates.io has no ${name} ${version}`);
    mkdirSync(cache, { recursive: true });
    writeFileSync(file, body);
  }
  return untar(gunzipSync(readFileSync(file)));
}

/** The newest version that was not withdrawn, or null when there is no such crate. */
export async function newest(name) {
  const folder = name.length < 4 ? `${name.length}${name.length === 3 ? `/${name[0]}` : ""}` : `${name.slice(0, 2)}/${name.slice(2, 4)}`;
  const index = await get(`https://index.crates.io/${folder}/${name}`);
  const versions = index?.toString("utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((v) => !v.yanked && !v.vers.includes("-"));
  return versions?.at(-1)?.vers ?? null;
}

/** Files at the top level of a crate's archive, as {name, text}. */
export function untar(tar) {
  const files = [];
  const field = (at, size) => tar.toString("utf8", at, at + size).replace(/\0[\s\S]*$/, "");
  for (let at = 0; at + 512 <= tar.length && tar[at]; ) {
    const size = parseInt(field(at + 124, 12), 8) || 0;
    const [, name, deeper] = field(at, 100).split("/");
    if (name && !deeper && [0, 48].includes(tar[at + 156])) files.push({ name, text: tar.toString("utf8", at + 512, at + 512 + size) });
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
