# Progress

## Faz 1 — İskelet, marka, lisans, demo veri
- [x] Git deposu, `.gitignore`, `origin`
- [x] `brand.config.json`, `scripts/rebrand.mjs` + testleri
- [x] `LICENSE` (AGPL-3.0 tam metin), `COMMERCIAL-LICENSE.md`, `CONTRIBUTING.md` (CLA)
- [x] `packages/shared-types` iskeleti
- [x] `generate_demo_data.py` + demo TIFF'ler ve ground truth
- [x] `generate_fiji_macros.py` + `.ijm` makroları
- [x] Makroların gerçek Fiji'de çalıştırılması ve referans CSV'ler

## Faz 2 — Python motoru
- [x] `.venv`, `pyproject.toml`
- [x] `core/`: eşikleme, arka plan, ölçüm, jel profili, kolokalizasyon
- [x] `io/`: TIFF/OME-TIFF/PNG/JPEG + CZI/LIF adaptörleri
- [x] `modules/`: Western blot, IF, batch, export, AI
- [x] FastAPI + token'lı sidecar el sıkışması
- [x] `engine.spec` + `build-sidecar.mjs`
- [x] pytest doğruluk paketi yeşil

## Faz 3 — Masaüstü
- [x] Tauri v2 yapılandırması ve Rust kabuğu (`cargo check` atlandı: bu makinede Rust yok; CI'da çalışır)
- [x] WebGL2 kanvas, HUD, ROI/şerit araçları
- [x] Western blot, IF, batch akışları; AI, export, lisans panelleri
- [x] `tsc`, build, tarayıcıda uçtan uca deneme

## Faz 4 — Web sitesi
- [x] `/`, `/pricing`, `/download`, `/docs`, `/licensing`
- [x] Build ve görsel kontrol (axe: 0 ihlal; mobil ve masaüstü, iki tema)

## Faz 5 — Yayın hattı ve son doğrulama
- [x] Kök `package.json`, `Makefile`, `ci.yml`, `release.yml`
- [x] Lisans denetimi
- [x] Tüm test ve build'ler baştan sona yeşil

## Otsumet — ad değişikliği ve ilk sürüm adayı
- [x] Ad, alan adı, e-postalar ve paket kimliği
- [x] Sunucusuz teklif formu, `.htaccess`, `make package-web`
- [x] Rust kabuğu: macOS arm64'te derlendi, paketlendi ve çalıştırıldı; Intel ve Windows için `cargo check`
- [x] Sürüm hattı: önbellek, motor ve uygulama duman testi, `SHA256SUMS.txt`, `-rc` ön sürümleri
- [x] GitHub Actions'ta üç platform yeşil: `v0.1.0-rc2`
- [x] Üçüncü parti lisans metinleri kurulum dosyalarında, Windows kurulumu CI'da deneniyor: `v0.1.0-rc3`
- [x] Depo herkese açık, `v0.1.0` yayında; indirme bağlantıları anonim olarak doğrulandı, gerçek SHA-256 özetleri sitede

## v0.1.1 hazırlığı
- [x] Canlı sitedeki `text/html` hatası: neden bulundu, paket ve `.htaccess` düzeltildi, `make check-live` eklendi
- [x] Üretim lisans anahtarı ve gömülü ortak anahtar; paketlenmiş motorda ve arayüzde denendi
- [x] Lemon Squeezy kaldırıldı, sağlayıcı arayüzü; satın alma proforma ve e-posta ile
- [x] Yeni zip yüklendi; canlı site paketle birebir aynı, Chrome'da hata yok
- [x] Özel anahtar yedeklendi
- [x] Sürüm 0.1.1'e yükseltildi
- [x] `v0.1.1` yayında: üç platform yeşil, özetler doğrulandı, yayımlanan Mac uygulamaları üretim anahtarıyla imzalı lisansı kabul ediyor; site v0.1.1'i sunuyor

### Henüz doğrulanamayanlar
- [ ] İmzalı ve noter onaylı macOS paketi, imzalı Windows paketi: sertifika yok
