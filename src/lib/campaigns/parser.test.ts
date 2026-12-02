import { expect, test } from "bun:test";
import { extractBrandName, extractSafeHttpsUrl, parseCampaignsPayload } from "./parser";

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
