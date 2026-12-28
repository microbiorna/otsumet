#!/usr/bin/env node
/**
 * Signs licenses (Ed25519) that the app verifies without a network.
 *   node scripts/issue-license.mjs --plan lab --holder "Example Lab" --expires 2027-12-31
 *       prints the license; send the whole line to the customer. --expires is the last valid day,
 *       without it the license never ends
 *   node scripts/issue-license.mjs --new-key
 *       creates the key pair and prints the public key for PUBLIC_KEY in modules/license_providers.py
 *
 * The private key is read from ~/.config/<slug>/license-signing.key; --key <path> names another one.
 * Back it up. If it is lost, no license can be issued for the versions that carry its public half;
 * if it leaks, anyone can issue them.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const usage = (m) => { console.error(m); process.exit(2); };
const { values: o } = parseArgs({ options: { "new-key": { type: "boolean" }, key: { type: "string" }, plan: { type: "string" }, holder: { type: "string" }, expires: { type: "string" } } });
const path = resolve(o.key ?? join(homedir(), ".config", JSON.parse(readFileSync(join(root, "brand.config.json"), "utf8")).slug, "license-signing.key"));
const raw = (publicKey) => publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex");

if (o["new-key"]) {
  const inside = relative(root, path);
  if (!inside.startsWith("..") && !isAbsolute(inside)) usage("Keep the private key outside the repository.");
  if (existsSync(path)) usage(`${path} already exists; it was not overwritten.`);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  console.log(raw(publicKey));
} else {
  if (!["pro", "lab"].includes(o.plan)) usage("--plan must be pro or lab.");
  if (o.expires && (!/^\d{4}-\d{2}-\d{2}$/.test(o.expires) || new Date(`${o.expires}T00:00Z`).toJSON()?.slice(0, 10) !== o.expires)) usage("--expires must be a date like 2027-12-31.");
  if (!existsSync(path)) usage(`There is no private key at ${path}.`);
  const key = createPrivateKey(readFileSync(path));
  if (key.asymmetricKeyType !== "ed25519") usage("The key is not Ed25519.");
  const [, embedded] = /^PUBLIC_KEY = "(\w*)"/m.exec(readFileSync(join(root, "services/engine/engine/modules/license_providers.py"), "utf8"));
  if (raw(createPublicKey(key)) !== embedded) console.error("Warning: this is not the key that the app trusts, so the app will reject this license.");
  const body = Buffer.from(JSON.stringify({ plan: o.plan, holder: o.holder ?? null, expires: o.expires ?? null }));
  console.log(`LIC1.${body.toString("base64url")}.${sign(null, body, key).toString("base64url")}`);
}
