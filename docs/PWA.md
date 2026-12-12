# Scor3 PWA işletim notları

## Kurulum ve bağlantı

Next.js Pages Router sayfaları ortak Layout üzerinden üretimde, güvenli üst pencerede /sw.js kaydeder. Kapsam köktür. Bildirim paneli aynı kaydı kullanır. Otomatik kayıt bildirim izni istemez. Yerel geliştirmede üretim testi için ayrı bir port veya tarayıcı profili kullanın.

Manifest kimliği ve açılış adresi / olarak sabit kalır. İkonların kaynağı public/brand ve scripts/generate-brand-images.mjs dosyalarıdır. Manifest CDN'de bir gün taze, bir gün daha eski kopya olarak sunulabilir.

Ana sayfa, bugün, maç ve profil içeriklerinin altında, sponsor alanından önce tarayıcının verdiği kurulum seçeneği veya iOS rehberi görünür. Kapatma ve yerel istemi reddetme 30 gün boyunca aynı tarayıcıda saklanır. Depolama kapalıysa tercih sayfa ömrüyle sınırlıdır. Tarayıcı ve kurulu uygulama ayrı depolama kullanabilir.

Worker yalnız izin verilen herkese açık tam sayfa GET gezinmelerinde ağı kullanır. HTTP hataları dahil sunucu yanıtını aynen döndürür. Ağ hatasında bağımsız, skorsuz, saklanmayan bir 503 yanıtı üretir. Bu belgede uygulama kodu çalışmadığından dil tarayıcıdan seçilir. Diğer yollar tarayıcıya bırakılır. Hiçbir yanıt Cache Storage'a yazılmaz. Next ISR, CDN ve React Query kendi kurallarıyla çalışır.

Açık sayfada çevrimdışı uyarısı tarayıcının bağlantı sinyaline dayanır. Bağlantı geri geldiğinde sayfa yenilenene kadar güncellik uyarısı sürer. Bu sinyal skor sağlayıcısının erişilebilirliğini ölçmez.

## Güncelleme ve geri alma

1. Aynı /sw.js adresinde içeriği değiştirin. HTTPS üzerinden 200, JavaScript içerik türü ve yeniden doğrulama başlığını kontrol edin. Kayıt updateViaCache değerini none olarak kullanır.
2. Normal güncellemede yeni sürüm mevcut sekmeler kapanana kadar bekler. Zorla yeniden yükleme yoktur. Etkinleşince yalnız eski scor3-offline-v1 girdisini siler ve kapsam içindeki istemcileri devralır. Tüm sekmeleri ve kurulu uygulamayı kapatıp açarak geçişi sınayın.
3. Sorunda aynı adrese son doğrulanmış güvenli worker içeriğini yeniden yayınlayın. Bu sürümden önceki tüm önbellekleri silen worker'a dönmeyin. İlk sürümde acil geri alma için fetch dinleyicisini çıkarıp push ve notificationclick işleyicilerini koruyun. Acil geçiş gerekiyorsa yalnız bu ağ isteklerine müdahale etmeyen sürümde install sırasında skipWaiting kullanın. Dosyayı silmek mevcut kayıtları kaldırmaz.
4. DevTools Application bölümünde Update ile güncellemeyi tetikleyin. Bekleyen ve aktif worker'ı, bildirim aboneliğini ve ilgisiz önbelleklerin korunduğunu kontrol edin. Tam geri alma için uygulama kodunu da önceki sürüme döndürürken güvenli /sw.js dosyasını koruyun.

## Cihaz kontrol listesi

- Android Chrome ve masaüstü Chromium üzerinde temiz profilde manifest, yükleme, reddetme, tekrar açılış ve standalone modda önerinin kaybolmasını kontrol edin.
- iPhone ve iPad Safari'de Paylaş → Ana Ekrana Ekle → Ekle yolunu izleyin. Simgeyi, dikey ve yatay yönlerde çentik ile alt menü boşluklarını, Türkçe ve İngilizce rehberi kontrol edin.
- Açık maçta uçak moduna geçin. Güncellik uyarısını ve yeniden açılışta skorsuz ekranı kontrol edin. Bağlantı gelince yenileyin.
- Oturum, ödeme, analiz, maç ve Next veri isteklerinin Cache Storage'a yazılmadığını ve çevrimdışı belgeyle yanıtlanmadığını doğrulayın.
