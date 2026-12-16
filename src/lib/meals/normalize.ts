const TURKISH_LOCALE = "tr-TR";

const GENERIC_MEAL_KEYS = new Set([
  "içecek",
  "meyve",
  "tatlı",
  "karışık yeşillik",
]);

/**
 * Curated Wikimedia Commons filenames (without "File:" prefix) for dishes
 * missing from tr.wikipedia or whose tr.wikipedia page shows a raw plant/wrong dish.
 */
const COMMONS_FILE_OVERRIDES: Record<string, readonly string[]> = {
  "şehriye çorba": ["Tel şehriye soup.jpg", "Tavuklu şehriye çorbası.jpg"],
  "tel şehriye çorba": ["Tel şehriye soup.jpg", "Tavuklu şehriye çorbası.jpg"],
  "sebze çorba": ["Kremalı sebze çorbası.jpg"],
  "kremalı sebze çorba": ["Kremalı sebze çorbası.jpg"],
  "mantar çorba": ["Cream_Mushroom_soup_2.jpg"],
  "tutmaç çorba": ["Tutmaç_soup.jpg"],
  "tutmaç": ["Tutmaç_soup.jpg"],
  "soğuk çorba": ["Ayran aşı (cold soup from Turkey).jpg", "Ayran soup in Ankara.jpg"],
  "ayran aşı": ["Ayran aşı (cold soup from Turkey).jpg", "Ayran soup in Ankara.jpg"],
  "ayran aşı çorba": ["Ayran aşı (cold soup from Turkey).jpg", "Ayran soup in Ankara.jpg"],
  "ayran aşı çorbası": ["Ayran aşı (cold soup from Turkey).jpg", "Ayran soup in Ankara.jpg"],
  "yoğurtlu dövme çorba": ["Ayran aşı (cold soup from Turkey).jpg", "Ayran soup in Ankara.jpg"],
  "çeşminigar": ["Mercimek çorbasi.jpg", "Bowl of lentil soup with green and red lentils.jpg"],
  "çeşminigar çorba": ["Mercimek çorbasi.jpg", "Bowl of lentil soup with green and red lentils.jpg"],
  "havuç tarator": ["Carrot meze.jpg"],
  "cevizli havuç tarator": ["Carrot meze.jpg"],
  "kabak tarator": ["Kabak kalye.jpg"],
  "kabak": ["Kabak kalye.jpg"],
  "kabak yemeği": ["Kabak kalye.jpg"],
  "zeytinyağlı kabak": ["Kabak kalye.jpg"],
  "zeytinyağlı nohutlu kabak": ["Kabak kalye.jpg"],
  "kereviz tarator": ["Kereviz salad.jpg"],
  "yoğurtlu kereviz": ["Kereviz salad.jpg"],
  "karışık kızartma": ["Karisik kizartma (one serving).jpg", "Karışık kızartma.jpg"],
  "köz patlıcan salata": ["Patlıcan salatası.jpg"],
  "yoğurtlu köz biber": ["Patlıcan salatası.jpg"],
  "yoğurtlu patlıcan salata": ["Gilak,_Archway,_London_(5242447224).jpg"],
  "yoğurtlu patlıcanlı salata": ["Gilak,_Archway,_London_(5242447224).jpg"],
  "yoğurtlu köz patlıcan": ["Gilak,_Archway,_London_(5242447224).jpg"],
  "yoğurtlu patlıcan": ["Gilak,_Archway,_London_(5242447224).jpg"],
  "soslu patlıcan": ["Patlıcan salatası.jpg"],
  "karışık kuru dolma": ["Kuru dolma tencerede.jpg"],
  "patates oturtma": ["Patates-patlıcan oturtma (without meat).jpg"],
  "şehriye salata": ["Lemongrass Orzo Salad 1.jpg"],
  "arpa şehriye salata": ["Lemongrass Orzo Salad 1.jpg"],
  "sebze fırın": ["Liat Portal for Foodie Disorder - Roasted broccoli cauliflower and onions.jpg"],
  "etli nohut": ["Nohut yahni.jpg", "Nohut yahnisi.jpg"],
  "nohut": ["Nohut yahni.jpg", "Nohut yahnisi.jpg"],
  "ıspanak": ["Ispanak dish.jpg"],
  "ıspanak yemeği": ["Ispanak dish.jpg"],
  "beşamelli ıspanak": ["Ispanak dish.jpg"],
  "nohutlu ıspanak": ["Ispanak dish.jpg"],
  "zeytinyağlı ıspanak": ["Ispanak dish.jpg"],
  "yoğurtlu kabak kızartma": ["Fried Zucchini dish.jpg"],
  "pembe sultan": ["Homemade Beetroot Hummus.jpg", "Beet hummus (34046935963).jpg"],
  "karışık ızgara": ["Mixed Grill (5976827848).jpg"],
  "patates yemeği": ["Etli patates.jpg"],
  "piliç topkapı": ["Tavuk sarma.jpg"],
  "arpa şehriye pilavı": ["Orzo pilav from Turkey.jpg", "Cooking şehriye pilavı.jpg"],
  "şehriye pilavı": ["Orzo pilav from Turkey.jpg", "Cooking şehriye pilavı.jpg"],
  "göbek": ["Green Salad - Flat Iron 2026-02-24.jpg", "Salad platter.jpg"],
  "göbek salata": ["Green Salad - Flat Iron 2026-02-24.jpg", "Salad platter.jpg"],
  "göbek/roka": ["Green Salad - Flat Iron 2026-02-24.jpg"],
  "roka/göbek": ["Green Salad - Flat Iron 2026-02-24.jpg"],
  "göbek/roka salata": ["Green Salad - Flat Iron 2026-02-24.jpg"],
  "göbek/havuç salata": ["Green Salad - Flat Iron 2026-02-24.jpg"],
  "mevsim salata": ["Green Salad - Flat Iron 2026-02-24.jpg", "Salad platter.jpg"],
  "mevsim salatası": ["Green Salad - Flat Iron 2026-02-24.jpg", "Salad platter.jpg"],
  "akdeniz salata": ["Green Salad - Flat Iron 2026-02-24.jpg", "Salad platter.jpg"],
  "akdeniz salatası": ["Green Salad - Flat Iron 2026-02-24.jpg", "Salad platter.jpg"],
  "kırmızı lahana": ["Purple cabbage coleslaw.jpg"],
  "kırmızı lahana salata": ["Purple cabbage coleslaw.jpg"],
  "kırmızı lahana salata limon": ["Purple cabbage coleslaw.jpg"],
  "yoğurtlu kırmızı lahana": ["Purple cabbage coleslaw.jpg"],
  "yoğurtlu lahana": ["Bowl'o'Coleslaw modified.jpg"],
  "roka": ["Fresh salad with arugula, cabbage and tomato in a glass bowl.jpg"],
  "roka salata": ["Fresh salad with arugula, cabbage and tomato in a glass bowl.jpg"],
  "havuç": ["French_grated_carrot_salad_(cropped).jpg"],
  "havuç salata": ["French_grated_carrot_salad_(cropped).jpg"],
  "mısır salata": ["Sweet corn salad.jpg"],
  "zeytin salata": ["Olives (marinated) - Massachusetts.jpg"],
  "amerikan salata": ["2023 Sałatka jarzynowa (1).jpg"],
  "rus salatası": ["2023 Sałatka jarzynowa (1).jpg"],
  "gavurdağı": ["Salad from Turkey.jpg"],
  "gavurdağı salata": ["Salad from Turkey.jpg"],
  "domates/salatalık söğüş": ["Çoban salata.jpg"],
  "domates salatalık söğüş": ["Çoban salata.jpg"],
  "söğüş": ["Çoban salata.jpg"],
  "haydari": ["Haydari_in_a_square_plate.jpg"],
  "fava": ["Piece_of_fava.jpg"],
  "makarna": ["Penne_Arrabbiata.jpg"],
  "soslu makarna": ["Penne_Arrabbiata.jpg"],
  "salçalı makarna": ["Penne_Arrabbiata.jpg"],
  "kıymalı makarna": ["Penne_Arrabbiata.jpg"],
  "peynirli makarna": ["Macaroni_and_cheese_(2)_(cropped).jpg"],
  "mantar soslu makarna": ["Fettuccine ai funghi porcini.jpg"],
  "pesto soslu makarna": ["Pasta pesto, homemade.png"],
  "fırın makarna": ["Greek_Pastitsio_(4645038613).jpg"],
  "fırında makarna": ["Greek_Pastitsio_(4645038613).jpg"],
  "kuskus makarna": ["Israeli_couscous_(29307778818).jpg"],
  "lazanya": ["Slice_of_Lasagna.jpg"],
  "spagetti": ["Spaghetti Bolognese.jpg"],
  "bezelye": ["Etli bezelye.jpg", "Bezelye yemeği.jpg"],
  "yeşil mercimek": ["20221217_lentil_soup_Katowice_Panewniki.jpg"],
  "zeytinyağlı enginar": ["Enginar.jpg"],
  "enginar": ["Enginar.jpg"],
  "zeytinyağlı kereviz": ["Kereviz (zeytinyağlı).jpg", "Zeytinyağlı kereviz.jpg"],
  "zeytinyağlı portakallı kereviz": ["Kereviz (zeytinyağlı).jpg", "Zeytinyağlı kereviz.jpg"],
  "kereviz yemeği": ["Kereviz (zeytinyağlı).jpg", "Zeytinyağlı kereviz.jpg"],
  "etli kereviz": ["Kereviz (zeytinyağlı).jpg", "Zeytinyağlı kereviz.jpg"],
  "zeytinyağlı taze fasulye": ["Zeytinyağlı_fasulye_(restaurant).jpg"],
  "zeytinyağlı börülce": ["Etli_taze_fasulye.jpg"],
  "zeytinyağlı pırasa": ["Zeytinyağlı pırasa.jpg"],
  "pırasa yemeği": ["Zeytinyağlı pırasa.jpg"],
  "zeytinyağlı brokoli": ["Steamed broccoli with dried tomatoes and crushed almonds (7494317812).jpg"],
  "brüksel lahana": ["Roasted Brussels sprouts - December 2023 - Sarah Stierch 02.jpg"],
  "zeytinyağlı brüksel": ["Roasted Brussels sprouts - December 2023 - Sarah Stierch 02.jpg"],
  "zeytinyağlı brüksel lahana": ["Roasted Brussels sprouts - December 2023 - Sarah Stierch 02.jpg"],
  "karnabahar": ["Plated roasted cauliflower 02.jpg"],
  "zeytinyağlı karnabahar": ["Plated roasted cauliflower 02.jpg"],
  "yoğurtlu semizotu": ["Semizotu with yogurt.jpg"],
  "nohutlu semizotu": ["Semizotu with yogurt.jpg"],
  "semizotu salatası": ["Semizotu with yogurt.jpg"],
  "karışık turşu": ["Turşu.jpg"],
  "turşu": ["Turşu.jpg"],
  "lahana turşusu": ["Turşu.jpg"],
  "salatalık turşu": ["Whole_pickled_cucumbers_on_a_white_plate.jpg"],
  "salatalık turşusu": ["Whole_pickled_cucumbers_on_a_white_plate.jpg"],
  "biber turşusu": ["Туршија_-_барени_пиперки.jpg"],
  "dana nuar": ["Roast topside of beef.jpg"],
  "dana rosto": ["Roast topside of beef.jpg"],
  "püreli dana rosto": ["Roast topside of beef.jpg"],
  "et döner": ["Doner_on_pilav.jpg"],
  "tavuk döner": ["Tavuk_doner.jpg"],
  "fırın baget": ["Fırında Domates Soslu Tavuk Baget.jpg"],
  "fırında baget": ["Fırında Domates Soslu Tavuk Baget.jpg"],
  "fırında but": ["Fırında Domates Soslu Tavuk Baget.jpg"],
  "fırında tavuk baget": ["Fırında Domates Soslu Tavuk Baget.jpg"],
  "fırında tavuk but": ["Fırında Domates Soslu Tavuk Baget.jpg"],
  "tavuk baget": ["Fırında Domates Soslu Tavuk Baget.jpg"],
  "ızgara kanat": ["Tavuk kanat.jpg"],
  "tavuk kanat": ["Tavuk kanat.jpg"],
  "tavuk haşlama": ["Details of Turkish chicken stew (tavuk haşlama).jpg"],
  "tavuk ızgara": ["Liat Portal for Foodie Disorder - Grilled chicken thighs with ptitim and Israeli salad.jpg"],
  "fırında tavuk ızgara": ["Liat Portal for Foodie Disorder - Grilled chicken thighs with ptitim and Israeli salad.jpg"],
  "tavuk pirzola": ["Liat Portal for Foodie Disorder - Grilled chicken thighs with ptitim and Israeli salad.jpg"],
  "fırında tavuk pirzola": ["Liat Portal for Foodie Disorder - Grilled chicken thighs with ptitim and Israeli salad.jpg"],
  "tavuk sote": ["Stir fried chicken with satay sauce - Stir Fry by CK 2025-04-06.jpg"],
  "tavuk kavurma": ["Stir fried chicken with satay sauce - Stir Fry by CK 2025-04-06.jpg"],
  "beğendili tavuk": ["Stir fried chicken with satay sauce - Stir Fry by CK 2025-04-06.jpg"],
  "beğendili tavuk sote": ["Stir fried chicken with satay sauce - Stir Fry by CK 2025-04-06.jpg"],
  "beğendili tavuk julyen": ["Stir fried chicken with satay sauce - Stir Fry by CK 2025-04-06.jpg"],
  "tavuk çökertme": ["Chicken kebab with fries and vegetables.jpg"],
  "tavuk fajita": ["Chicken fajitas - La Hacienda - Sarah Stierch.jpg"],
  "orman kebabı": ["Orman kebabı in Ankara.jpg"],
  "sultan kebabı": ["Orman kebabı in Ankara.jpg"],
  "etli sultan kebabı": ["Orman kebabı in Ankara.jpg"],
  "sebzeli kebap": ["Orman kebabı in Ankara.jpg"],
  "şehzade kebabı": ["Orman kebabı in Ankara.jpg"],
  "islim köfte": ["Patlıcan_islim_kebabı.jpg"],
  "kadınbudu köfte": ["Kadınbudu_and_macaroni.jpg"],
  "ekşili köfte": ["Eksili_kofte.jpg"],
  "terbiyeli köfte": ["Eksili_kofte.jpg"],
  "misket köfte": ["Meatballs with tomato sauce (Spain).jpg"],
  "mitite köfte": ["Meatballs with tomato sauce (Spain).jpg"],
  "sebzeli misket köfte": ["02023 0181 meatballs and potatoes with peas and carrots stew.jpg"],
  "püre yatağında dilimli köfte": ["Sekaná 007.jpg"],
  "patlıcan musakka": ["Musakka 1.jpg"],
  "musakka": ["Musakka 1.jpg"],
  "patates musakka": ["Patatesli musakka.jpg"],
  "kabak mücver": ["Zucchini_Fritters_-_Lunch_at_Yanyali_Fehmi_Lokantasi_(6421047753).jpg"],
  "mücver": ["Zucchini_Fritters_-_Lunch_at_Yanyali_Fehmi_Lokantasi_(6421047753).jpg"],
  "bafra pidesi": ["Bafra_pidesi.jpg"],
  "karışık pide": ["Turkish_pide_with_ground_beef.jpg"],
  "kıymalı pide": ["Turkish_pide_with_ground_beef.jpg"],
  "pide": ["Turkish_pide_with_ground_beef.jpg"],
  "kaşarlı pide": ["Kaşarlı_pide_in_Ankara,_Turkey.jpg"],
  "ıspanaklı pide": ["Kaşarlı_pide_in_Ankara,_Turkey.jpg"],
  "kuşbaşı kaşarlı pide": ["Pide_with_cheese_and_veal.jpg"],
  "kuşbaşılı kaşarlı pide": ["Pide_with_cheese_and_veal.jpg"],
  "kuşbaşılı pide": ["Pide_with_cheese_and_veal.jpg"],
  "kuşbaşılı sebzeli pide": ["Pide_with_cheese_and_veal.jpg"],
  "sucuklu pide": ["Hocapasa Pidecisi, Sucuklu Pide (14285595564).jpg"],
  "sucuklu kaşarlı pide": ["Hocapasa Pidecisi, Sucuklu Pide (14285595564).jpg"],
  "kaşarlı sucuklu pide": ["Hocapasa Pidecisi, Sucuklu Pide (14285595564).jpg"],
  "ıspanaklı börek": ["Homemade pie (burek) with spinach and cheese 02.jpg"],
  "patatesli börek": ["Pita_krompiruša_2.jpg"],
  "peynirli börek": ["Peynirli_börek.jpg"],
  "kıbrıs tatlısı": ["Kıbrıs tatlısı.jpg"],
  "ekmek kadayıfı": ["Ekmek_kadayıfı_and_kaymak.jpg"],
  "cevizli baklava": ["Baklava_and_walnuts.jpg"],
  "karamelli trileçe": ["Trileçe - caramel sauce.jpg"],
  "trileçe": ["Trileçe - caramel sauce.jpg"],
  "magnolya": ["Magnolia–IMG 5735.jpg"],
  "çilekli magnolya": ["Magnolia–IMG 5735.jpg"],
  "lotuslu magnolya": ["Magnolia–IMG 5735.jpg"],
  "oreolu magnolya": ["Magnolia–IMG 5735.jpg"],
  "çikolata soslu muhallebi": ["Chocolate muhallebi.jpg"],
  "kakaolu puding": ["Chocolate_pudding_with_a_butterfly.jpg"],
  "puding": ["Chocolate_pudding_with_a_butterfly.jpg"],
  "ekler": ["Ecler.jpg"],
  "san sebastian": ["San_Sebastian_Cheesecake.jpg"],
  "dondurma": ["Bowl_~_Ice_cream.jpg"],
  "kalburabastı": ["Tutinske_hurmašice_01.jpg"],
  "lokma": ["Loukoumades.jpg"],
  "lokma tatlısı": ["Loukoumades.jpg"],
  "tulumba": ["Tulumba_tatlısı.JPG"],
  "tulumba tatlısı": ["Tulumba_tatlısı.JPG"],
  "halka tatlısı": ["Bir_halka_tatlısı.jpg"],
  "şalgam": ["Glass_of_şalgam.jpg"],
  "şalgam suyu": ["Glass_of_şalgam.jpg"],
  "köz biber çorba": ["Roasted Red Pepper and Tomato Soup.jpg", "Red pepper and tomato soup - Massachusetts.jpg"],
  "közlenmiş biber çorba": ["Roasted Red Pepper and Tomato Soup.jpg", "Red pepper and tomato soup - Massachusetts.jpg"],
  "kırmızı biber çorba": ["Roasted Red Pepper and Tomato Soup.jpg", "Red pepper and tomato soup - Massachusetts.jpg"],
  "kelle paça": ["Kelle paça çorbası - head and leg soup.jpg"],
  "kelle paça çorba": ["Kelle paça çorbası - head and leg soup.jpg"],
  "havuçlu şehriye tavuk suyu": ["Chicken Noodle Soup.jpg"],
  "şehriyeli tavuk suyu": ["Chicken Noodle Soup.jpg"],
  "tavuk suyu çorba": ["Chicken Noodle Soup.jpg"],
  "tavuk suyu": ["Chicken Noodle Soup.jpg"],
  "tavuklu şehriye çorba": ["Chicken Noodle Soup.jpg"],
  "kremalı tavuk suyu çorba": ["Cream of Chicken Soup.jpg"],
  "hamsi tava": ["Hamsi tava - roka.jpg"],
  "tepsi kebabı": ["Tepsi kebap.jpg"],
  "incir uyutması": ["Uyutma_dessert.jpg"],
  "dalyan köfte": ["Dalyan köfte.jpg", "Dalyan köfte with pilav.jpg"],
  "tavuk şinitzel": ["Classic chicken schnitzel - Schnitzel & Co. 2026-05-16.jpg", "CHICKEN SCHNITZEL - M&S cafe 2025-05-16.jpg"],
  "tavuk pane": ["Classic chicken schnitzel - Schnitzel & Co. 2026-05-16.jpg", "CHICKEN SCHNITZEL - M&S cafe 2025-05-16.jpg"],
};

