#!/usr/bin/env node
/**
 * Starts the engine and the interface together, without building the native shell.
 *   node scripts/dev.mjs            engine + browser at http://localhost:1420
 *   node scripts/dev.mjs --native   engine + `tauri dev` (needs Rust); the shell starts its own engine
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const npx = windows ? "npx.cmd" : "npx";
const desktop = join(root, "apps/desktop");

if (process.argv.includes("--native")) {
  spawn(npx, ["tauri", "dev"], { cwd: desktop, stdio: "inherit", shell: windows }).on("exit", (c) => process.exit(c ?? 0));
} else {
  const python = join(root, ".venv", windows ? "Scripts/python.exe" : "bin/python");
  if (!existsSync(python)) {
    console.error("No .venv found. Run `make setup` first.");
    process.exit(1);
  }
  const engine = spawn(python, ["-m", "engine", "--watch-stdin"], { cwd: join(root, "services/engine"), stdio: ["pipe", "pipe", "inherit"] });
  let ui = null;
  engine.once("exit", (code) => {
    ui?.kill();
    process.exit(code ?? 1);
  });
  createInterface({ input: engine.stdout }).once("line", (line) => {
    const { port, token } = JSON.parse(line);
    console.log(`Engine ready on 127.0.0.1:${port}`);
    // Vite is started directly rather than through npx, so that stopping it really stops it.
    const vite = join(dirname(createRequire(import.meta.url).resolve("vite/package.json")), "bin/vite.js");
    ui = spawn(process.execPath, [vite], { cwd: desktop, stdio: "inherit", env: { ...process.env, VITE_ENGINE_URL: `http://127.0.0.1:${port}`, VITE_ENGINE_TOKEN: token } });
    ui.once("exit", (code) => {
      engine.stdin.end();
      process.exit(code ?? 0);
    });
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => engine.stdin.end());
}
