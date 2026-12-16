# Mesai bildirimleri

[Kural haritası](README.md) · [Mesai planı](work-plan.md) · [Masaüstü](../desktop.md)

## Sahipler

- [notifications.ts](../../src/domain/rules/notifications.ts) bildirim türlerini, varsayılan kapalı tercihleri, ön süreyi, geçerlilik aralığını ve tekrar deneme sınırını yönetir.
- [notification-report.ts](../../src/desktop/notification-report.ts), raporu mevcut geçiş/rapor/plan sahipleriyle değerlendirir. Güvenilir açık giriş ve güncel İstanbul günü için çalışma planındaki çıkış hedefini kullanır.
- Hatırlatma saati raporun `exitGoalSeconds` alanından gelir. Haftalık toplamda gösterilen [açığı bugün kapatma saati](work-plan.md#açığı-bugün-kapatma-saati), kullanıcıya ek bir çıkış önizlemesi sunar.
- [notification-runtime.ts](../../src/desktop/notification-runtime.ts) Electron ana sürecinde zamanlamayı, oturum yaşamını ve kanal başına gönderim kaydını yönetir.
- [install-notifications.ts](../../src/desktop/install-notifications.ts) sınırlı IPC, native bildirim, yerel sunucu erişimi ve güvenli saklama adaptörlerini bağlar.
- [telegram.ts](../../src/desktop/telegram.ts) kullanıcının botunu ve kişisel sohbetini doğrular; mesajları ve isteğe bağlı komut güncellemelerini Telegram Bot API ile okur/gönderir. [telegram-commands.ts](../../src/desktop/telegram-commands.ts) `/durum`, `/hafta`, `/yemek` ve `/yardim` komut yanıtlarını üretir.
- [telegram-input.ts](../../src/lib/telegram-input.ts) token ve kişisel sohbet kimliği biçiminin sahibidir. Manuel formun `pattern` değeri, keşfedilen sohbetlerin süzülmesi ve bağlantı girdisi aynı kimlik kuralını kullanır. Sohbet keşfi tokenı bağımsız doğrular.
- [ui-text.js](../../src/lib/ui-text.js) gönderilen bildirimlerin başlık/gövdelerini `notificationMessages`, komut yanıtlarını `telegramCommandReplies`, ayar ekranını `notifications`, Telegram kurulumunu `telegramSetup`, hata metinlerini `notificationErrors` ve `telegramErrors` altında tutar. Kural ve sağlayıcılar bu metinleri kullanır; zamanlama ve gönderim kararları kendi sahiplerinde kalır.

## Koşullar ve zamanlama

Her bildirim türü (**Sabah özeti**, **Hedef çıkışa yaklaşınca**, **Hedef çıkış saatinde**, **Açığı kapatma saatinde**, **Haftalık hedef tamamlanınca**, **Günün yemek menüsü**) için masaüstü ve Telegram ayrı ayrı açılır. Varsayılanların tamamı kapalıdır; eski v1 hesap kayıtlarında bulunmayan `catchUpReached`, `weeklyReached`, `dailyMeal`, `morningBriefing`, `mealTime`, `mealCity` ve `telegramCommands` alanları da varsayılan değerleriyle (`false` / `11:30` / `"istanbul"`) okunur. Hatırlatma ön süresi 1–120 dakika, başlangıç değeri 10 dakikadır. Deneme gönderimi kullanıcının ilgili düğmeye basmasıyla yapılır.

- **Sabah özeti (`morningBriefing`):** günün ilk güvenilir giriş kaydı (`firstEntry`) açılıştan veya tercihlerin son kaydedilmesinden sonra alındıysa, ilk giriş anından başlayarak `NOTIFICATION_POLICY.briefingWindowMs` (2 saat; en geç günlük hedef çıkış anı `at`) boyunca ilk giriş saatini, hedef çıkış saatini, farklı dakikadaysa açık kapatma saatini ve varsa ikinci satırda `Öğle:` önekiyle ana yemeklerle vejetaryen seçeneği (`mealCity` seçimine göre) tek mesajda gönderir (`YYYY-MM-DD:morning-briefing`). Yemek menüsü boşsa veya geçici olarak alınamazsa brifing yemek satırı olmadan yine gönderilir; açılış öncesi mevcut giriş için geriye dönük gönderim yapılmaz.

- **Açığı kapatma bildirimi (`catchUpReached`):** önceki günlerden kalan pozitif açık aynı İstanbul takvim günü içinde 16 saatlik günlük plana sığıyor (`remainingSeconds === 0`), çıkış henüz kaydedilmemiş ve `catchUpAt > at` ise üretilir. Açığı kapatma hedefi için ayrı yaklaşma (`approaching`) bildirimi üretilmez. Aynı kanalda hem çıkış hedefi hem açığı kapatma bildirimi açıkken `catchUpAt - at < 60 sn` veya saat dakikaları aynı (`isCatchUpNearTarget`) olursa iki olay `YYYY-MM-DD:reached` anahtarında **Hedef çıkış ve açık tamamlandı** tek birleşik bildirimi olarak gönderilir. Çıkış hedefi bildirimi kapalıyken açığı kapatma her koşulda kendi bildirimiyle (`YYYY-MM-DD:catch-up-reached`) gider.
- **Haftalık hedef bildirimi (`weeklyReached`):** önceki günlerde belirsiz kayıt yoksa, haftalık hedeften (`resolveStoredTarget`) kalan süre pozitif ve günlük 16 saat sınırı içindeyse, bugünün açık girişinden `weeklyAt` hesaplanır ve `YYYY-MM-DD:weekly-reached` anahtarıyla gönderilir. Günlük çıkış hedefiyle aynı dakikada veya 1 dakikadan yakınsa ve aynı kanalda `reached` da açıksa tek birleşik **Günlük ve haftalık hedefin tamamlandı** bildirimi üretilir; açığı kapatma saatiyle (`catchUpReached`) çakışırsa çift bildirim yerine yalnız haftalık hedef bildirimi gider. Haftalık hedef önceki günlerde zaten dolduysa bildirim üretilmez.
- **Günün yemek menüsü (`dailyMeal`):** açık PDKS girişi şartı aranmadan, kullanıcının seçtiği `HH:MM` saatinde (varsayılan `11:30`, hazır seçenekler `11:00–12:30` veya serbest saat) ve şehir tercihinde (`mealCity`, varsayılan `"istanbul"`) bir dakikalık pencere içinde bugünün menü özetini gönderir (`YYYY-MM-DD:daily-meal`): masaüstü kanalında ana yemek, vejetaryen seçenek, çorba ve yan yemekten oluşan derli toplu üç satırlı özet (`formatMealNotification`), Telegram kanalında tam etiketli menü (`formatMealText`) gönderilir. `mealCity` değişikliği yemek önbelleğini temizler; aynı güne ait kabul edilmiş mesai bildirim teslimatlarını sıfırlamaz. O gün için menü yoksa veya kaynak geçici olarak alınamazsa bildirim gönderilmez ve aynı gün için kalıcı kabul kaydı yazılmaz.
- **Telegram’dan hızlı sorgu (`telegramCommands`):** varsayılan kapalıdır; kullanıcı Telegram bağlıyken açtığında ana süreç yalnız doğrulanmış kişisel sohbet kimliğinden (`chat.type === "private"` ve `chat.id === credentials.chatId`) gelen `/durum`, `/hafta`, `/yemek` ve `/yardim` komutlarına yanıt verir (`/yemek` geçerli `mealCity` tercihini kullanır). İlk yoklamada beklemesiz taramayla (`offset: -1`, `timeout: 0`) birikmiş eski mesajlar işlenmeden offset ilerletilir; sonraki yoklamalarda 25 saniyelik long-polling (`timeout: 25`), geçici hatalarda 30 saniyeden 5 dakikaya kadar üstel geri çekilme uygulanır; başka sohbet ve grup mesajları yok sayılır.
- Canlı tahmin eşiğe ulaşsa bile (`estimate === "closed"`) henüz PDKS çıkış kaydı gelmediyse `catchUpAt` hedefi korunur; gerçek çıkış kaydı veya gün değişimi tetiklenmemiş bildirimi durdurur.

Ön süre sınırları ve başlangıç değeri `NOTIFICATION_POLICY` sahibindedir. Doğrulayıcı, formun min/max değerleri ve hata metinleri bu değerleri kullanır; hazır seçenekler bu aralığa göre süzülür. Bildirim saatinin gösterimi ortak [takvimin](calendar.md) saat dilimini kullanır.

Güncel haftanın raporu açılışta ve 30 dakikada bir ana süreçten yenilenir. Görünen geçmiş hafta bu işi değiştirmez ve geçmiş haftaya geçişlerde arka plan bildirimi yenilemesi tetiklenmez. Başarılı güncel hafta yenilemesi raporun `fetchedAt` bilgisiyle (`minFetchedAt`) arka plan yenilemesi ister; bildirim çalışma zamanı zaten hatasız ve en az o kadar taze aktif hafta raporu tutuyorsa yinelenen `/api/report` isteğini atlar, eşzamanlı `sync()` sırasında gelen veya kesilen yenilemeleri ise eşitleme başarıyla tamamlanınca yürütür. Ekran planı ve oturum bağlayıcısını ana sürece aktarır; plan değişikliğinde hedef yeniden hesaplanır ve oturum değişmeden geçerli hafta raporu zaten eldeyse gereksiz rapor isteği tekrarlanmaz. Canlı Electron oturumunda plan ve rapor güncel oturumla eşleşir. Plan hazır değilse hedef temizlenir. Paketli senaryo örnek oturumla çalışır.

Eşzamanlı plan senkronizasyonlarında son istek geçerlidir; geciken yanıtlar yeni oturumu değiştirmez. Aynı oturumun yeni planı doğrulanana kadar hedef temizlenir ve bildirim bekler. Geçici oturum okuma hatasında son plan yeniden denenir. Gönderim kaydı sürerken başlayan eşitlemede de bu sıra uygulanır.

Son başarılı raporda güvenilir açık giriş varsa geçici ağ/yenileme hatası bildirimleri durdurmaz. Görünümün eski rapor nedeniyle canlı tahmini durdurması kendi sözleşmesini korur; bildirimler son bilinen giriş ve güncel planla sürer. Yeni raporda çıkış, belirsiz hedef veya kapalı gün bulunursa mesai bildirimi üretilmez. Önceki günün açık girişi bugüne taşınmaz.

Ana süreç 15 saniyede bir zamanı değerlendirir. Ön bildirim hedefin seçilen dakika öncesinde, tamamlanma bildirimi hedef anında oluşur. Bir dakikalık geçerlilik aralığı küçük işlem gecikmelerini karşılar. Ön bildirim hedef anında sona erer. Açılıştan veya tercihlerin kaydedilmesinden önceki eşikler gönderilmez. Uyku dönüşünde rapor yenilemesi başlatılır ve uyanmadan önceki eşikler atlanır. Süren veya başarısız yenilemede aynı günün son bilinen açık girişiyle sonraki eşikler değerlendirilmeye devam eder.

Masaüstünde bir dakikalık oturum heartbeat'ini ana süreç gönderir. İlk oturum okumasındaki geçici ağ hatası 30 saniye arayla yeniden denenir; çıkış bu bekleyen işi iptal eder.

## Gönderim ve hesap ayrımı

Sunucu, [ortak hesap anahtarından](account-identity.md) bildirimlere özgü SHA-256 hesap kimliğini ve sabit oturum bitiş anını üretir. Kaynak anahtar ve PDKS çerezleri renderer'a verilmez. Hesap değişimi, başarılı çıkış, doğrulanmış oturum bitişi ve [oturum TTL'inin](session-policy.md) dolması ilgili arka plan işini durdurur. Giriş/çıkış işlemi sırasında gönderimler askıya alınır; başarısız çıkışta mevcut oturum yeniden bağlanır.

