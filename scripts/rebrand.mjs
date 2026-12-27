#!/usr/bin/env node
/**
 * Applies brand.config.json to every file that cannot read it at build time.
 *
 *   node scripts/rebrand.mjs                             apply the current config
 *   node scripts/rebrand.mjs --name "Lumetry" --domain lumetry.app
 *                                                        change values, then apply
 *   node scripts/rebrand.mjs --check                     exit 1 if anything is out of sync
 *   node scripts/rebrand.mjs --dry-run                   list files that would change
 *
 * The web site, desktop UI and engine import the config directly, so only
 * manifests and prose are rewritten here. scripts/brand.lock.json remembers the
 * last applied values; prose is updated by replacing those with the new ones.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** CLI flag -> config key */
const FLAGS = {
  name: "name",
  slug: "slug",
  tagline: "tagline",
  description: "description",
  domain: "domain",
  url: "url",
  "support-email": "supportEmail",
  "licensing-email": "licensingEmail",
  repo: "repoUrl",
  releases: "releasesBaseUrl",
  "bundle-id": "bundleId",
  holder: "copyrightHolder",
  year: "copyrightYear",
  version: "version",
};

const REQUIRED = Object.values(FLAGS);

/** Prose files: previous values are replaced with the new ones in place. */
const PROSE = ["README.md", "COMMERCIAL-LICENSE.md", "CONTRIBUTING.md", "CLAUDE.md"];

/** Values safe to search and replace in prose, longest match first. */
const PROSE_KEYS = ["releasesBaseUrl", "repoUrl", "bundleId", "supportEmail", "licensingEmail", "url", "domain", "name", "slug", "copyrightHolder"];

/** Source trees that must never contain a hardcoded brand name. */
const SCAN_ROOTS = ["apps/desktop/src", "apps/desktop/src-tauri/src", "apps/web/app", "apps/web/components", "apps/web/lib", "services/engine/engine", "packages/shared-types/src"];
const SCAN_EXT = new Set([".ts", ".tsx", ".css", ".rs", ".py", ".html", ".mdx"]);

export const slugify = (s) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export function parseArgs(argv) {
  const out = { check: false, dryRun: false, values: {} };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].replace(/^--/, "").split(/=(.*)/s);
    if (flag === "check") out.check = true;
    else if (flag === "dry-run") out.dryRun = true;
    else if (flag in FLAGS) {
      const value = inline ?? argv[++i];
      if (!value) throw new Error(`--${flag} needs a value`);
      out.values[FLAGS[flag]] = value;
    } else throw new Error(`Unknown option --${flag}. Known: ${Object.keys(FLAGS).map((f) => `--${f}`).join(" ")} --check --dry-run`);
  }
  return out;
}

export function validate(brand) {
  for (const key of REQUIRED) if (typeof brand[key] !== "string" || !brand[key].trim()) throw new Error(`brand.config.json: "${key}" is missing`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(brand.slug)) throw new Error(`slug "${brand.slug}" must be lowercase kebab-case`);
  if (!/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(brand.bundleId)) throw new Error(`bundleId "${brand.bundleId}" must be reverse-DNS`);
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(brand.version)) throw new Error(`version "${brand.version}" must be semver`);
  for (const key of ["supportEmail", "licensingEmail"]) if (!/^[^@\s]+@[^@\s]+$/.test(brand[key])) throw new Error(`${key} "${brand[key]}" is not an address`);
  for (const key of ["url", "repoUrl", "releasesBaseUrl"]) if (!/^https:\/\/[^\s]+[^\s/]$/.test(brand[key])) throw new Error(`${key} "${brand[key]}" must start with https:// and not end with a slash`);
}

