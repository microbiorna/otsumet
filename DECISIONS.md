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
- **Lisans doğrulama:** Lemon Squeezy çevrimiçi; Paddle/PO/çevrimdışı kurulumlar için Ed25519 imzalı belirteç. Kaynaktan çalıştırınca her özellik açık (AGPL bunu zaten sağlıyor).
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