Kalıcı tekrar anahtarı hesap + İstanbul tarihi + bildirim türü + kanaldır. Ön süre veya tür/kanal tercihleri değiştirilip başarıyla kaydedilirse ilgili hesabın bugünkü bütün gönderim kayıtları sıfırlanır; sonraki uygun eşikte açık kanallara yeniden gönderilebilir. Aynı tercihleri tekrar kaydetmek kayıtları ve eşik uygunluğunu değiştirmez. Tercih değişmeden yalnız çıkış hedefinin değişmesi aynı gün aynı tür/kanalda ikinci gönderim oluşturmaz. Önceki günlerin kayıtları korunur; gönderim sırasında son yedi gün dışındaki kayıtlar temizlenir. Gönderim öncesi `pending` diske yazılır; kayıt yazılamıyorsa mesaj gönderilmez. Kayıt hatası Bildirimler'de gösterilir, başarılı hesap kaydında temizlenir ve raporun tazeliğini değiştirmez. Sağlayıcı kabulü `accepted` olur; bu durum okunma kanıtı değildir.

Tercihler, gönderim kayıtları ve tercih sürümü tek hesap kaydında yazılır; eski kayıtlarda sürüm sıfırdır. Tercih değişirken devam eden gönderim tamamlanabilir. Sonuç yazılırken hesap ve tercih sürümü kontrol edilir: sürüm aynıysa sonuç ait olduğu hesaba kaydedilir; hesap etkinse çalışma durumuna da işlenir ve kesin ret uygun zamanda yeniden denenebilir. Sürüm değişmişse sıfırlanan kayıt korunur ve diğer kanal için sonraki uygun eşik beklenir. Kaydetme hatasında mevcut tercihler ve kayıtlar korunur. Hesap değiştiğinde önceki hesabın kayıt hatası yeni oturumun durumunu etkilemez; beklenmeyen hata loglanır.

