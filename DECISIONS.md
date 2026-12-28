# Decisions

One line per decision. Newest phase last.

## Faz 1
- **Ad çakışması:** "QuantStudio", Thermo Fisher'ın qPCR cihaz serisinin adıdır (aynı sektör). Yalnızca geçici ad olarak kullanılıyor; yayından önce `scripts/rebrand.mjs` ile değiştirilmeli.
- **`readlif` ve `pylibCZIrw` kullanılmadı:** İstekte örnek olarak geçiyorlar ama PyPI'da sırasıyla GPLv3 ve LGPLv3; 2. ilkeyle çelişiyorlar. Yerlerine BSD-3 lisanslı `liffile` ve `czifile` seçildi.
- **`opencv-python-headless` kullanılmadı:** İhtiyaç olmadı (scipy/scikit-image yeterli); wheel'i ayrıca LGPL FFmpeg taşıyor.
- **Python 3.14:** Yerelde kurulu; tüm bağımlılıkların macOS arm64/x64 ve Windows x64 wheel'leri var (`uv pip compile` ile doğrulandı).
- **`macos-13` yerine `macos-15-intel`:** GitHub `macos-13` imajını kaldırdı; bu etiketle iş hiç başlamazdı.
- **Fiji eşdeğerliği gerçek Fiji ile ölçülüyor:** Makinede kurulu ImageJ 1.54p başsız çalıştırılıp çıktısı `fiji_reference/` altına kaydedildi; testler bu dosyalarla karşılaştırıyor, Fiji kurulu olmasa da çalışıyor.
- **Temiz oda:** Fiji eklentileri (Auto Threshold, Coloc 2) GPL olduğu için kaynak kodlarına bakılmadı; makaleler + kamu malı ImageJ 1.x davranışı esas alındı, yalnızca sayısal çıktılar karşılaştırıldı.
- **Git kimliği:** Depoya özel `Erdem Bayraktar <dev@example.com>`; kişisel e-posta uzak sunucuya gönderilmesin diye. Değiştirmek için `git config user.email`.
- **Ticari lisans metni** avukat incelemesinden geçmemiş bir taslaktır.

