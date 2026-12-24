#!/usr/bin/env node
/**
 * Builds the website and packs it for shared hosting.
 *   node scripts/package-web-cpanel.mjs            build, check, pack
 *   node scripts/package-web-cpanel.mjs --no-build pack the existing apps/web/out
 *
 * Output: dist/<slug>-web-cpanel.zip. Extract it in the domain's document root: the files
 * are at the top level of the archive, without a wrapping folder.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "apps/web/out");
const { slug } = JSON.parse(readFileSync(join(root, "brand.config.json"), "utf8"));
const target = join(root, "dist", `${slug}-web-cpanel.zip`);
const REQUIRED = [".htaccess", "index.html", "404.html", "robots.txt", "sitemap.xml", ...["pricing", "download", "docs", "licensing"].map((p) => `${p}/index.html`)];

const run = (command, args) => {
  const { status } = spawnSync(command, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  if (status !== 0) process.exit(status ?? 1);
};
if (!process.argv.includes("--no-build")) run("npm", ["run", "build", "-w", "apps/web"]);
run(process.execPath, [join(root, "scripts/check-links.mjs")]);

const files = readdirSync(out, { recursive: true }).map((f) => String(f).replaceAll("\\", "/")).filter((f) => !/(^|\/)\.DS_Store$/.test(f)).sort();
const missing = REQUIRED.filter((f) => !existsSync(join(out, f)));
if (missing.length) {
  console.error(`The export is incomplete. Missing: ${missing.join(", ")}`);
  process.exit(1);
}
// Anything dynamic would have ended up in .next/server instead of here; make sure nothing expects it.
const callsServer = files.filter((f) => f.endsWith(".js") && /["'`]\/api\//.test(readFileSync(join(out, f), "utf8")));
if (callsServer.length) {
  console.error(`These scripts call a server route, which shared hosting cannot answer: ${callsServer.join(", ")}`);
  process.exit(1);
}

/** Minimal ZIP writer: UTF-8 names, Unix permissions (644 files, 755 folders), fixed dates so equal input gives an equal file. */
function zip(entries) {
  const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const body = [];
  const directory = [];
  let offset = 0;
  for (const { name, data, folder } of entries) {
    const label = Buffer.from(name);
    const packed = folder ? data : deflateRawSync(data, { level: 9 });
    const stored = folder || packed.length >= data.length;
    const bytes = stored ? data : packed;
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(stored ? 0 : 8, 4);
    common.writeUInt16LE(DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(bytes.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(label.length, 22);
    body.push(Buffer.from("PK\x03\x04", "latin1"), common, label, bytes);
    const extra = Buffer.alloc(14);
    extra.writeUInt32LE(((folder ? 0o40755 : 0o100644) << 16 >>> 0) + (folder ? 0x10 : 0), 6);
    extra.writeUInt32LE(offset, 10);
    directory.push(Buffer.from("PK\x01\x02\x14\x03", "latin1"), common, extra, label);
    offset += 4 + 26 + label.length + bytes.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, central, end]);
}

const entries = files.map((f) => {
  const folder = statSync(join(out, f)).isDirectory();
  return { name: folder ? `${f}/` : f, folder, data: folder ? Buffer.alloc(0) : readFileSync(join(out, f)) };
});
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, zip(entries));
console.log(`${target} (${(statSync(target).size / 1e6).toFixed(2)} MB, ${entries.filter((e) => !e.folder).length} files)`);