/**
 * Curated English Wikipedia titles for dishes without a matching tr.wikipedia article
 * or where the English Wikipedia image fits Turkish canteen servings better.
 */
const EN_WIKI_OVERRIDES: Record<string, readonly string[]> = {
  "domates çorba": ["Tomato soup"],
  "köz domates çorba": ["Tomato soup"],
  "mantar çorba": ["Cream of mushroom soup"],
  "mısır çorba": ["Corn soup"],
  "patates bulancar": ["Pommes boulangère"],
  "coleslaw": ["Coleslaw"],
  "mousse tatlısı": ["Mousse"],
  "mantar kavurma": ["Sautéed mushrooms"],
  "patates salata": ["Potato salad"],
  "patates salatası": ["Potato salad"],
  "köz biberli yoğurtlu patates salatası": ["Potato salad"],
  "lotuslu magnolya": ["Banana pudding"],
  "oreolu magnolya": ["Banana pudding"],
  "çilekli magnolya": ["Banana pudding"],
  "magnolya": ["Banana pudding"],
  "arpa şehriye pilavı": ["Orzo"],
  "brownie": ["Chocolate brownie"],
  "balkabağı çorba": ["Pumpkin soup"],
  "puding": ["Chocolate pudding"],
  "kakaolu puding": ["Chocolate pudding"],
};

