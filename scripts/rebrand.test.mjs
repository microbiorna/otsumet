import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { patchToml, replaceBrand, run, slugify } from "./rebrand.mjs";

const BRAND = {
  name: "OldName", slug: "oldname", tagline: "t", description: "d", domain: "old.example", url: "https://old.example",
  supportEmail: "hi@old.example", licensingEmail: "sales@old.example", repoUrl: "https://github.com/o/oldname",
  releasesBaseUrl: "https://github.com/o/oldname/releases/download/v{version}", bundleId: "com.old.app", copyrightHolder: "Ada", copyrightYear: "2026", version: "0.1.0",
};
let root;
const read = (p) => readFileSync(join(root, p), "utf8");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rebrand-"));
  for (const d of ["scripts", "apps/desktop/src", "apps/desktop/src-tauri"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "brand.config.json"), JSON.stringify(BRAND));
  writeFileSync(join(root, "scripts/brand.lock.json"), JSON.stringify(BRAND));
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "x", scripts: { a: "b" } }));
  writeFileSync(join(root, "README.md"), "# OldName\nhttps://github.com/o/oldname hi@old.example oldname\n");
  writeFileSync(join(root, "apps/desktop/src-tauri/tauri.conf.json"), JSON.stringify({ app: { windows: [{ title: "x", width: 9 }] }, bundle: {} }));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("one command renames manifests, prose and config, then passes --check", () => {
  assert.equal(run(root, ["--name", "Lumetry Pro", "--domain", "lumetry.app"], () => {}), 0);
  assert.equal(JSON.parse(read("package.json")).name, "lumetry-pro");
  assert.deepEqual(JSON.parse(read("package.json")).scripts, { a: "b" });
  const tauri = JSON.parse(read("apps/desktop/src-tauri/tauri.conf.json"));
  assert.equal(tauri.productName, "Lumetry Pro");
  assert.deepEqual(tauri.app.windows[0], { title: "Lumetry Pro", width: 9 });
  assert.match(read("README.md"), /^# Lumetry Pro\n/);
  const config = JSON.parse(read("brand.config.json"));
  assert.equal(config.domain, "lumetry.app");
  assert.equal(config.url, "https://lumetry.app");
  assert.equal(run(root, ["--check"], () => {}), 0);
});

test("--check fails on drift and on brand names hardcoded in source", () => {
  run(root, [], () => {});
  assert.equal(run(root, ["--check"], () => {}), 0);
  writeFileSync(join(root, "apps/desktop/src/a.tsx"), 'const t = "OldName";');
  const lines = [];
  assert.equal(run(root, ["--check"], (l) => lines.push(l)), 1);
  assert.ok(lines.includes("hardcoded brand name: apps/desktop/src/a.tsx:1"));
});

test("a new repository moves the download address with it", () => {
  run(root, ["--repo", "https://github.com/new/place"], () => {});
  assert.equal(JSON.parse(read("brand.config.json")).releasesBaseUrl, "https://github.com/new/place/releases/download/v{version}");
  assert.match(read("README.md"), /https:\/\/github\.com\/new\/place hi@old\.example/);
  assert.throws(() => run(root, ["--releases", "http://cdn.example/"], () => {}), /https/);
});

test("--dry-run writes nothing", () => {
  const before = read("package.json");
  run(root, ["--name", "Zed", "--dry-run"], () => {});
  assert.equal(read("package.json"), before);
});

test("replacement is single-pass, so a new value containing an old one is not rewritten", () => {
  assert.equal(replaceBrand("a@x", { supportEmail: "a@x", licensingEmail: "a@x" }, { supportEmail: "s@y", licensingEmail: "l@y" }), "s@y");
  assert.equal(replaceBrand("A old", { name: "A", slug: "old" }, { name: "old A", slug: "x" }), "old A x");
});

test("helpers", () => {
  assert.equal(slugify("Ölçüm Stüdyo 2"), "olcum-studyo-2");
  assert.equal(patchToml('[package]\nversion = "1"\n[dependencies]\nversion = "1"', { version: "2" }), '[package]\nversion = "2"\n[dependencies]\nversion = "1"');
  assert.throws(() => run(root, ["--nope"]), /Unknown option/);
  assert.throws(() => run(root, ["--slug", "Bad Slug"], () => {}), /kebab-case/);
});
