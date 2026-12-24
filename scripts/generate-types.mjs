#!/usr/bin/env node
/**
 * Regenerates packages/shared-types from the engine's pydantic models.
 *   node scripts/generate-types.mjs          write
 *   node scripts/generate-types.mjs --check  exit 1 if the committed files are stale
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "json-schema-to-typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const python = join(root, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const raw = execFileSync(existsSync(python) ? python : "python3", [join(root, "services/engine/export_schema.py")], { encoding: "utf8", cwd: join(root, "services/engine"), maxBuffer: 1 << 26 });
const schema = JSON.parse(raw);

/** Titles on properties would each become a named type alias; only definitions should. */
const strip = (node, isDefinition = false) => {
  if (Array.isArray(node)) return node.map((n) => strip(n));
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "title" && typeof v === "string" && !isDefinition) continue;
    if (k === "$defs" || k === "properties") out[k] = Object.fromEntries(Object.entries(v).map(([n, d]) => [n, strip(d, k === "$defs")]));
    else out[k] = strip(v);
  }
  return out;
};
const clean = strip(schema, true);
const names = Object.keys(clean.$defs).sort();
const wrapper = { ...clean, type: "object", additionalProperties: false, required: names, properties: Object.fromEntries(names.map((n) => [n, { $ref: `#/$defs/${n}` }])), title: "EngineContracts" };
const banner = "/* Generated from services/engine/engine/schemas.py by scripts/generate-types.mjs. Do not edit. */\n/* eslint-disable */";
const ts = await compile(wrapper, "EngineContracts", { bannerComment: banner, additionalProperties: false, ignoreMinAndMaxItems: false, style: { printWidth: 120, singleQuote: false } });

const files = { "packages/shared-types/schema/engine.schema.json": JSON.stringify(schema, null, 1) + "\n", "packages/shared-types/src/generated.ts": ts };
let stale = false;
for (const [rel, text] of Object.entries(files)) {
  const path = join(root, rel);
  if (existsSync(path) && readFileSync(path, "utf8") === text) continue;
  stale = true;
  if (process.argv.includes("--check")) console.error(`stale: ${rel} (run: npm run types)`);
  else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    console.log(`wrote ${rel}`);
  }
}
if (stale && process.argv.includes("--check")) process.exit(1);
if (!stale) console.log(`${names.length} contracts are up to date.`);