/**
 * Curated Turkish Wikipedia page titles for ambiguous, abbreviated, or
 * idiomatic canteen dish names where literal phrasing misses the article.
 */
const WIKI_TITLE_OVERRIDES: Record<string, readonly string[]> = {
  "göbek": ["Marul"],
  "göbek salata": ["Marul"],
  "roka": ["Roka"],
  "roka salata": ["Roka"],
  "göbek/roka": ["Marul", "Roka"],
  "roka/göbek": ["Roka", "Marul"],
  "göbek/roka salata": ["Marul", "Roka"],
  "göbek/havuç salata": ["Marul", "Havuç"],
  "kırmızı lahana": ["Kırmızı lahana"],
  "kırmızı lahana salata": ["Kırmızı lahana"],
  "kırmızı lahana salata limon": ["Kırmızı lahana"],
  "yoğurtlu kırmızı lahana": ["Kırmızı lahana"],
  "havuç": ["Havuç"],
  "havuç salata": ["Havuç"],
  "çoban": ["Çoban salatası"],
  "çoban salata": ["Çoban salatası"],
  "kaşık": ["Kaşık salatası", "Çoban salatası"],
  "kaşık salata": ["Kaşık salatası", "Çoban salatası"],
  "gavurdağı": ["Gavurdağı salatası"],
  "gavurdağı salata": ["Gavurdağı salatası"],
  "amerikan salata": ["Rus salatası"],
  "zeytin salata": ["Zeytin"],
  "mısır salata": ["Mısır (bitki)"],
  "domates/salatalık söğüş": ["Salatalık", "Domates"],
  "domates salatalık söğüş": ["Salatalık", "Domates"],
  "söğüş": ["Domates", "Salatalık"],
  "kısır": ["Kısır (yemek)"],
  "türlü": ["Türlü (yemek)"],
  "mevsim türlü": ["Türlü (yemek)"],
  "etli ekmek": ["Etliekmek"],
  "hünkar beğendi": ["Hünkârbeğendi"],
  "beğendili et": ["Hünkârbeğendi"],
  "imam bayıldı": ["İmambayıldı"],
  "patlıcan musakka": ["Musakka"],
  "patates musakka": ["Musakka"],
  "musakka": ["Musakka"],
  "yaprak sarma": ["Yaprak sarması", "Sarma"],
  "zeytinyağlı yaprak sarma": ["Yaprak sarması", "Sarma"],
  "zeytinyağlı sarma": ["Yaprak sarması", "Sarma"],
  "adana böreği": ["Su böreği", "Börek"],
  "peynirli su böreği": ["Su böreği"],
  "kemalpaşa": ["Kemalpaşa tatlısı"],
  "muhallebili kemalpaşa": ["Kemalpaşa tatlısı"],
  "peynir tatlısı": ["Peynir tatlısı", "Kemalpaşa tatlısı"],
  "ekmek kadayıfı": ["Ekmek kadayıfı"],
  "muhallebi": ["Muhallebi"],
  "çikolata soslu muhallebi": ["Muhallebi"],
  "keşkül": ["Keşkül"],
  "bademli keşkül": ["Keşkül"],
  "helva": ["İrmik helvası", "Helva"],
  "irmik helva": ["İrmik helvası"],
  "irmik helvası": ["İrmik helvası"],
  "kuzu tandır": ["Tandır kebabı"],
  "islim köfte": ["Patlıcan kebabı"],
  "saç tava": ["Sac kavurma"],
  "sebze ratatuy": ["Ratatuy"],
  "taze fasulye": ["Taze fasulye (yemek)"],
  "zeytinyağlı taze fasulye": ["Taze fasulye (yemek)"],
  "kabak mücver": ["Mücver"],
  "kuru cacık": ["Cacık"],
  "semizotu salatası": ["Semizotu"],
  "hasanpaşa köfte": ["Hasanpaşa köftesi"],
  "kağıt kebabı": ["Kâğıt kebabı"],
  "izmir köfte": ["İzmir köfte"],
  "kadınbudu köfte": ["Kadınbudu köfte"],
  "pirinç pilavı": ["Pilav"],
  "şehriyeli pirinç pilavı": ["Pilav"],
  "bademli pirinç pilavı": ["Pilav"],
  "mısırlı pirinç pilavı": ["Pilav"],
  "kuş üzümlü pirinç pilavı": ["Pilav"],
  "bulgur pilavı": ["Bulgur pilavı", "Bulgur"],
  "şehriyeli bulgur pilavı": ["Bulgur pilavı", "Bulgur"],
  "tel şehriyeli bulgur pilavı": ["Bulgur pilavı", "Bulgur"],
  "sebzeli bulgur pilavı": ["Bulgur pilavı", "Bulgur"],
  "salçalı bulgur pilavı": ["Bulgur pilavı", "Bulgur"],
  "patlıcanlı bulgur pilavı": ["Bulgur pilavı", "Bulgur"],
  "et tantuni - lavaş": ["Tantuni"],
  "et tantuni": ["Tantuni"],
  "tavuk tantuni": ["Tantuni"],
  "et döner": ["Döner"],
  "tavuk döner": ["Döner"],
  "karışık turşu": ["Turşu"],
  "turşu": ["Turşu"],
  "salatalık turşu": ["Turşu"],
  "salatalık turşusu": ["Turşu"],
  "biber turşusu": ["Turşu"],
  "lahana turşusu": ["Turşu"],
  "kıbrıs tatlısı": ["Kıbrıs tatlısı"],
  "arnavut ciğeri": ["Arnavut ciğeri"],
  "süzme mercimek": ["Mercimek çorbası"],
  "ezogelin": ["Ezogelin çorbası"],
  "tarhana": ["Tarhana çorbası"],
  "yayla": ["Yayla çorbası"],
  "işkembe": ["İşkembe çorbası"],
  "lebeniye": ["Lebeniye çorbası"],
  "çeşminigar": ["Çeşminigar çorbası"],
  "çeşminigar çorba": ["Çeşminigar çorbası"],
  "ayran aşı": ["Ayran aşı çorbası", "Ayran aşı"],
  "ayran aşı çorba": ["Ayran aşı çorbası", "Ayran aşı"],
  "ayran aşı çorbası": ["Ayran aşı çorbası", "Ayran aşı"],
  "tavuk suyu": ["Tavuk çorbası"],
  "tavuk suyu çorba": ["Tavuk çorbası"],
  "kremalı tavuk suyu çorba": ["Tavuk çorbası"],
  "tavuklu şehriye çorba": ["Tavuk çorbası"],
  "şehriyeli tavuk suyu": ["Tavuk çorbası"],
  "havuçlu şehriye tavuk suyu": ["Tavuk çorbası"],
  "bafra pidesi": ["Karadeniz pidesi"],
  "kuşbaşılı pide": ["Karadeniz pidesi"],
  "kıymalı pide": ["Karadeniz pidesi"],
  "sucuklu pide": ["Karadeniz pidesi"],
  "ıspanaklı pide": ["Karadeniz pidesi"],
  "kuşbaşılı kaşarlı pide": ["Karadeniz pidesi"],
  "kuşbaşı kaşarlı pide": ["Karadeniz pidesi"],
  "kuşbaşılı sebzeli pide": ["Karadeniz pidesi"],
  "sucuklu kaşarlı pide": ["Karadeniz pidesi"],
  "kaşarlı sucuklu pide": ["Karadeniz pidesi"],
  "kaşarlı pide": ["Karadeniz pidesi"],
  "karışık pide": ["Karadeniz pidesi"],
  "pide": ["Karadeniz pidesi"],
  "makarna": ["Makarna"],
  "soslu makarna": ["Makarna"],
  "salçalı makarna": ["Makarna"],
  "peynirli makarna": ["Makarna"],
  "mantar soslu makarna": ["Makarna"],
  "pesto soslu makarna": ["Makarna"],
  "kuskus makarna": ["Kuskus", "Makarna"],
  "fırın makarna": ["Fırın makarna", "Makarna"],
  "etli kuru fasulye": ["Kuru fasulye"],
  "pastırmalı kuru fasulye": ["Kuru fasulye"],
  "kuru fasulye": ["Kuru fasulye"],
  "etli nohut": ["Nohut yemeği", "Nohut"],
  "nohut": ["Nohut yemeği", "Nohut"],
  "barbunya": ["Pilaki"],
  "barbunya pilaki": ["Pilaki"],
  "zeytinyağlı barbunya": ["Pilaki"],
  "yeşil mercimek": ["Yeşil mercimek yemeği"],
  "ezme": ["Acılı ezme", "Ezme"],
  "acısız ezme": ["Acılı ezme", "Ezme"],
  "acılı ezme": ["Acılı ezme", "Ezme"],
  "fırın sütlaç": ["Sütlaç"],
  "lotuslu magnolya": ["Magnolia (tatlı)", "Magnolya"],
  "oreolu magnolya": ["Magnolia (tatlı)", "Magnolya"],
  "çilekli magnolya": ["Magnolia (tatlı)", "Magnolya"],
  "karamelli trileçe": ["Trileçe"],
  "biber borani": ["Borani"],
  "ıspanak borani": ["Borani", "Ispanak"],
  "yoğurtlu ıspanak borani": ["Borani", "Ispanak"],
  "dana nuar": ["Sığır eti", "Kavurma"],
  "dana rosto": ["Sığır eti", "Kavurma"],
  "püreli dana rosto": ["Sığır eti", "Kavurma"],
  "tavuk ızgara": ["Tavuk eti", "Kızarmış tavuk"],
  "tavuk baget": ["Tavuk eti", "Kızarmış tavuk"],
  "tavuk pirzola": ["Tavuk eti", "Kızarmış tavuk"],
  "tavuk kanat": ["Tavuk eti", "Kızarmış tavuk"],
  "ızgara kanat": ["Tavuk eti", "Kızarmış tavuk"],
  "fırında tavuk": ["Tavuk eti", "Kızarmış tavuk"],
  "fırında tavuk but": ["Tavuk eti", "Kızarmış tavuk"],
  "fırında but": ["Tavuk eti", "Kızarmış tavuk"],
  "fırında baget": ["Tavuk eti", "Kızarmış tavuk"],
  "fırın baget": ["Tavuk eti", "Kızarmış tavuk"],
  "fırında tavuk baget": ["Tavuk eti", "Kızarmış tavuk"],
  "fırında tavuk pirzola": ["Tavuk eti", "Kızarmış tavuk"],
  "fırında tavuk ızgara": ["Tavuk eti", "Kızarmış tavuk"],
  "tavuk haşlama": ["Tavuk eti", "Kızarmış tavuk"],
  "tavuk sote": ["Tavuk eti", "Kızarmış tavuk"],
  "tavuk kavurma": ["Tavuk eti", "Kızarmış tavuk"],
  "beğendili tavuk": ["Tavuk eti", "Kızarmış tavuk"],
  "beğendili tavuk sote": ["Tavuk eti", "Kızarmış tavuk"],
  "beğendili tavuk julyen": ["Tavuk eti", "Kızarmış tavuk"],
  "tavuk şiş": ["Şiş tavuk"],
  "tavuk fajita": ["Fajita"],
  "tavuk çökertme": ["Çökertme kebabı"],
  "et sote": ["Çoban kavurma", "Kavurma"],
  "kuzu sote": ["Çoban kavurma", "Kavurma"],
  "et kavurma": ["Kavurma"],
  "çoban kavurma": ["Çoban kavurma", "Kavurma"],
  "ızgara köfte": ["Köfte"],
  "köfte ızgara": ["Köfte"],
  "fırın köfte": ["Köfte"],
  "fırında köfte patates": ["Köfte"],
  "fırın köfte - püre": ["Köfte"],
  "püre yatağında dilimli köfte": ["Köfte"],
  "püreli sıkma köfte": ["Köfte"],
  "sebzeli misket köfte": ["Köfte"],
  "misket köfte": ["Köfte"],
  "mitite köfte": ["Mitite köfte", "Köfte"],
  "ekşili köfte": ["Ekşili köfte", "Sulu köfte"],
  "pideli köfte": ["Pideli köfte", "İskender kebap"],
  "şehzade kebabı": ["Şehzade kebabı", "Kebap"],
  "sultan kebabı": ["Kebap"],
  "etli sultan kebabı": ["Kebap"],
  "sebzeli kebap": ["Kebap"],
  "zeytinyağlı brokoli": ["Brokoli"],
  "zeytinyağlı brüksel lahana": ["Brüksel lahanası"],
  "zeytinyağlı brüksel": ["Brüksel lahanası"],
  "brüksel lahana": ["Brüksel lahanası"],
  "zeytinyağlı kereviz": ["Zeytinyağlı kereviz", "Kereviz"],
  "zeytinyağlı portakallı kereviz": ["Zeytinyağlı kereviz", "Kereviz"],
  "yoğurtlu kereviz": ["Kereviz salatası", "Kereviz"],
  "zeytinyağlı kabak": ["Kabak"],
  "kabak": ["Kabak"],
  "kabak yemeği": ["Kabak"],
  "zeytinyağlı nohutlu kabak": ["Kabak"],
  "yoğurtlu kabak kızartma": ["Kabak kızartması", "Kabak"],
  "ıspanak": ["Ispanak"],
  "ıspanak yemeği": ["Ispanak"],
  "beşamelli ıspanak": ["Ispanak"],
  "nohutlu ıspanak": ["Ispanak"],
  "zeytinyağlı ıspanak": ["Ispanak"],
  "revani": ["Revani (tatlı)"],
  "baklava": ["Baklava"],
  "cevizli baklava": ["Baklava"],
  "fıstıklı baklava": ["Baklava"],
  "tulumba": ["Tulumba tatlısı"],
  "tulumba tatlısı": ["Tulumba tatlısı"],
  "kalburabastı": ["Kalburabastı"],
  "şambali": ["Şambali"],
  "lokma": ["Lokma"],
  "lokma tatlısı": ["Lokma"],
  "künefe": ["Künefe"],
  "kadayıf": ["Tel kadayıf"],
  "tel kadayıf": ["Tel kadayıf"],
  "güllaç": ["Güllaç"],
  "tavuk göğsü": ["Tavukgöğsü"],
  "kabak tatlısı": ["Kabak tatlısı"],
  "ayva tatlısı": ["Ayva tatlısı"],
  "incir uyutması": ["İncir uyutması"],
  "un helvası": ["Un helvası"],
  "ekler": ["Ekler"],
  "sufle": ["Sufle"],
  "cheesecake": ["Cheesecake"],
  "san sebastian": ["Cheesecake"],
  "bülbül yuvası": ["Bülbülyuvası"],
  "vezir parmağı": ["Kemalpaşa tatlısı"],
  "brokoli çorba": ["Kremalı brokoli çorbası"],
  "kremalı brokoli çorba": ["Kremalı brokoli çorbası"],
  "işkembe çorba": ["İşkembe çorbası"],
  "yuvalama": ["Yuvalama"],
  "yuvalama çorba": ["Yuvalama"],
  "analı kızlı": ["Analı kızlı köfte"],
  "analı kızlı çorba": ["Analı kızlı köfte"],
  "lebeniye çorba": ["Lebeniye çorbası"],
  "tutmaç çorba": ["Tutmaç çorbası"],
  "kapuska": ["Kapuska"],
  "kıymalı kapuska": ["Kapuska"],
  "sulu köfte": ["Sulu köfte"],
  "terbiyeli köfte": ["Sulu köfte"],
  "kuru köfte": ["Kuru köfte"],
  "iskender kebap": ["İskender kebap"],
  "adana kebap": ["Adana kebabı"],
  "urfa kebap": ["Adana kebabı"],
  "beyti kebap": ["Beyti kebabı"],
  "ali nazik": ["Alinazik"],
  "alinazik": ["Alinazik"],
  "patlıcan kebabı": ["Patlıcan kebabı"],
  "kuzu kapama": ["Kuzu kapama"],
  "sigara böreği": ["Sigara böreği"],
  "paçanga böreği": ["Paçanga böreği"],
  "börek": ["Börek"],
  "ıspanaklı börek": ["Börek"],
  "patatesli börek": ["Börek"],
  "peynirli börek": ["Börek"],
  "lazanya": ["Lazanya"],
  "humus": ["Humus (yemek)"],
  "muhammara": ["Muhammara"],
  "fava": ["Fava"],
  "sezar salata": ["Sezar salatası"],
  "patates kızartması": ["Patates kızartması"],
  "patates püresi": ["Patates püresi"],
  "borani": ["Borani"],
  "ayran": ["Ayran"],
  "şalgam": ["Şalgam suyu"],
  "şalgam suyu": ["Şalgam suyu"],
};

