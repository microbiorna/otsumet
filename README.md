# Otsumet

Western blot, immunofluorescence and confocal quantification with ImageJ's math and without ImageJ's interface. A native desktop app for macOS and Windows, built on an open Python engine.

- **Same numbers as Fiji.** Thresholds, region statistics, rolling ball, sliding paraboloid, watershed, gel profiles and colocalization are compared with output recorded from a real Fiji on every test run.
- **Raw pixels only.** Measurements run in 64-bit floating point on the original 8, 16 or 32-bit values. Contrast, gamma and color live on the GPU and never reach the math.
- **An assistant that cannot invent data.** It turns a sentence into parameters you can read and edit. The deterministic engine does the measuring, after you approve.
- **Traceable.** Every export carries the file's SHA-256, all parameters, the version and a ready-to-paste Materials & Methods paragraph.

## Download

Installers for macOS 14 or later (Apple silicon and Intel) and Windows 10 or 11 are on the [releases page](https://github.com/microbiorna/otsumet/releases/latest), with their SHA-256 checksums. They do not carry an Apple or Microsoft certificate, so the system stops them once:

- **macOS:** drag the app into Applications, then run `xattr -cr /Applications/Otsumet.app` in Terminal.
- **Windows:** when SmartScreen appears, choose *More info*, then *Run anyway*.

## How close to Fiji?

Measured against Fiji with ImageJ 1.54p and Coloc 2 3.1.0. The reference files and the macros that made them are in [`tests/validation`](tests/validation).

| Operation | Cases | Largest difference |
|---|---|---|
| Auto-threshold: Default, Otsu, Triangle, Yen, Li, IsoData, Moments | 132 | none |
| Analyze Particles, 13 descriptors | 417 particles | 2 × 10⁻⁹ relative |
| Rolling ball and sliding paraboloid, 32-bit | 4 | 1 × 10⁻⁴ gray levels |
| Rolling ball and sliding paraboloid, 16-bit | 18 | 1 gray level, in under 0.25% of pixels |
| Binary watershed | 4 masks, 1,694 objects | none, pixel for pixel |
| Gel lane profiles and peak areas | 8 lanes, 16 bands | 1 × 10⁻⁹ relative |
| Pearson, M1, M2 | 2 | 1 × 10⁻¹² |
| Costes thresholds; tM1, tM2 | 2 | 1 gray level; 1 × 10⁻⁴ |

One known disagreement is deliberate: ImageJ 1.54p overflows a 32-bit integer in the Moments method on a full 16-bit histogram. We return the correct threshold, and a test shows that the overflow accounts for the difference.

## Run it

You need Python 3.12 or newer and Node 22 or newer. Building the native app also needs [Rust](https://rustup.rs).

```bash
make setup
```

```bash
make dev
```

`make dev` starts the engine and opens the interface at http://localhost:1420. Click a demo on the start screen to load a synthetic 16-bit image with known answers.

| Command | What it does |
|---|---|
| `make test` | Everything CI runs: engine, Fiji cross-check, types, linters, builds, license audit |
| `make app` | Builds the native installer for this computer (needs Rust) |
| `make build-sidecar` | Packages the Python engine into one binary |
| `make package-web` | Builds the website and packs it for cPanel: `dist/otsumet-web-cpanel.zip` |
| `make check-live` | After the upload: checks that the live site serves exactly that package |
| `make web` | Runs the website at http://localhost:3417 |
| `make fiji-reference` | Re-records the reference numbers from your own Fiji |
| `make rebrand` | Applies `brand.config.json` everywhere |

## Layout

| Path | Contents |
|---|---|
| `services/engine` | Python engine: core math, workflows, HTTP API |
| `apps/desktop` | Tauri v2 shell and React interface |
| `apps/web` | Product site and documentation |
| `packages/shared-types` | TypeScript types generated from the engine's models |
| `tests` | Engine tests and the validation suite |

## Brand settings

Name, addresses and download location live in [`brand.config.json`](brand.config.json). After editing it, `make rebrand` updates every file that cannot read it directly. To serve installers from another place, change one value:

```bash
npm run rebrand -- --releases 'https://downloads.example.org/{version}'
```

The website offers the version in `apps/web/data/release.json`. After a new release is public, `node scripts/publish-hashes.mjs SHA256SUMS.txt` moves it forward and records the checksums; then run `make package-web`.

## Uploading the website

Extract `dist/otsumet-web-cpanel.zip` over the existing files in the document root, then run `make check-live`. The check asks for every file plain, with gzip and with brotli, because LiteSpeed keeps compressed copies: a page can be new for `curl` and still be the old one for every browser.

## Issuing licenses

Pro and Lab are unlocked by a text that starts with `LIC1.`. It is signed with a private key and checked inside the app, without internet.

```bash
node scripts/issue-license.mjs --plan lab --holder "Example Lab" --expires 2027-12-31
```

The private key is read from `~/.config/otsumet/license-signing.key` and never belongs in the repository. The public key and the interface for future stores are in `services/engine/engine/modules/license_providers.py`.

## License

Copyright © 2026 Erdem Bayraktar.

Dual-licensed: [GNU AGPL-3.0](LICENSE) for open use, or a [commercial license](COMMERCIAL-LICENSE.md) for closed-source, on-premises and OEM use. Contributions need a [CLA](CONTRIBUTING.md).

For research use only. Not for diagnostic procedures.
