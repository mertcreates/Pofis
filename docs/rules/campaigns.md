# Bize Özel avantajlar

Ana ekrandaki **Bize Özel** menü girişi yalnız açık oturumda ve demoda görünür. İstemci, menü düğmesine ilk kez tıklanana kadar kampanya bileşenini oluşturmaz ve `GET /api/campaigns` isteği göndermez; açılışta yükleme iskeleti gösterilir ve sonraki sekme geçişlerinde oturum içindeki sonuç korunur. İstanbul takviminde gün değiştiğinde (`today`) veya başlık çubuğundaki **Yenile** düğmesine basıldığında veri arka planda yenilenir; arka plan yenileme hatasında mevcut liste korunup satır içi uyarı gösterilir.

## Kaynak, ayrıştırma ve önbellek

[Sunucu adaptörü](../../src/server/campaigns.ts), TRT kurumsal kampanya kaynağından (`https://kurumsal.trt.net.tr/api/campaign`) veriyi alır, [İstanbul takvimine](calendar.md) göre o gün geçerli (`startDate <= bugün <= endDate`) ve `is_active: true` olan kayıtları [ayrıştırıcıyla](../../src/lib/campaigns/parser.ts) temizler, aynı güne gelen eşzamanlı istekleri tek çağrıda birleştirir ve sonucu bir saat süreç belleğinde önbellekler. Gün değiştiğinde önbellek yenilenir; kaynak hatası veya bozuk yanıt önbelleğe alınmaz.

- **Başlık ve metin temizliği:** Kaynak HTML içindeki `<style>`, `<script>`, sabit renk/font stilleri ve görünmez sıfır genişlikli boşluklar sunucuda temizlenir; tekrarlı `"…'den Bize Özel İndirim"` ekleri ayıklanıp marka adı öne alınır.
- **Oran ve indirim kodu ayrıştırma:** Açıklamadaki indirim oranları, TL tutarları, `İndirim Kodu` / `Kupon Kodu` değerleri (`https://` linkleri gibi sahte eşleşmeler elenerek), yararlanan kapsamı, kullanım koşulu, telefon numaraları ve adres bilgileri çıkarılır.
- **Ek dosyalar ve görseller:** `image_url`, `logo_url` ve PDF eklerinin nesne depolama adresleri presigned imza gerektirdiğinden kırık görsel veya indirme bağlantısı gösterilmez; kartlar tipografiktir, oran yalnızca ek belgedeyse kartta **Özel tarife** görünür ve ek belgeler kurum portalındaki kampanya sayfasına (`https://kurumsal.trt.net.tr/bize-ozel/<rewrite>`) yönlendirilir.
- **Sıralama, filtreleme, yerel favoriler ve yeni rozeti:** Öne çıkan (`featured: true`) kampanyalar başta olmak üzere marka adına göre Türkçe varsayılan sıra korunur; [biçimlendirme modülü](../../src/lib/campaigns/formatting.ts) arama, kategori, şehir, **Sadece kodlular**, **Favoriler** ve **Yakında bitenler** (`ending-soon`) sıralamasını yönetir. Favoriler [yerel favori deposunda](../../src/data/campaign-favorites.ts) `pofis:campaign-favorites:v1` (demo modunda `demo:` önekiyle), görülen kampanyalar ise [yeni avantaj deposunda](../../src/data/campaign-seen.ts) `pofis:campaign-seen:v1` anahtarında tutulur; ilk ziyarette sessizce kaydedilir ve sonraki yenilemelerde yeni eklenen kampanyalarda **Yeni** rozeti ile sol menüde sayı gösterilir. Sayfa görünürken `/` tuşu arama kutusuna odaklanır.

## API ve oturum sınırı

[API rotası](../../src/app/api/campaigns/route.ts), isteğin başında ve kaynak çağrısı tamamlandığında açık oturumu doğrular. İstek sırasında süresi dolan veya iptal edilen oturum `SESSION_EXPIRED` / `401` alır; kaynak hatasıyla aynı anda gerçekleşen iptalde de oturum sonucu önceliklidir. Yanıt `Cache-Control: no-store` taşır; istemci doğrulayıcı [readCampaignsApiResponse](../../src/lib/campaigns/response.ts) şemayı denetler.

[Veri kancası](../../src/data/use-campaigns.ts) (`useCampaigns`) yalnız etkinleştirildiğinde yükleme başlatır, gün değişimini izler ve [demo kampanya adaptörüyle](../../src/demo/campaigns.ts) çalışır. Arayüz tarafı [CampaignsPage](../../src/components/campaigns/campaigns-page.tsx) ve [CampaignDetailModal](../../src/components/campaigns/campaign-detail-modal.tsx) bileşenlerindedir.

## Dış bağlantılar

Kampanya detay modalındaki firma web siteleri ve kurumsal portal bağlantıları `target="_blank" rel="noopener noreferrer"` ile açılır; Electron masaüstü uygulamasında [dış bağlantı işleyicisi](../../electron/external-links.cjs) yalnız kimlik bilgisiz, varsayılan portlu ve herkese açık `https://` adreslerini sistem tarayıcısına aktarır.

```powershell
bun test src/lib/campaigns src/server/campaigns.test.ts src/server/campaigns-route.test.ts src/components/campaigns/campaigns.test.tsx src/data/campaign-favorites.test.ts
bun run typecheck
```
