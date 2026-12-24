#!/usr/bin/env node
/**
 * Signs offline licenses (Ed25519) that the engine verifies without a network.
 *   node scripts/issue-license.mjs --new-key private.pem
 *       creates a key pair and prints the public key for PUBLIC_KEY in modules/licensing.py
 *   node scripts/issue-license.mjs private.pem --plan lab --holder "Example Lab" --expires 2027-12-31
 * Keep the private key out of the repository (*.pem is ignored).
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values: o, positionals: [path] } = parseArgs({ allowPositionals: true, options: { "new-key": { type: "boolean" }, plan: { type: "string" }, holder: { type: "string" }, expires: { type: "string" } } });
const usage = (m) => { console.error(m); process.exit(2); };
if (!path) usage("Give the path of the private key.");
if (o["new-key"]) {
  if (existsSync(path)) usage(`${path} already exists; it was not overwritten.`);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(path, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  console.log(publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex"));
} else {
  if (!["pro", "lab"].includes(o.plan)) usage("--plan must be pro or lab.");
  if (o.expires && !/^\d{4}-\d{2}-\d{2}$/.test(o.expires)) usage("--expires must look like 2027-12-31.");
  const key = createPrivateKey(readFileSync(path));
  if (createPublicKey(key).asymmetricKeyType !== "ed25519") usage("The key is not Ed25519.");
  const body = Buffer.from(JSON.stringify({ plan: o.plan, holder: o.holder ?? null, expires: o.expires ?? null }));
  console.log(`LIC1.${body.toString("base64url")}.${sign(null, body, key).toString("base64url")}`);
}