const ABBREVIATION_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // Only expand "k." before "lahana" so other initials are never guessed.
  [/(?<![\p{L}\p{N}])k\.lahana(?![\p{L}\p{N}])/gu, "kırmızı lahana"],
  [/(?<![\p{L}\p{N}])zyt\./gu, "zeytinyağlı "],
  [/(?<![\p{L}\p{N}])(?:şhr|şhrl|şhry|shr)\./gu, "şehriyeli "],
  [/(?<![\p{L}\p{N}])(?:kşr|kşrl|kaş)\./gu, "kaşarlı "],
  [/(?<![\p{L}\p{N}])kuş\./gu, "kuşbaşılı "],
  [/(?<![\p{L}\p{N}])(?:sbz|sbzl)\./gu, "sebzeli "],
  [/(?<![\p{L}\p{N}])(?:ptl|ptlcn)\./gu, "patlıcanlı "],
  [/(?<![\p{L}\p{N}])pst\./gu, "pastırmalı "],
  [/(?<![\p{L}\p{N}])(?:yğrt|ygrt|yoğ|yoğrt)\./gu, "yoğurtlu "],
  [/(?<![\p{L}\p{N}])hav\./gu, "havuçlu "],
  [/(?<![\p{L}\p{N}])szm\./gu, "süzme "],
];