/** Replace every old value with its new one in a single pass, so results are never re-replaced. */
export function replaceBrand(text, prev, next) {
  const pairs = PROSE_KEYS.filter((k) => prev?.[k] && prev[k] !== next[k])
    .map((k) => [prev[k], next[k]])
    .sort((a, b) => b[0].length - a[0].length);
  if (!pairs.length) return text;
  const map = new Map(pairs.toReversed()); // if two old values are equal, the earlier key wins
  const pattern = new RegExp(pairs.map(([o]) => o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  return text.replace(pattern, (m) => map.get(m));
}

const setPath = (obj, path, value) => {
  const keys = path.split(".");
  let node = obj;
  for (const k of keys.slice(0, -1)) node = node[/^\d+$/.test(k) ? Number(k) : k] ??= {};
  node[keys.at(-1)] = value;
};

const manifests = (b) => ({
  "package.json": {
    name: b.slug, version: b.version, description: b.description, homepage: b.url,
    author: b.copyrightHolder, "repository.url": `git+${b.repoUrl}.git`,
  },
  "apps/desktop/package.json": { name: `${b.slug}-desktop`, version: b.version, description: `${b.name} desktop app` },
  "apps/web/package.json": { name: `${b.slug}-web`, version: b.version, description: `${b.name} website` },
  "apps/desktop/src-tauri/tauri.conf.json": {
    productName: b.name, mainBinaryName: b.slug, version: b.version, identifier: b.bundleId,
    "app.windows.0.title": b.name, "bundle.publisher": b.copyrightHolder,
    "bundle.copyright": `© ${b.copyrightYear} ${b.copyrightHolder}`,
    "bundle.shortDescription": b.tagline, "bundle.longDescription": b.description,
    "bundle.homepage": b.url,
  },
});

const tomls = (b) => ({
  "apps/desktop/src-tauri/Cargo.toml": { version: b.version, description: `${b.name} desktop shell`, authors: [b.copyrightHolder], repository: b.repoUrl },
  "services/engine/pyproject.toml": { version: b.version, description: `${b.name} image analysis engine` },
});

/** Rewrites `key = value` lines, but only inside [package] / [project]. */
export function patchToml(text, values) {
  let inside = false;
  return text.split("\n").map((line) => {
    const header = line.match(/^\[([^\]]+)\]/);
    if (header) inside = header[1] === "package" || header[1] === "project";
    const kv = line.match(/^([A-Za-z_-]+)\s*=/);
    return inside && kv && kv[1] in values ? `${kv[1]} = ${JSON.stringify(values[kv[1]])}` : line;
  }).join("\n");
}

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".next", "out", "target", "__pycache__"].includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

/** Files under the source trees that mention the brand name literally. */
export function findHardcoded(root, brand) {
  const hits = [];
  for (const base of SCAN_ROOTS.map((r) => join(root, r)).filter(existsSync))
    for (const file of walk(base)) {
      if (!SCAN_EXT.has(extname(file))) continue;
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        if (line.includes(brand.name)) hits.push(`${relative(root, file)}:${i + 1}`);
      });
    }
  return hits;
}

/** Computes the full set of file writes for a brand. Pure apart from reading `root`. */
export function plan(root, brand, prev) {
  const writes = new Map();
  const add = (rel, next) => {
    const path = join(root, rel);
    const current = existsSync(path) ? readFileSync(path, "utf8") : null;
    if (current !== next) writes.set(rel, next);
  };
  for (const [rel, values] of Object.entries(manifests(brand))) {
    const path = join(root, rel);
    if (!existsSync(path)) continue;
    const json = JSON.parse(readFileSync(path, "utf8"));
    for (const [k, v] of Object.entries(values)) setPath(json, k, v);
    add(rel, JSON.stringify(json, null, 2) + "\n");
  }
  for (const [rel, values] of Object.entries(tomls(brand)))
    if (existsSync(join(root, rel))) add(rel, patchToml(readFileSync(join(root, rel), "utf8"), values));
  for (const rel of PROSE)
    if (existsSync(join(root, rel))) add(rel, replaceBrand(readFileSync(join(root, rel), "utf8"), prev, brand));

  const { $comment, ...values } = brand;
  const compact = JSON.stringify(values, null, 2) + "\n";
  if (existsSync(join(root, "services/engine/engine"))) add("services/engine/engine/brand.json", compact);
  add("scripts/brand.lock.json", compact);
  return writes;
}

export function run(root, argv, log = console.log) {
  const args = parseArgs(argv);
  const configPath = join(root, "brand.config.json");
  const lockPath = join(root, "scripts/brand.lock.json");
  const brand = JSON.parse(readFileSync(configPath, "utf8"));
  const given = args.values;
  if (given.name && !given.slug) given.slug = slugify(given.name);
  if (given.domain && !given.url) given.url = `https://${given.domain}`;
  if (given.repoUrl && !given.releasesBaseUrl) given.releasesBaseUrl = `${given.repoUrl}/releases/download/v{version}`;
  Object.assign(brand, args.values);
  validate(brand);

  const prev = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, "utf8")) : null;
  const writes = plan(root, brand, prev);
  if (Object.keys(args.values).length) writes.set("brand.config.json", JSON.stringify(brand, null, 2) + "\n");

  if (args.check) {
    const hardcoded = findHardcoded(root, brand);
    for (const rel of writes.keys()) log(`out of sync: ${rel}`);
    for (const hit of hardcoded) log(`hardcoded brand name: ${hit}`);
    if (writes.size || hardcoded.length) return 1;
    log(`Brand "${brand.name}" is in sync.`);
    return 0;
  }
  for (const [rel, text] of writes) {
    if (!args.dryRun) writeFileSync(join(root, rel), text);
    log(`${args.dryRun ? "would update" : "updated"} ${rel}`);
  }
  log(writes.size ? `Brand is now "${brand.name}" (${brand.slug}).` : `Nothing to do: "${brand.name}" is already applied.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = run(resolve(HERE, ".."), process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}
