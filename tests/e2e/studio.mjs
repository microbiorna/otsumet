#!/usr/bin/env node
/**
 * Drives the real interface against the real engine in a headless Chrome.
 *
 *   node tests/e2e/studio.mjs                 check every workflow
 *   node tests/e2e/studio.mjs --screenshots   also refresh the pictures used on the website
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { chromium } from "playwright-core";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const shots = process.argv.includes("--screenshots") ? join(root, "apps/web/assets/app") : null;
if (shots) mkdirSync(shots, { recursive: true });
const URL_ = "http://localhost:1420";

const server = spawn(process.execPath, [join(root, "scripts/dev.mjs")], { cwd: root, stdio: ["ignore", "pipe", "inherit"], detached: process.platform !== "win32" });
const stop = () => {
  try {
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(server.pid), "/t", "/f"]);
    else process.kill(-server.pid, "SIGTERM");
  } catch {}
};
process.on("exit", stop);
await new Promise((ok, no) => {
  const timer = setTimeout(() => no(new Error("the dev server did not start in 60 s; is port 1420 in use?")), 60_000);
  let log = "";
  // Vite colors its output on CI, with an escape code in the middle of the address.
  server.stdout.on("data", (d) => stripVTControlCharacters((log += d)).includes("localhost:1420") && (clearTimeout(timer), ok()));
  server.once("exit", (c) => no(new Error(`the dev server exited with code ${c}`)));
});

const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=default", "--enable-unsafe-swiftshader"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(e.message));

const tab = (name) => page.getByRole("tab", { name, exact: true }).click();
const idle = async () => {
  await page.waitForTimeout(260); // debounce
  await page.waitForFunction(() => !document.querySelector("[aria-label=Analyzing]"));
  await page.waitForTimeout(120);
};
const demo = async (n) => {
  if (page.url().startsWith(URL_) && (await page.getByRole("button", { name: "Start screen" }).count())) await page.getByRole("button", { name: "Start screen" }).click();
  await page.getByRole("button", { name: "Try the demo" }).nth(n).click();
  await page.getByTestId("canvas").waitFor();
  await page.waitForFunction(() => document.querySelector("svg path[fill='var(--line-strong)']"));
};
const shoot = async (name) => {
  if (!shots) return;
  await page.mouse.move(2, 2);
  await page.waitForTimeout(400);
  const png = await page.screenshot({ type: "png" });
  const webp = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext("2d").drawImage(img, 0, 0);
    const buf = new Uint8Array(await (await c.convertToBlob({ type: "image/webp", quality: 0.86 })).arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
    return btoa(s);
  }, png.toString("base64"));
  writeFileSync(join(shots, `${name}.webp`), Buffer.from(webp, "base64"));
  console.log(`  saved ${name}.webp`);
};
const check = async (name, fn) => {
  await fn();
  console.log(`✓ ${name}`);
};
/** Column values of a results table, by header text. */
const column = (label, header) => page.getByRole("region", { name: label }).evaluate((el, h) => {
  const heads = [...el.querySelectorAll("th")].map((t) => t.textContent.trim());
  const i = heads.findIndex((t) => t.startsWith(h));
  return [...el.querySelectorAll("tbody tr:not([aria-hidden])")].map((r) => r.children[i].textContent.trim());
}, header);

