# Otsumet — working notes for agents and developers

Scientific image quantification: Python engine + Tauri/React desktop app + Next.js site, in one monorepo.

## Commands

```bash
make setup          # .venv + npm install
make dev            # engine + desktop UI in the browser (http://localhost:1420)
make test           # everything CI runs
make engine-test    # pytest only
make types          # regenerate packages/shared-types from the pydantic models
make package-web    # build the site and zip it for cPanel -> dist/
make check-live     # after the upload: does the live site serve exactly that zip?
make demo-data      # regenerate synthetic images, ground truth and .ijm macros
make fiji-reference # run the macros in a local Fiji and refresh fiji_reference/
make build-sidecar  # PyInstaller, smoke test -> apps/desktop/src-tauri/binaries/
make rebrand        # apply brand.config.json
```

## Layout

- `services/engine/engine/core` — math that must match ImageJ (threshold, background, measurements, gel, coloc)
- `services/engine/engine/modules` — workflows built on core (western blot, IF, batch, export, AI)
- `services/engine/engine/api` — FastAPI routes and pydantic models; **models are the source of truth for types**
- `packages/shared-types/src/generated.ts` — generated, never edit by hand
- `apps/desktop/src/canvas` — WebGL2 viewer; `apps/desktop/src-tauri` — native shell and sidecar launcher
- `tests/validation` — ground truth, Fiji macros and recorded Fiji output

## Rules that must not break

1. Measurements run in `float64` on raw pixels. Display settings (min/max, gamma, LUT) never reach the engine's math.
2. No third-party GPL/AGPL. Never port code from Fiji plugins; ImageJ 1.x (`ij.jar`) is public domain and is fine. `npm run audit:licenses` enforces the dependency side.
3. The LLM only produces a validated recipe (`engine/modules/ai_orchestrator.py`). It never returns measurements, and nothing runs until the user approves.
4. Every export carries an audit record: SHA-256, parameters, version, timestamp.
5. Do not hardcode the brand. Import `brand.config.json`; `npm run rebrand -- --check` fails on literals.
6. Claims about ImageJ equivalence must point to a test in `tests/validation`. If something is only approximately equivalent, say by how much.

## Conventions

- After changing a pydantic model run `make types`.
- The installers carry `THIRD-PARTY-LICENSES.txt`, written during `tauri build` by `scripts/third-party-licenses.mjs`. A dependency without a license text stops the build: add the text to `scripts/licenses/` and name it in `VENDORED`.
- Numbers in the UI use the mono font with tabular figures (`className="num"`).
- License sources live in `engine/modules/license_providers.py` only. A store must subclass `StoreProvider`, which checks the organization and product. No setting or environment variable may unlock an official build.
- Color in the UI is reserved for fluorescence channels and data; chrome stays neutral.
- Record non-obvious choices as one line in `DECISIONS.md`.
