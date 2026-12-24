#!/usr/bin/env node
/** Copies both license texts into the website, so the site can show them without linking to the repository. */
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "apps/web/public/legal");
mkdirSync(out, { recursive: true });
copyFileSync(join(root, "LICENSE"), join(out, "AGPL-3.0.txt"));
copyFileSync(join(root, "COMMERCIAL-LICENSE.md"), join(out, "commercial-license.txt"));