## Faz 2
- **Float32 yalnızca tek yerde:** Sliding paraboloid'in köşe tahmini ImageJ'nin tek duyarlık yuvarlamasına bağlı; yalnızca bu tahmin float32 ile taklit ediliyor, arka planın kendisi float64.
- **ImageJ'nin Moments hatası kopyalanmadı:** ImageJ 1.54p, tam 16-bit histogramda `i*i*i` çarpımını int32'de taşırıyor. Doğru değer döndürülüyor; test, farkın tam olarak bu taşma olduğunu gösteriyor.
- **Coloc 2 uyumu:** Pearson 1e-14, eşikler ±1 gri seviye (Coloc 2'nin kendi iki arama yöntemi de bu kadar ayrışıyor), tM1/tM2 1e-4. Referans, eklentinin genel API'si üzerinden kara kutu olarak alındı.
- **Watershed yeniden yazıldı:** scikit-image sürümü 512x512 görüntüde 19 sn sürdü ve kesim çizgileri farklıydı; ImageJ'nin seviye seviye yöntemi dizi işlemleriyle kuruldu, dört maskede piksel piksel aynı.
- **Rolling ball bant yöntemi, bant dışındaki gürültü tabanını da çıkarır:** Aksi halde zayıf bantlar %1,5 fazla çıkıyordu.
- **AI:** Anthropic için resmi SDK (`claude-opus-5-6`), OpenAI/Ollama için tek küçük HTTP yardımcı. Modele yalnızca istek metni ve kanal adları gidiyor; dosya adı, SHA ve piksel gitmiyor.
- **API anahtarı saklanmaz:** Yalnızca o istek için kullanılır ya da ortam değişkeninden okunur.
- **Lisans doğrulama:** Lemon Squeezy çevrimiçi; Paddle/PO/çevrimdışı kurulumlar için Ed25519 imzalı belirteç. Kaynaktan çalıştırınca her özellik açık (AGPL bunu zaten sağlıyor). *Lemon Squeezy v0.1.1 hazırlığında kaldırıldı, aşağıya bakın.*
- **İzin verilen lisanslar MIT/BSD/ISC/Apache + PSF ve HPND:** matplotlib, typing-extensions ve Pillow bu izin verici, copyleft olmayan lisansları kullanıyor. PyInstaller GPL'dir ama yalnızca derleme aracıdır ve üretilen pakete istisna tanır.

## Faz 3
- **`cargo check` çalıştırılmadı:** Makinede Rust yok. API adları Tauri kaynak kodundan, `tauri.conf.json` ise CLI ile gelen resmi JSON şemasından doğrulandı; ilk gerçek derleme CI'da olacak.
- **Ham piksel GPU'da:** Düzlemler 32-bit float doku olarak bir kez yükleniyor; kontrast/gamma/LUT yalnızca shader parametresi. 4096x4096x3 görüntüde ölçülen kare süresi 8,3 ms (120 Hz ekran, M4 Pro).
- **Yakınlaştırınca enterpolasyon yok:** Pikseller keskin kare; görüntüleyici var olmayan ara değer üretmez.
- **Şeritler eşit genişlikte:** ImageJ Gel Analyzer kuralı; bir şeridi genişletmek hepsini genişletir.
- **macOS menüsünde Geri Al/Yinele yok:** Yerel menü kısayolu, görüntü düzenleyicinin Cmd+Z'sini yutardı.
- **macOS 14+:** numpy/scipy'nin macOS wheel'leri bunu gerektiriyor.
- **Tarayıcı modunda dosya yolu elle yazılır:** Tarayıcı gerçek yol vermez; paketli uygulamada sistem penceresi açılır.
- **Arayüz dili İngilizce:** Site ile aynı; asistan Türkçe ve İngilizce istek anlar.

## Faz 4
- **Sitedeki her sayı motordan geliyor:** `scripts/make-site-data.py` üretir; ekran görüntüleri `tests/e2e/studio.mjs --screenshots` ile gerçek uygulamadan alınır.
- **Statik dışa aktarım:** Sunucu gerektirmez. Teklif formu `NEXT_PUBLIC_QUOTE_ENDPOINT` yoksa ziyaretçinin e-posta uygulamasını açar.
- **İndirme sayfası dürüst:** İlk sürüm yayımlanana kadar (`data/release.json`) bağlantıların çalışmadığını söyler; yayından sonra `scripts/publish-hashes.mjs` SHA-256 değerlerini yazar.
- **Port 3417:** 3000 ve 3100 bu makinede başka bir proje tarafından kullanılıyor.
- **Amerikan yazımı:** ImageJ terimleriyle (gray, normalized) tutarlı.

## Faz 5
- **Yayın, testler geçmeden derlenmez:** `release.yml` önce `ci.yml`'i çalıştırır; etiket `brand.config.json` sürümüyle aynı olmalı.
- **İmzalama isteğe bağlı:** Apple sırları tanımlı değilse kurulum dosyaları imzasız çıkar ve işletim sistemi uyarı gösterir.
- **LGPL/MPL istisnaları yalnızca derleme araçları için:** `audit-licenses.mjs` içinde gerekçeleriyle listeli.
- **İş akışları GitHub için:** Şu anki `origin` GitHub değil; oraya taşınana kadar çalışmazlar.

## Otsumet: ad değişikliği, cPanel paketi, ilk sürüm adayı
- **Ad:** Geçici "QuantStudio" adı her yerden kaldırıldı; tek kaynak `brand.config.json`. Bu dosyadaki eski kayıtlar tarihçe olarak duruyor.
- **`releasesBaseUrl` tek satır:** İndirme bağlantıları bu değerden kurulur; dosyalar başka yere taşınırsa yalnızca o satır değişir, ardından `make rebrand`.
- **`repoPublic: false`:** GitHub deposu özel olduğu için sitede kaynak kod bağlantısı gösterilmiyor. Depo açılınca `true` yapılmalı; `releases/latest/download` adresleri de ancak o zaman ziyaretçiye çalışır ve `-rc` sürümlerini hiçbir zaman göstermez.
- **GitHub erişimi HTTPS ile:** Bu makinede GitHub'a tanımlı SSH anahtarı yok. Uzak adres istenen `git@github.com:...` olarak duruyor; yalnızca bu depoya ait bir `insteadOf` kuralı ve `gh` kimlik yardımcısı üzerinden gidiyor. Anahtar üretilmedi, sisteme yazılmadı.
- **Git kimliği:** `hello@otsumet.com`; kişisel e-posta depolara gitmiyor.
- **Teklif formu sunucusuz:** Proforma tarayıcıda oluşur; yazdırma/PDF, hazır e-posta ve kopyalama. "Vergi faturası değildir" yazar; satıcının adresi ve vergi numarası bilinmediği için belgede yok.
- **`.htaccess` alan adı içermez:** Her yönlendirme tek adımda biter; `/.well-known/` AutoSSL yenilemesi için HTTP'de açık kalır. Yerel Apache 2.4'te zip açılarak sınandı; LiteSpeed'de sınanmadı.
- **Zip'i Node yazıyor:** `zip` komutu Windows'ta yok. *Sabit dosya tarihi v0.1.1 hazırlığında kaldırıldı, aşağıya bakın.*
- **Rust proje içinde:** `cargo` yalnızca `.toolchain/` altına kuruldu (git dışı), sistem yoluna dokunulmadı.
- **`backgroundThrottling: disabled`:** WebKit, görünmeyen pencereyi askıya alıyordu; ekran kilitliyken arayüz motora hiç bağlanamadı. Küçültülmüş pencerede toplu analiz de bu yüzden dururdu.
- **Windows'ta stdin yoklanır, okunmaz:** Bekleyen bir okuma, yüklenirken stdin'e bakan kitaplıkları kilitleyebilir.
- **Uygulama CI'da gerçekten açılıyor:** `scripts/smoke-app.mjs` derlenen uygulamayı başlatır ve arayüzün kendi motoruna ulaştığını bekler.
- **macOS paketi ad-hoc imzalı:** İmzasız uygulama Apple Silicon'da "hasarlı" görünür. Apple sertifikası gelene kadar Gatekeeper yine de uyarır.
- **Derleme testlerle yan yana, yayın ikisinden sonra:** Eski "önce test" kuralının yerine; hata daha erken görünür, testi geçmeyen etiket yine yayımlanmaz.
- **`-rcN` etiketleri ön sürümdür:** Uygulama sürümü `0.1.0` kalır, çünkü MSI sayısal olmayan sürüm eki kabul etmez.
- **`option-ext` (MPL-2.0) istisnası:** Tauri'nin kullanıcı klasörlerini bulmak için kullandığı küçük paket uygulamaya giriyor. MPL yalnızca kendi dosyalarını bağlar, dosya değiştirilmedi; ticari lisansı etkilemez. Diğer MPL paketleri yalnızca derlemede kullanılıyor.
- **Kurulumda lisans onay penceresi yok:** AGPL madde 9, programı çalıştırmak için kabul istemez; DMG'deki "Agree" penceresi toplu kurulumu da engelliyordu. Metin uygulamanın içinde `LICENSE.txt` olarak geliyor.

## Üçüncü parti lisans metinleri
- **Tek dosya, derlemede üretilir:** `THIRD-PARTY-LICENSES.txt`, `tauri build` sırasında o sistemin paketine gerçekten girenlerden toplanır (PyInstaller listesi, Vite raporu, `cargo tree`); depoya konmaz, çünkü sistemden sisteme değişir. Ayarlar penceresinden açılır.
- **Metni olmayan paket derlemeyi durdurur:** `make test` aynı denetimi üç sistemin bağımlılıkları için yapar. Yayımlanan pakette metin yoksa projenin deposundan alınıp `scripts/licenses/` altına kondu (objc2, alloc-stdlib, webview2-com, WebView2 yükleyicisi, Python'un içindeki kitaplıklar).
- **`pydantic_core` ve `jiter` içindeki Rust paketleri de listede:** Tekerlekler metinleri taşımıyor; içerik listesi (SBOM) okunup metinler crates.io'dan alınıyor. Rust standart kitaplığının alt paketlerinde sürüm bilinmediği için en yeni sürümün metni kullanılır.
- **`certifi` (MPL-2.0) çıkarıldı:** rc2'nin macOS motorlarına, kilit dosyamızda olmadığı hâlde derleyen bilgisayarın Python'undan girmişti. Sürümler artık `.venv` içinde derleniyor ve kilitte olmayan paket derlemeyi durduruyor. Sertifikalar zaten işletim sisteminden alınıyor (`truststore`).
- **`setuptools`, `pytest` ve `pygments` motordan çıkarıldı:** Kullanılmıyorlardı; motor yaklaşık 4 MB küçüldü.
- **GCC çalışma zamanı kabul edildi:** Windows'ta NumPy ve SciPy'nin OpenBLAS'ı içinde GPL-3.0 + GCC Runtime Library Exception ile geliyor. İstisna, dağıtıma koşul getirmez; ticari lisans metni bunu, `option-ext`'i ve PyInstaller önyükleyicisini adıyla söylüyor.
- **Windows kurulumu CI'da gerçekten yapılıyor:** `.exe` sessizce kurulur, `.msi` açılır, iki dosya aranır ve kurulan uygulama başlatılır.

## v0.1.0: herkese açık ilk sürüm
- **Depo açılmadan önce tarandı:** Tüm dallar ve etiketlerdeki her dosya sürümü, commit iletileri, görüntü üst verileri ve Actions günlükleri. Tek eşleşme testteki uydurma `sk-secret-123`; gerçek sır yok.
- **`v0.1.0-rc2` sürümü taslağa çekildi:** Kurulum dosyalarında üçüncü parti lisans metinleri yok ve macOS motorunda `certifi` var; herkese dağıtılmamalı. Etiketi duruyor. `rc3` ön sürüm olarak açık.
- **İndirme adresleri `latest` değil sürüme bağlı:** Dosya adları sürüm numarası taşıdığı için `releases/latest/download/...`, bir sonraki sürüm çıktığı anda sitede 404 verirdi. `releasesBaseUrl` içindeki `{version}` bunun içindir.
- **Site `release.json` sürümünü sunar, `brand.config.json` sürümünü değil:** Yeni sürüm hazırlanırken site eskisini doğru özetlerle vermeyi sürdürür; `publish-hashes.mjs` çalışınca yenisine geçer. "Yayımlanmadı" kilidi bu yüzden gereksizleşti ve kaldırıldı.
- **Yazma yetkisi yalnızca yayın işinde:** Depo herkese açık olduğundan derleme ve test işleri salt okunur belirteçle çalışır.
- **Çevrimdışı lisans anahtarı v0.1.0'da yok:** `licensing.py` içindeki `PUBLIC_KEY` boş; `issue-license.mjs` ile imzalanan lisansları bu sürüm kabul etmez. Özel anahtarı satıcının üretip saklaması gerekir; ortak anahtar sonraki sürüme eklenmeli.

## v0.1.1 hazırlığı: canlı site hatası ve lisanslama
- **Canlı sitedeki `text/html` hatasının nedeni sabit dosya tarihiydi:** Paketleyici her dosyaya 2026-01-01 yazıyordu. LiteSpeed, sıkıştırılmış kopyasını dosyanın tarihi değişene kadar kullanır; yeni zip açılınca tarih değişmediği için tarayıcılara eski HTML'in gzip/brotli kopyası gitti (67 dosyanın 17'si). O HTML'in istediği CSS ve JS artık yoktu, yerine `404.html` döndü ve `nosniff` bunu engelledi. `curl` sıkıştırma istemediği için hatayı göstermez.
- **Zip gerçek derleme zamanını taşır:** Hem yerel saat hem UTC alanı yazılır; sunucunun saat dilimi sonucu değiştirmez. Aynı girdinin aynı dosyayı vermesinden vazgeçildi.
- **`FileETag MTime Size` kaldırıldı:** ETag'i boyut ve tarihe indiriyordu; aynı boyuttaki iki farklı `index.html` (194714 bayt) aynı ETag'i almıştı.
- **`-f`/`-d` kuralı yönlendirmelerin altında:** Her sayfa diskte bir klasör; kural en üstte olsaydı `http://` ve `www.` hiç yönlenmezdi. `/_next/` ise gerçekten en üstte ve hiçbir kurala girmez.
- **Bir yıllık önbellek dosya adına bağlı, klasöre değil:** Böylece eksik bir dosyanın 404 yanıtı asla bir yıl saklanmaz. Paketleyici, kuralın tam olarak `_next/static/` dosyalarına uyduğunu ve sayfaların istediği her dosyanın pakette olduğunu denetler.
- **`make check-live`:** Canlı siteyi zip ile düz, gzip ve brotli olarak bayt bayt karşılaştırır.
- **Lemon Squeezy kaldırıldı:** Mağaza denetimi yoktu; başka bir satıcının geçerli anahtarı Pro/Lab'ı açabiliyordu. Tek etkin kaynak imzalı lisans (`offline-signed`).
- **Mağaza eklemek `StoreProvider` ister:** Kuruluş ve ürün kimliği olmadan nesne kurulamaz ve karşılaştırma alt sınıfta atlanamaz. Polar veya Creem kodu yazılmadı; hesap açılmadan gerçek yanıtlarla denenemez.
- **Resmî derlemedeki iki arka kapı da kapandı:** `ENGINE_DEV=1` her özelliği açıyor, `LICENSE_PUBLIC_KEY` başka bir ortak anahtar tanımlıyordu. Duman testi artık `--self-test` ile dışa aktarmayı dener ve lisanssız motorun ücretli biçimleri reddettiğini doğrular.
- **Kaydedilen "plan" bilgisine güvenilmez:** `license.json` lisansın kendisini tutar, her kullanımda yeniden doğrulanır.
- **Base64 katı çözülür:** Son karakterin boş bitleri yüzünden değiştirilmiş bir lisans geçerli sayılabiliyordu; test her konumu tek tek değiştirir.
- **Bitiş tarihi son geçerli gündür:** Kullanıcının bilgisayarındaki takvime göre.
- **Anahtar yedeği satıcının işi:** Özel anahtar `~/.config/otsumet/license-signing.key`; kaybolursa bu sürümlere yeni lisans verilemez, sızarsa ortak anahtar yeni bir sürümle değiştirilmeli.
- **`v0.1.1` iki koşuldan sonra etiketlendi:** Canlı site `make check-live` ile doğrulandı ve özel anahtar yedeklendi. Etiket önce GitHub'a, üç platform yeşil olunca `origin`'e gider.
- **`v0.1.0` sürümü taslağa çekildi:** Lemon Squeezy açığını taşıyor ve imzalı lisansları kabul etmiyor. Etiketi duruyor; indirme adresleri artık 404 verir, site zaten v0.1.1'i sunuyor.
- **Herkese açık tek sürüm `v0.1.1`:** `v0.1.0-rc3` de aynı gerekçeyle taslağa çekildi; `rc2` zaten taslaktı. Etiketlerin hepsi duruyor.
