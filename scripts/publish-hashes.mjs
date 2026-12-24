#!/usr/bin/env node
/**
 * Marks a release as published on the website and records its checksums.
 *   node scripts/publish-hashes.mjs path/to/SHA256SUMS.txt
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = process.argv[2];
if (!source) {
  console.error("Usage: node scripts/publish-hashes.mjs SHA256SUMS.txt");
  process.exit(2);
}
const { name, version } = JSON.parse(readFileSync(join(root, "brand.config.json"), "utf8"));
const sha256 = {};
for (const line of readFileSync(source, "utf8").split("\n")) {
  const m = /^([0-9a-f]{64})\s+\*?(.+)$/.exec(line.trim());
  // GitHub turns spaces in asset names into dots; the site looks them up by the original name.
  if (m) sha256[m[2].replace(name.replaceAll(" ", "."), name)] = m[1];
}
const count = Object.keys(sha256).length;
if (!count) {
  console.error("No checksums found in that file.");
  process.exit(1);
}
const path = join(root, "apps/web/data/release.json");
const { $comment } = JSON.parse(readFileSync(path, "utf8"));
writeFileSync(path, JSON.stringify({ $comment, version, published: true, sha256 }, null, 2) + "\n");
console.log(`Recorded ${count} checksums for version ${version}.`);