const TYPO_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<![\p{L}\p{N}])zeytin yağlı(?![\p{L}\p{N}])/gu, "zeytinyağlı"],
  [/(?<![\p{L}\p{N}])kabaktarator(?![\p{L}\p{N}])/gu, "kabak tarator"],
  [/(?<![\p{L}\p{N}])arnavut çiğer[iı]?(?![\p{L}\p{N}])/gu, "arnavut ciğeri"],
  [/(?<![\p{L}\p{N}])çeşmingar(?![\p{L}\p{N}])/gu, "çeşminigar"],
  [/(?<![\p{L}\p{N}])tr[ia]liçe(?![\p{L}\p{N}])/gu, "trileçe"],
  [/(?<![\p{L}\p{N}])babaganuş(?![\p{L}\p{N}])/gu, "babagannuş"],
  [/(?<![\p{L}\p{N}])gavurdağ(?![\p{L}\p{N}])/gu, "gavurdağı"],
  [/(?<![\p{L}\p{N}])hacuç(?![\p{L}\p{N}])/gu, "havuç"],
  [/(?<![\p{L}\p{N}])limıon(?![\p{L}\p{N}])/gu, "limon"],
  [/(?<![\p{L}\p{N}])frıın(?![\p{L}\p{N}])/gu, "fırın"],
  [/(?<![\p{L}\p{N}])kıyamlı(?![\p{L}\p{N}])/gu, "kıymalı"],
  [/(?<![\p{L}\p{N}])hasanpaş(?![\p{L}\p{N}])/gu, "hasanpaşa"],
  [/(?<![\p{L}\p{N}])şehiye(?![\p{L}\p{N}])/gu, "şehriye"],
  [/(?<![\p{L}\p{N}])(?:yoğurtu|yoğrtlu|yogurtlu)(?![\p{L}\p{N}])/gu, "yoğurtlu"],
  [/(?<![\p{L}\p{N}])patlican(?![\p{L}\p{N}])/gu, "patlıcan"],
  [/(?<![\p{L}\p{N}])coban(?![\p{L}\p{N}])/gu, "çoban"],
  [/(?<![\p{L}\p{N}])karnıbahar(?![\p{L}\p{N}])/gu, "karnabahar"],
  [/(?<![\p{L}\p{N}])biber (?:baroni|boranı)(?![\p{L}\p{N}])/gu, "biber borani"],
  [/(?<![\p{L}\p{N}])ayranaşı(?![\p{L}\p{N}])/gu, "ayran aşı"],
  [/(?<![\p{L}\p{N}])bulgur pilav$/u, "bulgur pilavı"],
  [/(?<![\p{L}\p{N}])kaşık salat$/u, "kaşık salata"],
];

