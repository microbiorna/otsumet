#!/usr/bin/env node
/**
 * Starts a built desktop app and waits until its interface has talked to its own engine.
 *   node scripts/smoke-app.mjs <path to the app's executable>
 *
 * This covers what no other test can: the packaged engine is found, the handshake reaches the
 * webview, and neither the content security policy nor the system blocks requests to 127.0.0.1.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const [binary] = process.argv.slice(2);
if (!binary || !existsSync(binary)) {
  console.error(`No executable at ${binary}`);
  process.exit(2);
}
const windows = process.platform === "win32";
const app = spawn(binary, { env: { ...process.env, ENGINE_LOG: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: !windows });
const stop = () => {
  if (windows) spawnSync("taskkill", ["/pid", String(app.pid), "/t", "/f"]);
  else try { process.kill(-app.pid, "SIGTERM"); } catch {}
};
let log = "";
const verdict = await new Promise((done) => {
  const timer = setTimeout(() => done("the interface did not reach the engine within 150 seconds"), 150_000);
  const read = (chunk) => {
    log += chunk;
    // The first thing the interface does once connected is to ask for the license state.
    if (/"GET \/license HTTP\/1\.1" 200/.test(log)) { clearTimeout(timer); done(null); }
  };
  app.stdout.on("data", read);
  app.stderr.on("data", read);
  app.once("error", (e) => done(e.message));
  app.once("exit", (code) => done(`the app exited with code ${code}`));
});
stop();
if (verdict) {
  console.error(`Failed: ${verdict}\n--- log ---\n${log.slice(-4000)}`);
  process.exit(1);
}
console.log("The app starts, launches its engine, and the interface reaches it.");
process.exit(0);
