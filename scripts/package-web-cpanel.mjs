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
import { dirname, join, posix, resolve } from "node:path";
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

// A page that asks for a missing script gets 404.html in return, which browsers refuse to run.
const present = new Set(files);
const wanted = new Set();
for (const f of files.filter((f) => /\.(html|txt|css|js)$/.test(f))) {
  const text = readFileSync(join(out, f), "utf8");
  for (const [path] of text.matchAll(/(?<=\/)_next\/static\/[\w./~-]+\.\w+/g)) wanted.add(path);
  if (f.endsWith(".css")) for (const [, url] of text.matchAll(/url\(["']?(?!data:|#|\/|https?:)([^"')?#]+)/g)) wanted.add(posix.join(posix.dirname(f), url));
}
const absent = [...wanted].filter((f) => !present.has(f));
if (absent.length || !wanted.size) {
  console.error(`The pages refer to files that are not in the export: ${absent.join(", ") || "no reference found at all"}`);
  process.exit(1);
}
// "Cache for a year" may only apply to addresses that change with their content.
const immutable = new RegExp(/<FilesMatch "([^"]+)">\s+Header set Cache-Control "[^"]*immutable/.exec(readFileSync(join(out, ".htaccess"), "utf8"))[1]);
const misjudged = files.filter((f) => statSync(join(out, f)).isFile() && f.startsWith("_next/static/") !== immutable.test(f));
if (misjudged.length) {
  console.error(`The cache rule in .htaccess does not fit these files: ${misjudged.join(", ")}`);
  process.exit(1);
}

/**
 * Minimal ZIP writer: UTF-8 names, Unix permissions (644 files, 755 folders), `now` as the date of
 * every file. The date must be real: LiteSpeed keeps serving its old compressed copy of a page
 * until the date of the file changes, and browsers compare it too.
 */
function zip(entries, now) {
  // The first pair is in local time, as the format demands. The extra field repeats it in UTC, which unzip prefers.
  const TIME = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const DATE = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const utc = Buffer.from([0x55, 0x54, 5, 0, 1, 0, 0, 0, 0]);
  utc.writeUInt32LE(Math.floor(now.getTime() / 1000), 5);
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
    common.writeUInt16LE(TIME, 6);
    common.writeUInt16LE(DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(bytes.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(label.length, 22);
    common.writeUInt16LE(utc.length, 24);
    body.push(Buffer.from("PK\x03\x04", "latin1"), common, label, utc, bytes);
    const extra = Buffer.alloc(14);
    extra.writeUInt32LE(((folder ? 0o40755 : 0o100644) << 16 >>> 0) + (folder ? 0x10 : 0), 6);
    extra.writeUInt32LE(offset, 10);
    directory.push(Buffer.from("PK\x01\x02\x14\x03", "latin1"), common, extra, label, utc);
    offset += 4 + 26 + label.length + utc.length + bytes.length;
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
writeFileSync(target, zip(entries, new Date()));
console.log(`${target} (${(statSync(target).size / 1e6).toFixed(2)} MB, ${entries.filter((e) => !e.folder).length} files)`);