const LEADING_QUALIFIERS = [
  "zeytinyağlı",
  "fırında",
  "fırın",
  "yoğurtlu",
  "soslu",
  "salçalı",
  "kremalı",
  "süzme",
  "köz",
  "etli",
  "pastırmalı",
  "sebzeli",
  "şehriyeli",
  "patlıcanlı",
  "cevizli",
  "bademli",
  "mısırlı",
  "portakallı",
  "nohutlu",
  "muhallebili",
  "beşamelli",
  "karamelli",
  "kıymalı",
] as const;

const SUFFIX_RULES: ReadonlyArray<readonly [RegExp, string[]]> = [
  [/ çorba$/u, [" çorbası"]],
  [/ salata$/u, [" salatası"]],
  [/ köfte$/u, [" köftesi", " köfte"]],
  [/ börek$/u, [" böreği"]],
  [/ kebap$/u, [" kebabı"]],
  [/ helva$/u, [" helvası"]],
  [/ dolma$/u, [" dolması"]],
  [/ pilav$/u, [" pilavı"]],
];

export interface WikipediaLookupPlan {
  key: string;
  slug: string;
  displayName: string;
  commonsFiles: string[];
  exactTitles: string[];
  enTitles: string[];
  searchQueries: string[];
  skipReason?: "generic";
}

