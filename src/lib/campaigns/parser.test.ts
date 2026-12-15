import { expect, test } from "bun:test";
import { extractBrandName, parseCampaignsPayload } from "./parser";
import { extractSafeHttpsUrl } from "./urls";

test("marka adından tekrarlı eki ve kesme/kurumsal ekleri temizler", () => {
  expect(extractBrandName("Divarese 'den Bize Özel İndirim")).toBe("Divarese");
  expect(extractBrandName("Gloria Jean's'den Bize Özel İndirim")).toBe("Gloria Jean's");
  expect(extractBrandName("Hi Doctor Online Psikolog Hizmetinden Bize Özel İndirim")).toBe("Hi Doctor Online Psikolog");
  expect(extractBrandName("Dosso Dossi Golden Horn Hotel'den Bize Özel İndirimm")).toBe("Dosso Dossi Golden Horn Hotel");
  expect(extractBrandName("Hacettepeliler Eğitim Kurumlarından Bize Özel İndirim")).toBe("Hacettepeliler Eğitim Kurumları");
  expect(extractBrandName("ALife Hastanesinden Bize Özel İndirim")).toBe("ALife Hastanesi");
  expect(extractBrandName("Youdil İngilizce Eğitim Platformundan Bize Özel İndirim")).toBe("Youdil İngilizce Eğitim Platformu");
  expect(extractBrandName("Acıbadem Sağlık Grubu Hastaneleri ve Tıp Merkezlerinden Bize Özel İndirim"))
    .toBe("Acıbadem Sağlık Grubu Hastaneleri ve Tıp Merkezleri");
});

test("yalnız geçerli ve herkese açık HTTPS bağlantılarına izin verir", () => {
  expect(extractSafeHttpsUrl("https://www.mayagoz.com/\u200B")).toBe("https://www.mayagoz.com/");
  expect(extractSafeHttpsUrl("www.modadil.com/subelerimiz")).toBe("https://www.modadil.com/subelerimiz");
  expect(extractSafeHttpsUrl("http://example.com")).toBeNull();
  expect(extractSafeHttpsUrl("https://user:pass@example.com")).toBeNull();
  expect(extractSafeHttpsUrl("https://127.0.0.1/test")).toBeNull();
  expect(extractSafeHttpsUrl("https://kurumsal.trt.net.tr./bize-ozel/x")).toBeNull();
  expect(extractSafeHttpsUrl("https://example.invalid/")).toBeNull();
  expect(extractSafeHttpsUrl("https://service.internal/")).toBeNull();
  expect(extractSafeHttpsUrl("https://sub.test/")).toBeNull();
  expect(extractSafeHttpsUrl("https://.example.com/")).toBeNull();
  expect(extractSafeHttpsUrl("https://kurumsal.trt.net.tr/birimler/insankaynaklari/Documents/ek.pdf")).toBeNull();
  expect(extractSafeHttpsUrl("https://kurumsal2022.trt.net.tr/birimler/insankaynaklari/Documents/ek.pdf")).toBeNull();
});