Telegram hız sınırında geçerli sağlayıcı bekleme süresiyle en fazla üç deneme yapılır; her denemede bildirim geçerliliği kontrol edilir. Bekleme değeri geçersiz veya güvenle hesaplanamayacak kadar büyükse bu gönderimin otomatik denemeleri durur ve hesap kaydı okunabilir kalır. Ağ zaman aşımı, okunamayan yanıt veya gönderim sırasında uygulamanın kapanması `unknown` olarak kaydedilir; bu durumda otomatik deneme durur. Diğer kesin retler ilgili kanalda gösterilir; diğer kanal kendi işlemini sürdürür.

## Telegram ve yerel saklama

Kullanıcı BotFather ile kendi botunu oluşturur ve bot sohbetinde Başlat'ı seçer. Pofis token üzerinden botu ve seçilen kişisel sohbeti doğrular. Sohbet bulma yalnız `getUpdates` okuması yapar; offset ile güncellemeleri tüketmez veya webhook ayarını değiştirmez. Mevcut webhook kullanan botta kullanıcı sayısal kişisel sohbet kimliğini elle girebilir.

Ortak [TelegramSetup](../../src/components/notifications/telegram-setup.tsx) modalı önce token ve “Sohbeti bul” eylemini gösterir. Bulunan kişisel sohbetler aynı modalda açılır; tek sonuç seçili gelir, bağlantı “Bağla” onayıyla kurulur. Sohbet kimliği elle giriş seçeneğiyle açılır. Token değiştiğinde önceki sohbet sonuçları ve seçim temizlenir. Arama ve bağlantı hataları modal içinde gösterilir; modal kapatıldığında token ve geçici form durumu temizlenir. Demo ve Electron bu akışı aynı bileşenden kullanır.