function collapseSpaces(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

const MAX_NORMALIZE_CACHE = 500;
const normalizeCache = new Map<string, string>();

export function isGenericMealKey(canonicalKey: string): boolean {
  return !canonicalKey || GENERIC_MEAL_KEYS.has(canonicalKey);
}

/**
 * Normalizes a Turkish meal name for commentary matching and image lookup
 * without mutating the source text shown in UI presentation.
 */
export function normalizeMealLookupKey(name: string): string {
  const cached = normalizeCache.get(name);
  if (cached !== undefined) return cached;

  let value = collapseSpaces(name.normalize("NFC")).toLocaleLowerCase(TURKISH_LOCALE);
  value = value
    .replace(/^vjt\.\s*/u, "")
    .replace(/\(\s*seç\.?\s*\)/gu, " ")
    .replace(/\s*\/\s*/gu, "/")
    .replace(/\s*-\s*/gu, " - ")
    .replace(/\s*\.\s*/gu, ".");

  value = collapseSpaces(value);
  if (value.includes(".")) {
    for (const [pattern, replacement] of ABBREVIATION_RULES) {
      value = value.replace(pattern, replacement);
    }
    value = collapseSpaces(value);
  }
  for (const [pattern, replacement] of TYPO_RULES) {
    value = value.replace(pattern, replacement);
  }
  const normalized = collapseSpaces(value);
  if (normalizeCache.size >= MAX_NORMALIZE_CACHE) {
    const oldestKey = normalizeCache.keys().next().value;
    if (oldestKey !== undefined) normalizeCache.delete(oldestKey);
  }
  normalizeCache.set(name, normalized);
  return normalized;
}

/**
 * Converts a canonical meal key to an ASCII, filename-safe slug.
 */
export function toMealSlug(canonicalKey: string): string {
  const ascii = canonicalKey
    .normalize("NFC")
    .toLocaleLowerCase(TURKISH_LOCALE)
    .replace(/ç/gu, "c")
    .replace(/ğ/gu, "g")
    .replace(/ı/gu, "i")
    .replace(/i̇/gu, "i")
    .replace(/ö/gu, "o")
    .replace(/ş/gu, "s")
    .replace(/ü/gu, "u")
    .replace(/â/gu, "a")
    .replace(/î/gu, "i")
    .replace(/û/gu, "u")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

  return ascii
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "") || "meal";
}