let failed = null;
try {
  await page.goto(URL_);

  await check("western blot: detects lanes and recovers the designed fold changes", async () => {
    await demo(0);
    await page.getByRole("button", { name: "Find lanes and bands" }).click();
    await idle();
    await shoot("blot-guide");
    await tab("Results");
    await page.getByRole("region", { name: "Band measurements" }).waitFor();
    const fold = (await column("Band measurements", "Fold")).slice(0, 8).map(Number);
    [1, 1, 0.5, 0.5, 2, 2, 3, 3].forEach((x, i) => assert.ok(Math.abs(fold[i] / x - 1) < 0.01, `lane ${i + 1}: ${fold[i]}`));
    await shoot("blot-results");
  });

  await check("blot editing: dragging a lane recalculates, undo restores", async () => {
    const box = await page.getByTestId("canvas").boundingBox();
    const before = await column("Band measurements", "Volume");
    await page.mouse.move(box.x + box.width * 0.88, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.88 + 22, box.y + box.height * 0.5, { steps: 6 });
    await page.mouse.up();
    await idle();
    assert.notDeepEqual(await column("Band measurements", "Volume"), before);
    await page.getByRole("button", { name: "Undo" }).click();
    await idle();
    assert.deepEqual(await column("Band measurements", "Volume"), before);
  });

  await check("cells: 24 nuclei, 62.5 % positive", async () => {
    await demo(1);
    await page.getByRole("switch", { name: "Marker" }).click();
    await page.getByRole("button", { name: "Find and measure cells" }).click();
    await idle();
    await shoot("cells-guide");
    await tab("Results");
    await page.getByText("15 of 24").waitFor();
    assert.equal((await column("Cell measurements", "Score")).filter((s) => s === "positive").length > 0, true);
    await page.getByRole("region", { name: "Cell measurements" }).getByRole("row").nth(5).click();
    await shoot("cells-results");
  });

  await check("contrast, gamma and color leave every number unchanged", async () => {
    const read = () => page.getByRole("region", { name: "Cell measurements" }).innerText();
    const before = await read();
    const white = page.getByRole("slider", { name: "White point" }).nth(1);
    await white.focus();
    for (let i = 0; i < 25; i++) await page.keyboard.press("Shift+ArrowLeft");
    await page.getByRole("slider", { name: "Marker gamma" }).focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowLeft");
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("m");
    await idle();
    assert.equal(await read(), before);
    await page.getByRole("button", { name: "Reset Marker contrast" }).click();
  });

  await check("colocalization agrees with the Coloc 2 reference", async () => {
    await tab("Guide");
    await page.getByRole("radio", { name: "Colocalization" }).click();
    await page.getByRole("button", { name: "Compare channels" }).click();
    await idle();
    await tab("Results");
    const cells = await page.getByRole("table").innerText();
    for (const n of ["0.4743", "0.4953", "0.4582"]) assert.ok(cells.includes(n), `${n} missing`);
    await shoot("coloc-results");
  });

  await check("the assistant proposes, and only runs after approval", async () => {
    await tab("Assistant");
    await page.getByRole("textbox", { name: "Describe the analysis" }).fill("çekirdekleri say, 100 pikselden küçük olanları atla, yeşil kanalda pozitif yüzdesi");
    await page.keyboard.press("Enter");
    await page.getByText("Discard objects under 100 px.").waitFor();
    await page.getByRole("button", { name: "Apply and measure" }).click();
    await idle();
    await page.getByText("15 of 24").waitFor();
  });

  await check("regions: draw, measure with M, read raw values under the cursor", async () => {
    await tab("Guide");
    await page.getByRole("radio", { name: "Regions" }).click();
    const box = await page.getByTestId("canvas").boundingBox();
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("r");
    await page.mouse.move(box.x + 200, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 330, box.y + 300, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.press("m");
    await idle();
    assert.equal((await column("Region measurements", "Region")).length, 1);
    const shown = await page.locator("[data-channel='0']").textContent();
    assert.match(shown.trim(), /^\d+$/);
  });

  await check("export: CSV downloads, methods text is ready", async () => {
    await tab("Export");
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /CSV table/ }).click()]);
    const path = join(mkdtempSync(join(tmpdir(), "e2e-")), "out.csv");
    await file.saveAs(path);
    assert.match(readFileSync(path, "utf8"), /RawIntDen/);
    assert.match(await page.getByRole("tabpanel").innerText(), /raw 16-bit pixel values/);
    await shoot("export");
  });

  assert.deepEqual(errors, [], "console errors");
  console.log("✓ no console errors");
} catch (e) {
  failed = e;
  const path = join(tmpdir(), "e2e-failure.png");
  await page.screenshot({ path }).catch(() => {});
  console.error(`✗ ${e.stack}\nScreenshot: ${path}\nConsole: ${errors.join("\n")}`);
}
await browser.close();
stop();
process.exit(failed ? 1 : 0);
