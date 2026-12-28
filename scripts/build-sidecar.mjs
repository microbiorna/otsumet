#!/usr/bin/env node
/**
 * Builds the Python engine into the single binary that Tauri bundles.
 *
 *   node scripts/build-sidecar.mjs              build, smoke-test, install
 *   node scripts/build-sidecar.mjs --skip-test  leave out the smoke test
 *
 * Output: apps/desktop/src-tauri/binaries/engine-<target-triple>[.exe]
 * PyInstaller cannot cross-compile, so each platform builds its own.
 */
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TRIPLES = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "win32-x64": "x86_64-pc-windows-msvc",
  "linux-x64": "x86_64-unknown-linux-gnu",
};

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const windows = process.platform === "win32";
const python = [join(root, ".venv", windows ? "Scripts/python.exe" : "bin/python"), process.env.PYTHON].find((p) => p && existsSync(p));
if (!python) fail("No .venv found. Run `make setup` first, or set PYTHON.");

// Ask the interpreter, not Node: an x64 Python on an ARM Mac produces an x64 engine.
const probe = spawnSync(python, ["-c", "import platform,sys;print(sys.platform,platform.machine().lower())"], { encoding: "utf8" });
const [os, machine] = probe.stdout.trim().split(" ");
const triple = TRIPLES[`${os}-${{ arm64: "arm64", aarch64: "arm64", x86_64: "x64", amd64: "x64" }[machine]}`];
if (!triple) fail(`Unsupported platform: ${os} ${machine}`);

const work = join(root, "services/engine");
const built = spawnSync(
  python,
  ["-m", "PyInstaller", "--noconfirm", "--clean", "--log-level", "WARN", "--distpath", join(work, "dist"), "--workpath", join(work, "build"), join(work, "engine.spec")],
  { stdio: "inherit", cwd: root },
);
if (built.status !== 0) fail("PyInstaller failed.");

const ext = windows ? ".exe" : "";
const source = join(work, "dist", `engine${ext}`);
const target = join(root, "apps/desktop/src-tauri/binaries", `engine-${triple}${ext}`);
if (!process.argv.includes("--skip-test")) {
  await smokeTest(source);
  console.log("Smoke test passed: the binary starts, analyzes the demo images, renders every export, keeps paid ones closed without a license and exits with its parent.");
}
mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
chmodSync(target, 0o755);
// Tauri insists that every bundled file exists, also in development. A real build replaces this one.
const notices = join(dirname(target), "THIRD-PARTY-LICENSES.txt");
if (!existsSync(notices)) writeFileSync(notices, "Written by scripts/third-party-licenses.mjs when the installers are built.\n");
console.log(`${target} (${(statSync(target).size / 1e6).toFixed(0)} MB)`);

/** Runs a real analysis in the packaged binary; missing hidden imports only show up here. */
async function smokeTest(binary) {
  // An empty settings folder: a license saved on this computer must not decide the test.
  const settings = mkdtempSync(join(tmpdir(), "engine-smoke-"));
  const env = { ...process.env, ENGINE_CONFIG_DIR: settings };
  const rendered = spawnSync(binary, ["--self-test"], { encoding: "utf8", timeout: 120_000, env });
  if (rendered.status !== 0 || !Object.values(JSON.parse(rendered.stdout).bytes).every((n) => n > 500)) fail(`The export formats do not work: ${rendered.stdout}${rendered.stderr}`);
  const child = spawn(binary, ["--watch-stdin"], { stdio: ["pipe", "pipe", "inherit"], env });
  const timer = setTimeout(() => { child.kill(); fail("The engine did not become ready within 90 seconds."); }, 90_000);
  const [line] = await new Promise((ok, no) => {
    createInterface({ input: child.stdout }).once("line", (l) => ok([l]));
    child.once("exit", (code) => no(new Error(`engine exited early with code ${code}`)));
  }).catch((e) => fail(e.message));
  clearTimeout(timer);
  const { port, token } = JSON.parse(line);
  const call = async (method, path, body, status = 200) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, {
      method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body && JSON.stringify(body),
    });
    if (status === 200 ? !r.ok : r.status !== status) fail(`${method} ${path} -> ${r.status} ${await r.text()}, expected ${status}`);
    return r;
  };
  const blot = await (await call("POST", "/demo", { kind: "western_blot" })).json();
  const run = await (await call("POST", `/images/${blot.id}/western-blot`, {})).json();
  if (run.rows.length !== 16) fail(`Expected 16 bands, got ${run.rows.length}.`);
  const stack = await (await call("POST", "/demo", { kind: "immunofluorescence" })).json();
  const cells = await (await call("POST", `/images/${stack.id}/immunofluorescence`, { z: 3 })).json();
  if (cells.count !== 24) fail(`Expected 24 nuclei, got ${cells.count}.`);
  for (const format of ["csv", "json", "md"]) await call("GET", `/analyses/${run.analysis_id}/render?format=${format}`);
  // Without a license the official build must keep the paid formats closed, whatever key is entered.
  await call("POST", "/license", { key: "7F3C21A9-5E0B-4D8E-9B1A-2C64D0E7F815" }, 422);
  for (const format of ["xlsx", "svg", "png"]) await call("GET", `/analyses/${run.analysis_id}/render?format=${format}`, undefined, 403);
  for (const sample of ["sample.czi", "phantom_measure.tif"]) await call("POST", "/images", { path: join(root, "tests/validation/data", sample) });
  const exited = new Promise((ok) => child.once("exit", ok));
  child.stdin.end();
  await Promise.race([exited, new Promise((_, no) => setTimeout(() => no(new Error("engine outlived its parent")), 15_000))]).catch((e) => { child.kill(); fail(e.message); });
  rmSync(settings, { recursive: true, force: true });
}