function formatMealTitleCase(canonicalKey: string): string {
  return canonicalKey.replace(/\p{L}+/gu, (word) => (
    word[0].toLocaleUpperCase(TURKISH_LOCALE) + word.slice(1)
  ));
}

function toWikiSentenceCase(phrase: string): string {
  const trimmed = collapseSpaces(phrase);
  if (!trimmed) return "";
  return trimmed[0].toLocaleUpperCase(TURKISH_LOCALE) + trimmed.slice(1);
}

function addUnique(target: string[], candidate: string) {
  const cleaned = collapseSpaces(candidate);
  if (cleaned && !target.includes(cleaned)) {
    target.push(cleaned);
  }
}

function expandDishTitleVariants(canonicalPhrase: string): string[] {
  const variants: string[] = [];
  for (const [pattern, replacements] of SUFFIX_RULES) {
    if (pattern.test(canonicalPhrase)) {
      for (const replacement of replacements) {
        addUnique(variants, toWikiSentenceCase(canonicalPhrase.replace(pattern, replacement)));
      }
    }
  }
  addUnique(variants, toWikiSentenceCase(canonicalPhrase));
  return variants;
}

/**
 * Progressively strips leading Turkish dish qualifiers (such as "kremalı", "kıymalı",
 * "fırında") to produce fallback lookup keys from specific to base dish.
 */
export function stripLeadingQualifierChain(canonicalKey: string): string[] {
  const results: string[] = [];
  let current = canonicalKey;
  while (true) {
    const matched = LEADING_QUALIFIERS.find((prefix) => current.startsWith(`${prefix} `));
    if (!matched) break;
    current = current.slice(matched.length + 1).trim();
    if (current) results.push(current);
  }
  return results;
}

/**
 * Builds deterministic Turkish Wikipedia candidate titles and fallback search
 * queries for a raw or normalized meal name.
 */
export function planWikipediaLookup(rawName: string): WikipediaLookupPlan {
  const key = normalizeMealLookupKey(rawName);
  const slug = toMealSlug(key);
  const displayName = formatMealTitleCase(key);

  if (isGenericMealKey(key)) {
    return {
      key,
      slug,
      displayName,
      commonsFiles: [],
      exactTitles: [],
      enTitles: [],
      searchQueries: [],
      skipReason: "generic",
    };
  }

  const commonsFiles: string[] = [];
  const exactTitles: string[] = [];
  const enTitles: string[] = [];
  const searchQueries: string[] = [];

  for (const file of COMMONS_FILE_OVERRIDES[key] ?? []) {
    addUnique(commonsFiles, file);
  }

  for (const enTitle of EN_WIKI_OVERRIDES[key] ?? []) {
    addUnique(enTitles, enTitle);
  }

  for (const override of WIKI_TITLE_OVERRIDES[key] ?? []) {
    addUnique(exactTitles, override);
  }

  if (!EN_WIKI_OVERRIDES[key]) {
    for (const variant of expandDishTitleVariants(key)) {
      addUnique(exactTitles, variant);
    }

    if (key.includes("/")) {
      for (const part of key.split("/")) {
        const cleanedPart = collapseSpaces(part.replace(/ salata$/u, ""));
        if (cleanedPart) {
          for (const variant of expandDishTitleVariants(cleanedPart)) {
            addUnique(exactTitles, variant);
          }
          addUnique(searchQueries, toWikiSentenceCase(cleanedPart));
        }
      }
    }

    if (key.includes(" - ")) {
      const [head] = key.split(" - ");
      if (head) {
        for (const variant of expandDishTitleVariants(head)) {
          addUnique(exactTitles, variant);
        }
        addUnique(searchQueries, toWikiSentenceCase(head));
      }
    }

    for (const stripped of stripLeadingQualifierChain(key)) {
      for (const override of WIKI_TITLE_OVERRIDES[stripped] ?? []) {
        addUnique(exactTitles, override);
      }
      for (const variant of expandDishTitleVariants(stripped)) {
        addUnique(exactTitles, variant);
      }
    }
  }

  addUnique(searchQueries, exactTitles[0] ?? toWikiSentenceCase(key));
  addUnique(searchQueries, toWikiSentenceCase(key));
  const strippedList = stripLeadingQualifierChain(key);
  if (strippedList.length > 0) {
    addUnique(searchQueries, toWikiSentenceCase(strippedList[0]));
  }

  return {
    key,
    slug,
    displayName,
    commonsFiles,
    exactTitles,
    enTitles,
    searchQueries,
  };
}