Bot tokenı ve sohbet bağlantısı Electron 43 asenkron `safeStorage` API'siyle şifrelenir; şifreli değer profilin `notifications/<hesap>.json` dosyasında saklanır. Güvenli saklama kullanılamıyorsa bağlantı kaydedilmez. Linux arka uç kontrolünü [güvenli saklama adaptörü](../../src/desktop/secure-storage.ts) hatırlama kaydıyla paylaşır; Ubuntu GNOME anahtarlığı gerekir. Token durum yanıtına veya loglara eklenmez. Bağlantı kaldırılınca şifreli kayıt silinir. Tercihler ve kanal sonuçları aynı hesap dosyasındadır; bozuk kayıt korunur ve hata gösterilir. JSON yazıları sıralıdır; geçici dosya atomik yeniden adlandırılır. Elektrik kesintisine karşı fsync garantisi verilmez.

macOS durum yanıtındaki güvenli saklama alanı Keychain desteğini belirtir; [güvenli saklama adaptörü](../../src/desktop/secure-storage.ts) açılış, gezinme ve duraklatma sırasında senkron Keychain sorgusu yapmaz. Keychain erişimi Telegram bağlantısını şifreleme veya mevcut bağlantıyı çözme sırasında yapılır; erişim reddedilirse açık token kaydedilmez.

Gönderilen içerik bildirim başlığı ve hesaplanan çıkış saatini anlatan kısa metindir. Telegram'a PDKS kullanıcı adı, parola, kaynak çerezi veya raporun tamamı gönderilmez.

## Sunum ve uygulama kimliği

İşlem geri bildirimi kendi eyleminin yanında gösterilir: tercih kaydı kaydetme satırında, masaüstü ve Telegram deneme/bağlantı sonuçları ilgili kanal satırında yer alır. Başarı mesajları beş saniye sonra kaybolur; hatalar yeniden denemeye kadar kalır. Arka plan gönderim hataları da kendi kanalında görünür. İşlem sürerken ilgili eylem bekleme metni gösterir. Sonuçlar kalıcı canlı durum alanlarıyla duyurulur; kurulum hataları Telegram modalında kalır. Bağlantı/oturum hataları sayfanın üstünde gösterilir.