test("aktif ve geçerli kampanyaları ayrıştırır; sahte kod URL'lerini eler ve öne çıkanları başa alır", () => {
  const payload = [
    {
      id: "inactive-1",
      title: "Pasif Marka'dan Bize Özel İndirim",
      rewrite: "pasif-marka",
      description: "<p>İndirim Oranı: %20</p>",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: false,
      featured: true,
      city: null,
      category: { title: "Giyim" },
    },
    {
      id: "expired-1",
      title: "Süresi Dolmuş'tan Bize Özel İndirim",
      rewrite: "suresi-dolmus",
      description: "<p>İndirim Oranı: %15</p>",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-11-30T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Giyim" },
    },
    {
      id: "tabii-1",
      title: "tabii'den Bize Özel İndirim",
      rewrite: "tabii-den-bize-ozel-indirim",
      description: `
        <style>.x{color:red}</style>
        <p>Medya sektöründe hizmet veren tabii, TRT çalışanlarına özel fırsatlar sunmaktadır.</p>
        <p>İndirim Oranı:</p>
        <p>%50 indirim</p>
        <p>Anlaşma Detayları:</p>
        <p>İndirim Kodu: https://tabiipremium.trt.net.tr/giris adresinden giriş yapabilirsiniz.</p>
      `,
      web_site: "https://tabiipremium.trt.net.tr/giris",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "TRT Markaları" },
      files: [],
    },
    {
      id: "isbir-1",
      title: "İşbir Yatak'dan Bize Özel İndirim",
      rewrite: "isbir-yatak-dan-bize-ozel-indirim",
      description: `
        <p>Mobilya sektöründe hizmet veren İşbir Yatak, TRT çalışanlarına ve 1. derece yakınlarına özel fırsatlar sunmaktadır.</p>
        <p>İndirim Oranı:</p>
        <p>%15 indirim</p>
        <p>İndirim Kodu:TRT015</p>
        <p>İndirimli ürünlere ek %10 indirim</p>
        <p>İndirim Kodu:TRT10</p>
        <p>Anlaşma Detayları:</p>
        <p><a href="https://www.isbiryatak.com/">https://www.isbiryatak.com/</a> adresinde ve mağazalarda geçerlidir.</p>
        <p>İndirimden faydalanabilmeniz için TRT Kurum kimlik kartınızı ibraz etmeniz yeterlidir.</p>
        <p><em>TRT İnsan Kaynakları Dairesi Başkanlığı İç İletişim ve İşveren Markası Müdürlüğü</em></p>
      `,
      contact: "",
      address: "",
      web_site: "",
      start_date: "2026-01-12T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: true,
      city: null,
      category: { title: "Mobilya" },
      files: [
        {
          id: "file-1",
          file_name: "İşbir Yatak Mağaza Listesi.pdf",
          size: 79736,
        },
      ],
    },
    {
      id: "hi-doctor-1",
      title: "Hi\u200B Doctor Online Psikolog Hizmetinden Bize Özel İndirim",
      rewrite: "hi-doctor",
      description: `
        <p>Sağlık sektöründe hizmet veren Hi Doctor, TRT çalışanlarına özel fırsatlar sunmaktadır.</p>
        <p>İndirim Oranı:</p>
        <p>İlk Seansta %35 indirim</p>
        <p>Devam eden seanslarda %15 indirim</p>
        <p>Anlaşma Detayları:</p>
        <p>İndirim Kodu:TRHİDOC3515 &amp; TRHIDOC3515</p>
        <p>İletişim:</p>
        <p>Skyland Şube: 0 212 699 52 52</p>
        <p>Adres: Büyükdere Cad. No: 1 Sarıyer/İstanbul</p>
      `,
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: "İstanbul",
      category: { title: "Sağlık" },
      files: [],
    },
    {
      id: "uskudar-1",
      title: "Üsküdar Üniversitesi Diş Hastanesi'nden Bize Özel İndirim",
      rewrite: "uskudar-dis",
      description: `
        <p>Detaylar</p>
        <p>Sağlık sektöründe hizmet veren Üsküdar Üniversitesi Diş Hastanesi, TRT çalışanlarına ve 1. derece yakınlarına özel fırsatlar sunmaktadır.</p>
        <p>İndirim Oranı:</p>
        <p>İndirim oranları ekte yer almaktadır.</p>
        <p>Anlaşma Detayları:</p>
        <p>TRT Kurum kimlik kartınızı ibraz etmeniz yeterlidir.</p>
      `,
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2027-02-20T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: "İstanbul",
      category: { title: "Sağlık" },
      files: [{ id: "f-2", file_name: "Oranlar.pdf", size: 12000 }],
    },
  ];

  const items = parseCampaignsPayload(payload, "2026-12-01");
  expect(items.map((item) => item.id)).toEqual([
    "isbir-1",
    "hi-doctor-1",
    "tabii-1",
    "uskudar-1",
  ]);

  const isbir = items[0];
  expect(isbir.brand).toBe("İşbir Yatak");
  expect(isbir.rateSummary).toBe("%15 + %10");
  expect(isbir.codes).toEqual([
    { code: "TRT015", note: "%15 indirim" },
    { code: "TRT10", note: "İndirimli ürünlere ek %10 indirim" },
  ]);
  expect(isbir.website).toBe("https://www.isbiryatak.com/");
  expect(isbir.eligibility).toBe("TRT çalışanları ve 1. derece yakınları");
  expect(isbir.details.some((d) => d.includes("İnsan Kaynakları"))).toBe(false);

  const hiDoctor = items[1];
  expect(hiDoctor.brand).toBe("Hi Doctor Online Psikolog");
  expect(hiDoctor.rateSummary).toBe("%35 / %15");
  expect(hiDoctor.codes.map((c) => c.code)).toEqual(["TRHİDOC3515", "TRHIDOC3515"]);
  expect(hiDoctor.phones).toEqual([{ label: "Skyland Şube", value: "0 212 699 52 52" }]);
  expect(hiDoctor.address).toBe("Büyükdere Cad. No: 1 Sarıyer/İstanbul");

  const tabii = items[2];
  expect(tabii.codes).toEqual([]);
  expect(tabii.website).toBe("https://tabiipremium.trt.net.tr/giris");

  const uskudar = items[3];
  expect(uskudar.rateInFile).toBe(true);
  expect(uskudar.rateSummary).toBeNull();
});

