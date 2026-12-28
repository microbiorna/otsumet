PY := .venv/bin/python
ifeq ($(OS),Windows_NT)
PY := .venv/Scripts/python.exe
endif

.PHONY: setup dev web package-web check-live app test engine-test ui-test e2e types demo-data fiji-reference site-data build-sidecar rebrand

setup:            ## .venv and npm packages
	python3 -m venv .venv
	$(PY) -m pip install -q --upgrade pip
	$(PY) -m pip install -q -r services/engine/requirements.lock
	$(PY) -m pip install -q --no-deps -e services/engine
	npm ci

dev:              ## engine + interface in the browser
	node scripts/dev.mjs

web:              ## website on port 3417
	npm run dev -w apps/web

package-web:      ## website as a zip for cPanel: dist/<slug>-web-cpanel.zip
	node scripts/package-web-cpanel.mjs

check-live:       ## after the upload: does the live site serve exactly that zip?
	node scripts/check-live.mjs

app: build-sidecar ## native installer for this computer (needs Rust)
	cd apps/desktop && npx tauri build

test: engine-test ui-test ## everything CI runs
	npm run -s test:scripts
	npm run -s rebrand -- --check
	npm run -s types -- --check
	npm run -s audit:licenses
	npm run -s licenses -- --check
	npm run build -w apps/web
	node scripts/check-links.mjs

engine-test:
	$(PY) -m ruff check services tests scripts
	$(PY) -m pytest

ui-test:
	npm run lint -w apps/desktop
	npm run test -w apps/desktop
	npm run build -w apps/desktop
	npm run lint -w apps/web
	npm run typecheck -w apps/web

e2e:              ## drives the real app in headless Chrome
	node tests/e2e/studio.mjs

types:
	npm run types

demo-data:
	$(PY) tests/validation/generate_demo_data.py
	$(PY) tests/validation/generate_fiji_macros.py

fiji-reference:   ## needs a local Fiji
	$(PY) tests/validation/run_fiji.py

site-data:
	$(PY) scripts/make-site-data.py

build-sidecar:
	node scripts/build-sidecar.mjs

rebrand:
	npm run rebrand