Bildirimler yan menüden açılır. İlk durum okunurken yeni bir durum gelirse ekran onu kullanır. Kanal tercihleri, ön süre, yemek saati ve yemek şehri (`#notification-meal-city`) açık kaydetme eylemiyle uygulanır ve yemek şehri seçimi Yemek menüsü modalı ile Pofi Mini arasında eşitlenir; Mesaim'e dönüp yeniden açıldığında kaydedilmemiş seçimler korunur. Ön süre 5 / 10 / 15 / 30 dakika veya 1–120 aralığında özel değerdir. Her hatırlatma satırındaki satır içi **Örnek** açıcısı (`Masaüstü | Telegram` geçişiyle) doğrudan `ui.notificationMessages` ve `ui.telegramCommandReplies` biçimleyicilerini kullanarak o satırın örnek başlık ve gövdesini seçilen ön süre/saatle yerinde önizler. Telegram kurulumu Bildirim kanalları bölümünden açılır. Bağlı olmayan kanalın kapalı tercihi açılamaz; daha önce açık kaydedilmiş tercih kapatılabilir. Yerleşim, switch ve popover kararları [DESIGN](../../DESIGN.md#bildirim-kontrolleri) sahibindedir.

Masaüstü, web ve `/demo` aynı [NotificationSettings](../../src/components/notifications/settings.tsx) bileşenini kullanır. Normal web oturumunda ekran salt okunurdur ve masaüstü gereksinimini gösterir. [Demo bildirimleri](../demo.md#mesai-bildirimi-ayarları) aynı akışı örnek sonuçlarla sunar; gerçek zamanlayıcı Electron ana sürecindedir.

Native bildirimin işletim sistemi kaynak adı **Pofis** olur. Windows ve Linux'ta içerik ikonu `public/pofi/pofi-mark-256.png` olur. Windows paketleyicisi EXE ikonuyla birlikte `ProductName`, `FileDescription`, `InternalName` ve `OriginalFilename` alanlarını Pofis olarak işler; Electron'un bildirim kısayolu adı EXE `ProductName` alanından gelir. Süreç ve Başlat menüsü kısayolu aynı `app.pofis.client` kimliğini kullanır. macOS uygulama adı ve ikonu bundle metadata'sından gelir; aynı görselin iki kez görünmemesi için bildirime ayrıca içerik ikonu eklenmez. Native bildirime tıklama çalışan Pofis penceresini açar.

| Durum | Başlık | Gövde örneği |
| --- | --- | --- |
| Hedefe 10 dakika | Hedef çıkış yaklaşıyor | Hedef çıkış saatin 17:00. 10 dakika kaldı. |
| Hedef anı | Hedef çıkış saatin geldi | Planına ve son kayıtlara göre hedef çıkış saatin 17:00. |
| Native deneme | Pofis bildirimi hazır | Mesai hatırlatmaların burada görünecek. |
| Telegram deneme | Pofis bildirimi hazır | Mesai hatırlatmaların bu sohbete gelecek. |

Telegram mesajı başlık, boş satır ve gövdeyi düz metin olarak taşır. Gönderen botun adı ve profil resmi kullanıcı tarafından Telegram/BotFather üzerinden yönetilir; Pofis bu kimliği değiştirmez. Sistem metinleri [ton rehberindeki](../brand/pofi-tone-guide.md) kısa ve bilgi veren Pofis sesini kullanır.

Electron 43.8.1 kaynakları: [Windows uygulama adı][electron-app-name], [toast kısayolu][electron-toast].

[electron-app-name]: https://github.com/electron/electron/blob/v43.8.1/shell/common/application_info_win.cc
[electron-toast]: https://github.com/electron/electron/blob/v43.8.1/shell/browser/notifications/win/windows_toast_activator.cc

## Doğrulama

Kural ve ana süreç testleri sabit saat/rapor senaryolarıyla eşikleri, plan değişikliğini, yenileme hatasında devamı, çıkışta iptali, hesap/TTL ayrımını, kalıcı tekrar kontrolünü ve kanal hatalarını sınar. Tercih değişikliği testleri bugünün kayıtlarının sıfırlanmasını, aynı tercihlerde korunmasını, sonraki eşikte iki kanalın yeniden gönderimini ve başarısız kayıtta mevcut durumun korunmasını doğrular. Geçici disk kaydıyla yeniden açılış ve devam eden eski gönderimin sıfırlanan durumu geri yazmaması da sınanır. Komutlar [doğrulama rehberindedir](../verification.md). Telegram testleri sahte HTTP yanıtları kullanır. Gerçek Telegram gönderimi kullanıcının kendi botuyla Deneme düğmesinden; native görünüm/tıklama ve izinler paketli Windows/macOS uygulamasında doğrulanır.
