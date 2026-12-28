#!/usr/bin/env node
/**
 * Compares the live website with dist/<slug>-web-cpanel.zip, byte for byte.
 *   node scripts/check-live.mjs [https://example.org]
 *
 * Every file is requested plain, with gzip and with brotli. LiteSpeed stores compressed copies, so
 * a page can be new for curl and still be the old one for every browser.
 */
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync, gunzipSync, inflateRawSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const brand = JSON.parse(readFileSync(join(root, "brand.config.json"), "utf8"));
const site = new URL(process.argv[2] ?? brand.url);
const archive = join(root, "dist", `${brand.slug}-web-cpanel.zip`);
if (!existsSync(archive)) {
  console.error(`${archive} does not exist. Run \`make package-web\` first.`);
  process.exit(2);
}

/** Reads the archive that package-web-cpanel.mjs writes: no comment, no ZIP64. */
function unzip(zip) {
  const files = new Map();
  let at = zip.readUInt32LE(zip.length - 6);
  for (let n = zip.readUInt16LE(zip.length - 12); n > 0; n--) {
    const [size, label, extra, note, start] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const name = zip.toString("utf8", at + 46, at + 46 + label);
    const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    const bytes = zip.subarray(from, from + size);
    if (!name.endsWith("/")) files.set(name, zip.readUInt16LE(at + 10) ? inflateRawSync(bytes) : bytes);
    at += 46 + label + extra + note;
  }
  return files;
}

const { Agent, get } = site.protocol === "http:" ? http : https;
const agent = new Agent({ keepAlive: true, maxSockets: 4 });
const DECODE = { gzip: gunzipSync, br: brotliDecompressSync };
const ask = (path, encoding) => new Promise((ok, no) => {
  get(new URL(path, site), { agent, headers: { "accept-encoding": encoding } }, (r) => {
    const parts = [];
    r.on("data", (d) => parts.push(d)).on("error", no).on("end", () => {
      const sent = r.headers["content-encoding"];
      ok({ status: r.statusCode, type: r.headers["content-type"] ?? "", body: DECODE[sent]?.(Buffer.concat(parts)) ?? Buffer.concat(parts) });
    });
  }).on("error", no);
});

const TYPES = { html: "text/html", css: "text/css", js: "text/javascript", woff2: "font/woff2", svg: "image/svg+xml", webp: "image/webp", png: "image/png" };
const files = unzip(readFileSync(archive));
files.delete(".htaccess"); // servers do not hand it out
const problems = [];
for (const encoding of ["identity", "gzip", "br"]) {
  await Promise.all([...files].map(async ([name, expected]) => {
    const { status, type, body } = await ask(`/${name.replace(/(^|\/)index\.html$/, "$1")}`, encoding);
    const mime = TYPES[name.split(".").pop()];
    if (status !== 200) problems.push(`${encoding} ${name}: HTTP ${status}`);
    else if (mime && !type.startsWith(mime)) problems.push(`${encoding} ${name}: sent as ${type}`);
    else if (!body.equals(expected)) problems.push(`${encoding} ${name}: other content than in the package`);
  }));
}
agent.destroy();
for (const p of problems.sort().slice(0, 12)) console.error(p);
if (problems.length > 12) console.error(`and ${problems.length - 12} more`);
console.log(problems.length ? `${problems.length} of ${files.size * 3} responses from ${site.origin} differ from the package.` : `${site.origin} serves the package: ${files.size} files, each plain, gzip and brotli.`);
process.exit(problems.length ? 1 : 0);