test("canlı veri uç durumlarını doğru ayrıştırır: oran, kod, telefon/e-posta, kanal, tekrar temizliği ve özet", () => {
  const payload = [
    {
      id: "live-tabii",
      title: "tabii'den Bize Özel İndirim",
      rewrite: "tabii",
      description: `
        <p>İndirim Oranı:</p>
        <p>Ayda 99 TL yerine 50 TL (1 yıl boyunca)</p>
        <p>Anlaşma Detayları:</p>
        <p>Üyelik adımlarını ekte görüntüleyebilirsiniz.</p>
        <p>Kod kullanımı için videoyu <a href="https://trt.sh/tabii-premium-kod">tıklayınız.</a></p>
        <p>İndirim Kodu:</p>
        <p>size özel indirim koduna linkten ulaşabilirsiniz.</p>
        <p>Kod dağıtım sitesinde problem olursa iciletisim@trt.net.tr adresine eposta iletebilirsiniz.</p>
      `,
      contact: "kurumsal.destek@tabii.com",
      address: "iciletisim@trt.net.tr",
      web_site: "https://tabiipremium.trt.net.tr/giris",
      created_at: "2026-04-01T08:00:00.000Z",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "TRT Markaları" },
      files: [{ id: "f-tabii", file_name: "tabii Adımlar.pdf", size: 1024 }],
    },
    {
      id: "live-yolcu",
      title: "Yolcu360'dan Bize Özel İndirim",
      rewrite: "yolcu360",
      description: `
        <p>İndirim Oranı:</p>
        <p>% 17,5 indirim (Yurt içi ve yurt dışı araç kiralama)</p>
        <p>Promosyon Kodu: TRT360</p>
        <p>Anlaşma Detayları:</p>
        <p>Promosyon Kodu: TRT360 kodu ile https://yolcu360.com/adresinden de faydalanabilirsiniz.</p>
        <p>Kampanya sunumu için <a href="https://kurumsal.trt.net.tr/birimler/insankaynaklari/Documents/sunum.pdf">tıklayınız.</a></p>
      `,
      contact: "0 850 360 5 360",
      address: "https://yolcu360.com/kampanya/trt",
      web_site: "https://yolcu360.com/kampanya/trt",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Araç Hizmetleri" },
      files: [],
    },
    {
      id: "live-big-thermal",
      title: "Big Thermal Spa Hotel Resort'dan Bize Özel İndirim",
      rewrite: "big-thermal",
      description: `
        <p>İndirim Oranı:</p>
        <p>Tek kişilik oda : 4.500 TL</p>
        <p>Çift kişilik oda : 6.500 TL</p>
        <p>Anlaşma Detayları:</p>
        <p>Yarım pansiyon hizmetinde geçerlidir.</p>
        <p>TRT Kurum kimlik kartınızı ibraz etmeniz yeterlidir.</p>
      `,
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Konaklama" },
      files: [],
    },
    {
      id: "live-maya",
      title: "Maya Okulları'ndan Bize Özel İndirim",
      rewrite: "maya",
      description: `
        <p>İndirim Oranı:</p>
        <p>Eğitimlerde %20 indirim</p>
        <p>Yaz Okulu %10 indirim uygulanacaktır. (Kod: trt10)</p>
        <p>Anlaşma Detayları:</p>
        <p>https://yazokulu.maya.k12.tr/ üzerinden kayıt yapılabilir.</p>
      `,
      web_site: "https://yazokulu.maya.k12.tr/",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: "Ankara",
      category: { title: "Eğitim" },
      files: [],
    },
    {
      id: "live-vizyon",
      title: "Vizyon Sigorta'dan Bize Özel İndirim",
      rewrite: "vizyon",
      description: `
        <p>Sağlık Sigortası İndirim Oranları:</p>
        <p>Allianz Sigorta: %20 indirim</p>
        <p>Mapfre TSS: %10 indirim</p>
        <p>Ray Kasko: %18 indirim</p>
        <p>İletişim:</p>
        <p>Telefon ve WhatsApp Hattı: 0530 740 16 45</p>
      `,
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Sigorta" },
      files: [],
    },
    {
      id: "live-acibadem",
      title: "Acıbadem Sağlık Grubu'ndan Bize Özel İndirim",
      rewrite: "acibadem",
      description: `
        <p>İndirim Oranı:</p>
        <p>Acıbadem Fiyat Listesi ektedir.</p>
        <p>Anlaşma Detayları:</p>
        <p>İndirimden faydalanabilmeniz için TRT Kurum kimlik kartınızı ibraz etmeniz yeterlidir.</p>
      `,
      contact: "Ekin Erol: ekin.erol@acibadem.com  Emine Toklu: emine.toklu@acibadem.com (Ankara)",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Sağlık" },
      files: [{ id: "f-aci", file_name: "ACIBADEM.pdf", size: 2048 }],
    },
    {
      id: "live-alty",
      title: "Altınyıldız Classics'den Bize Özel İndirim",
      rewrite: "altinyildiz",
      description: `
        <p>İndirim Oranı:</p>
        <p>%15 indirim</p>
        <p>Anlaşma Detayları:</p>
        <p>İndirimden faydalanabilmeniz için TRT Kurum kimlik kartınızı ibraz etmeniz yeterlidir.</p>
        <p>İndirim, Altınyıldız Classics mağazalarında geçerlidir. Online mağazada indirim geçerli değildir.</p>
      `,
      web_site: "https://www.altinyildizclassics.com/magazalar-s",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Giyim" },
      files: [],
    },
    {
      id: "live-thy",
      title: "Turkish Airlines Official Store'dan Bize Özel İndirim",
      rewrite: "thy-store",
      description: `
        <p>İndirim Oranı:</p>
        <p>İnternet mağazacılık için İndirim Kodu: TKTRT20</p>
        <p>Anlaşma Detayları:</p>
        <p>İndirim, https://store.turkishairlines.com/ internet sitesinde geçerlidir.</p>
      `,
      web_site: "https://store.turkishairlines.com/",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Market" },
      files: [],
    },
    {
      id: "live-inter-camlica",
      title: "Çamlıca Kulesi'nden Bize Özel İndirim",
      rewrite: "camlica",
      description: `
        <p>İndirim Oranı:</p>
        <p>%35 indirim</p>
        <p>Anlaşma Detayları:</p>
        <p>Seyir Terası biletlerinde geçerlidir.</p>
        <p>İletişim:</p>
        <p>444 61 85</p>
        <p>Güzelyalı Mah. Erdil Sok. No:34 Pendik / İstanbul</p>
      `,
      contact: "kuleas@hs01.kep.tr  Merve ALKAN: 0 (530) 171 26 49",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: "İstanbul",
      category: { title: "Yeme & İçme" },
      files: [],
    },
    {
      id: "live-akademi",
      title: "TRT Akademi'den Bize Özel İndirim",
      rewrite: "trt-akademi",
      description: `
        <p>Eğitim sektöründe hizmet veren TRT Akademi. İndirim Oranı:</p>
        <p>%50 indirim</p>
        <p>Anlaşma Detayları:</p>
        <p>İndirimden yararlanabilmek için trt.net.tr uzantılı e-posta adresiyle üye olunması gerekmektedir.</p>
        <p><a href="https://www.dermokilshop.com/"></a><a href="https://www.trtakademi.com/tr">trtakademi.com</a></p>
      `,
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "TRT Markaları" },
      files: [],
    },
    {
      id: "edge-headingless-table",
      title: "Başlıksız Poliklinik'ten Bize Özel İndirim",
      rewrite: "basliksiz-poliklinik",
      description: `
        <p>Sağlık sektöründe hizmet veren Başlıksız Poliklinik, TRT çalışanlarına özel fırsatlar sunmaktadır.</p>
        <table><tr><td>Muayene</td><td>%25</td></tr></table>
        <p>TRT Kurum kimlik kartınızı ibraz etmeniz yeterlidir.</p>
      `,
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Sağlık" },
      files: [],
    },
    {
      id: "edge-threshold-and-address",
      title: "Radisson Blu Hotel'den Bize Özel İndirim",
      rewrite: "radisson-blu",
      description: `
        <p>İndirim Oranı:</p>
        <p>İndirim, 2.000 TL ve üzeri alışverişlerde ekteki tarifeye göre geçerlidir.</p>
        <p>İletişim:</p>
        <p>Istiklal Cad. No:20 Ulus Ankara 0312 310 48 48</p>
        <p>Çankaya Mah. Atatürk Blv. No:5 Çankaya/Ankara</p>
      `,
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: "Ankara",
      category: { title: "Konaklama" },
      files: [],
    },
    {
      id: "edge-kafes-online",
      title: "PetSepeti'nden Bize Özel İndirim",
      rewrite: "petsepeti",
      description: `
        <p>İndirim Oranı:</p>
        <p>%15 indirim</p>
        <p>Anlaşma Detayları:</p>
        <p>Kedi kafes ürünlerinde ve müşteri servisi destekli online mağazada geçerlidir.</p>
      `,
      web_site: "https://www.petsepeti.example.com/",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Evcil Hayvan" },
      files: [],
    },
    {
      id: "edge-empty-banner",
      title: "Bize Özel Manşet Görseli",
      rewrite: "manset-gorseli",
      description: "",
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2099-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: null,
      category: { title: "Diğer" },
      files: [],
    },
  ];

  const items = parseCampaignsPayload(payload, "2026-12-01");
  const byId = new Map(items.map((item) => [item.id, item]));

  const tabii = byId.get("live-tabii")!;
  expect(tabii.rateSummary).toBe("50 TL/ay");
  expect(tabii.createdAt).toBe("2026-04-01T08:00:00.000Z");
  expect(tabii.address).toBeNull();
  expect(tabii.emails.map((e) => e.value)).toEqual(["kurumsal.destek@tabii.com", "iciletisim@trt.net.tr"]);
  expect(tabii.details.some((d) => d.includes("https://trt.sh/tabii-premium-kod"))).toBe(true);
  expect(tabii.details.some((d) => d.includes("iciletisim@trt.net.tr"))).toBe(true);
  expect(tabii.details.some((d) => d.includes("görüntüleyebilirsiniz"))).toBe(false);

  const yolcu = byId.get("live-yolcu")!;
  expect(yolcu.rateSummary).toBe("%17,5");
  expect(yolcu.codes).toEqual([{ code: "TRT360", note: null }]);
  expect(yolcu.phones).toEqual([{ label: null, value: "0 850 360 5 360" }]);
  expect(yolcu.address).toBeNull();
  expect(yolcu.details[0]).toContain("https://yolcu360.com/ adresinden");
  expect(yolcu.details.some((d) => /tıklayınız/i.test(d))).toBe(false);

  const thermal = byId.get("live-big-thermal")!;
  expect(thermal.rateSummary).toBeNull();
  expect(thermal.rateInFile).toBe(false);
  expect(thermal.cardSummary).toBe("Tek kişilik oda : 4.500 TL, Çift kişilik oda : 6.500 TL");

  const maya = byId.get("live-maya")!;
  expect(maya.codes).toEqual([{ code: "trt10", note: "Yaz Okulu %10 indirim uygulanacaktır." }]);
  expect(maya.channel).toBe("Online ve şubeler");

  const vizyon = byId.get("live-vizyon")!;
  expect(vizyon.rateSummary).toBe("%10–%20");
  expect(vizyon.details).toEqual([]);
  expect(vizyon.requirement).toBeNull();
  expect(vizyon.channel).toBeNull();
  expect(vizyon.phones).toEqual([{ label: "WhatsApp Hattı", value: "0530 740 16 45" }]);

  const acibadem = byId.get("live-acibadem")!;
  expect(acibadem.emails).toEqual([
    { label: "Ekin Erol", value: "ekin.erol@acibadem.com" },
    { label: "Emine Toklu (Ankara)", value: "emine.toklu@acibadem.com" },
  ]);

  const alty = byId.get("live-alty")!;
  expect(alty.channel).toBe("Türkiye geneli");
  expect(alty.cardSummary).toBe("İndirim, Altınyıldız Classics mağazalarında geçerlidir. Online mağazada indirim geçerli değildir.");

  const thy = byId.get("live-thy")!;
  expect(thy.rateInFile).toBe(false);
  expect(thy.channel).toBe("Online");
  expect(thy.codes).toEqual([{ code: "TKTRT20", note: "İnternet mağazacılık için" }]);

  const camlica = byId.get("live-inter-camlica")!;
  expect(camlica.cardSummary).toBe("Seyir Terası biletlerinde geçerlidir.");
  expect(camlica.emails).toEqual([{ label: null, value: "kuleas@hs01.kep.tr" }]);
  expect(camlica.phones).toEqual([
    { label: "Merve ALKAN", value: "0 (530) 171 26 49" },
    { label: null, value: "444 61 85" },
  ]);
  expect(camlica.address).toBe("Güzelyalı Mah. Erdil Sok. No:34 Pendik / İstanbul");

  const akademi = byId.get("live-akademi")!;
  expect(akademi.rateSummary).toBe("%50");
  expect(akademi.requirement).toBe("Kurumsal e-posta ile üyelik");
  expect(akademi.website).toBe("https://www.trtakademi.com/tr");

  const headingless = byId.get("edge-headingless-table")!;
  expect(headingless.rateSummary).toBe("%25");
  expect(headingless.offers).toEqual([{ rate: "%25", text: "Muayene %25" }]);
  expect(headingless.details).toEqual(["TRT Kurum kimlik kartınızı ibraz etmeniz yeterlidir."]);

  const radisson = byId.get("edge-threshold-and-address")!;
  expect(radisson.rateSummary).toBeNull();
  expect(radisson.phones).toEqual([{ label: null, value: "0312 310 48 48" }]);
  expect(radisson.address).toBe(
    "Istiklal Cad. No:20 Ulus Ankara\nÇankaya Mah. Atatürk Blv. No:5 Çankaya/Ankara",
  );

  const kafes = byId.get("edge-kafes-online")!;
  expect(kafes.channel).toBe("Online");

  expect(byId.has("edge-empty-banner")).toBe(false);
});

