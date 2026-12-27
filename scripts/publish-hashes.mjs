#!/usr/bin/env node
/**
 * Makes the website offer the version in brand.config.json, with the checksums of its release.
 *   node scripts/publish-hashes.mjs path/to/SHA256SUMS.txt
 * Run it once the release is public, then `make package-web`.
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
if (!count || !Object.keys(sha256).every((file) => file.includes(`_${version}_`))) {
  console.error(`That file does not hold the checksums of version ${version}.`);
  process.exit(1);
}
const path = join(root, "apps/web/data/release.json");
const { $comment } = JSON.parse(readFileSync(path, "utf8"));
writeFileSync(path, JSON.stringify({ $comment, version, sha256 }, null, 2) + "\n");
console.log(`Recorded ${count} checksums for version ${version}.`);
