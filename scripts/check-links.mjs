#!/usr/bin/env node
/** Checks that every internal link, anchor and asset in the exported website exists. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../apps/web/out");
if (!existsSync(out)) {
  console.error("apps/web/out does not exist. Run `npm run build -w apps/web` first.");
  process.exit(2);
}
const pages = readdirSync(out, { recursive: true }).map(String).filter((f) => f.endsWith(".html"));
const ids = new Map(pages.map((p) => [p.replaceAll("\\", "/"), new Set([...readFileSync(join(out, p), "utf8").matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
const problems = [];
let checked = 0;
for (const page of ids.keys()) {
  const html = readFileSync(join(out, page), "utf8");
  for (const [, url] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|data:|blob:|\/\/)/.test(url)) continue;
    checked++;
    const [path, hash] = url.replaceAll("&amp;", "&").split("#");
    const clean = decodeURIComponent((path ?? "").split("?")[0]);
    let file = clean === "" ? page : clean.startsWith("/") ? clean.slice(1) : relative(out, join(out, dirname(page), clean)).replaceAll("\\", "/");
    if (file === "" || file.endsWith("/")) file += "index.html";
    if (!existsSync(join(out, file)) || statSync(join(out, file)).isDirectory()) problems.push(`${page}: ${url} does not exist`);
    else if (hash && !ids.get(file)?.has(hash)) problems.push(`${page}: ${url} has no such anchor`);
  }
}
for (const p of new Set(problems)) console.error(p);
if (problems.length) process.exit(1);
console.log(`${checked} internal links on ${pages.length} pages are fine.`);