test("akış HTML ayrıştırıcı içi boş/etiketli bağlantıları, varlıkları, yorumları, <style>/<script> bloklarını ve kapanmamış etiketleri korur", () => {
  const payload = [
    {
      id: "stream-edge-1",
      title: "Örnek Klinik'ten Bize Özel İndirim",
      rewrite: "ornek-klinik",
      description: `
        <p>Detaylar</p>
        <!-- Gizli yorum <p>%99</p> -->
        <style>.banner { content: "<p>%90</p>"; color: red; }</style>
        <script>const html = "<p>İndirim Kodu: FAKE99</p>";</script>
        <p>&#304;ndirim Oran&inodot;:<p>100 TL < 200 TL al&inodot;&scedil;veri&scedil;lerde %20 indirim &amp; ek %10 fırsat</p>
        <p>Anlaşma Detayları:<br/>Randevu &ndash; &#x130;letişim bilgileri</p>
        <table><tr><th>Hizmet<th>Oran<tr><td>Di&#351; Tedavisi<td>%25 &ouml;zel</table>
        <p>Başvuru i&ccedil;in <a data-href="https://yanlis.example.com/" href="https://www.ornekklinik.example.com/basvuru?a=1&amp;b=2"><span><strong>tıklayınız.</strong></span></a></p>
      `,
      start_date: "2026-01-01T00:00:00.000Z",
      end_date: "2026-12-31T00:00:00.000Z",
      is_active: true,
      featured: false,
      city: "İstanbul",
      category: { title: "Sağlık" },
      files: [],
    },
  ];

  const items = parseCampaignsPayload(payload, "2026-12-01");
  expect(items).toHaveLength(1);
  const item = items[0]!;
  expect(item.rateSummary).toBe("%20 + %10");
  expect(item.codes).toEqual([]);
  expect(item.website).toBe("https://www.ornekklinik.example.com/basvuru?a=1&b=2");
  expect(item.offers[0]?.text).toContain("100 TL < 200 TL");
  expect(item.details.includes("Detaylar")).toBe(false);
  expect(item.details.some((d) => d.includes("FAKE99"))).toBe(false);
  expect(item.details.some((d) => d.includes("%99") || d.includes("%90"))).toBe(false);
  expect(item.details).toContain("Randevu \u2013 İletişim bilgileri");
  expect(item.details).toContain("Diş Tedavisi %25 özel");
  expect(item.details).toContain("Başvuru için https://www.ornekklinik.example.com/basvuru?a=1&b=2");
});
