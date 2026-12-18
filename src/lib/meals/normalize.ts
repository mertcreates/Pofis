const TURKISH_LOCALE = "tr-TR";

const GENERIC_MEAL_KEYS = new Set([
  "tatlı",
  "karışık yeşillik",
]);

const ABBREVIATION_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // Only expand "k." before "lahana" and "mercimek" so other initials are never guessed.
  [/(?<![\p{L}\p{N}])k\.lahana(?![\p{L}\p{N}])/gu, "kırmızı lahana"],
  [/(?<![\p{L}\p{N}])k\.mercimek(?![\p{L}\p{N}])/gu, "kırmızı mercimek"],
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
  [/(?<![\p{L}\p{N}])terb\./gu, "terbiyeli "],
];

const TYPO_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<![\p{L}\p{N}])zeytin yağlı(?![\p{L}\p{N}])/gu, "zeytinyağlı"],
  [/(?<![\p{L}\p{N}])kabaktarator(?![\p{L}\p{N}])/gu, "kabak tarator"],
  [/(?<![\p{L}\p{N}])mantarçorba(?![\p{L}\p{N}])/gu, "mantar çorba"],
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
  [/(?<![\p{L}\p{N}])kabuska(?![\p{L}\p{N}])/gu, "kapuska"],
  [/(?<![\p{L}\p{N}])vejeteryan(?![\p{L}\p{N}])/gu, "vejetaryen"],
  [/(?<![\p{L}\p{N}])ıceberg(?![\p{L}\p{N}])/gu, "iceberg"],
  [/(?<![\p{L}\p{N}])zyt(?![\p{L}\p{N}])/gu, "zeytinyağlı"],
  [/(?<![\p{L}\p{N}])bulgur pilav$/u, "bulgur pilavı"],
  [/(?<![\p{L}\p{N}])kaşık salat$/u, "kaşık salata"],
];

const LEADING_QUALIFIERS = [
  "ev yapımı",
  "el yapımı",
  "mevsim",
  "zeytinyağlı",
  "etsiz",
  "vejetaryen",
  "fırında",
  "fırın",
  "yoğurtlu",
  "soslu",
  "salçalı",
  "kremalı",
  "süzme",
  "terbiyeli",
  "tereyağlı",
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

const LEADING_USULU_PATTERN = /^[\p{L}]+\s+usulü\s+/u;
const TRAILING_SERVING_MODIFIER_PATTERN =
  /\s+(?:yumurtalı|yumurtasız|acılı|acısız|soğanlı|soğansız|sarımsaklı|sarımsaksız|limonlu|limonsuz|yoğurtlu|yoğurtsuz|sossuz)$/u;

const TURKISH_SUFFIX_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["çorba", "çorbası"],
  ["salata", "salatası"],
  ["köfte", "köftesi"],
  ["kebap", "kebabı"],
  ["börek", "böreği"],
  ["pilav", "pilavı"],
  ["dolma", "dolması"],
  ["sarma", "sarması"],
  ["kızartma", "kızartması"],
  ["turşu", "turşusu"],
  ["helva", "helvası"],
  ["tatlı", "tatlısı"],
  ["pide", "pidesi"],
  ["balık", "balığı"],
  ["ezme", "ezmesi"],
  ["püre", "püresi"],
  ["ekmek", "ekmeği"],
  ["tava", "tavası"],
  ["sote", "sotesi"],
  ["kavurma", "kavurması"],
  ["haşlama", "haşlaması"],
  ["güveç", "güveci"],
  ["oturtma", "oturtması"],
  ["musakka", "musakkası"],
  ["makarna", "makarnası"],
  ["piyaz", "piyazı"],
];

const NON_STEW_STEMS = new Set([
  "içecek",
  "meşrubat",
  "meyve",
  "patates",
  "havuç",
  "göbek",
  "roka",
  "tere",
  "limon",
  "çoban",
  "kaşık",
  "söğüş",
]);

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
    .replace(/^vjt(?:\.\s*|\s+)/u, "")
    .replace(/\([^)]*\)/gu, " ")
    .replace(/\s*\/\s*/gu, "/")
    .replace(/(?<![\p{L}\p{N}])([\p{L}]{2,})(?:l[ıiuü]\/\1s[ıiuü]z|s[ıiuü]z\/\1l[ıiuü])(?![\p{L}\p{N}])/gu, " ")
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
 * Progressively strips leading Turkish dish qualifiers (such as "kremalı", "kıymalı",
 * "fırında") to produce fallback lookup keys from specific to base dish.
 */
export function stripLeadingQualifierChain(canonicalKey: string): string[] {
  const results: string[] = [];
  const pushUnique = (candidate: string) => {
    if (candidate && candidate !== canonicalKey && !results.includes(candidate)) {
      results.push(candidate);
    }
  };

  let current = canonicalKey;
  while (true) {
    const matched = LEADING_QUALIFIERS.find((prefix) => current.startsWith(`${prefix} `));
    if (matched) {
      current = current.slice(matched.length + 1).trim();
      pushUnique(current);
      continue;
    }
    const usuluMatch = LEADING_USULU_PATTERN.exec(current);
    if (usuluMatch) {
      current = current.slice(usuluMatch[0].length).trim();
      pushUnique(current);
      continue;
    }
    break;
  }

  for (const base of [canonicalKey, ...results]) {
    let trimmed = base;
    while (TRAILING_SERVING_MODIFIER_PATTERN.test(trimmed)) {
      trimmed = trimmed.replace(TRAILING_SERVING_MODIFIER_PATTERN, "").trim();
      pushUnique(trimmed);
    }
  }
  return results;
}

/**
 * Expands a normalized dish key with bidirectional Turkish possessive suffix pairs
 * (e.g. "tarhana çorbası" <-> "tarhana çorba") and strips trailing "yemeği"/"yemek"
 * on non-salad stems while preserving exact-key priority first.
 */
export function expandDishSuffixVariants(canonicalKey: string): string[] {
  const variants = [canonicalKey];
  const pushUnique = (candidate: string) => {
    if (candidate && !variants.includes(candidate)) {
      variants.push(candidate);
    }
  };
  const appendSuffixSwaps = (phrase: string) => {
    for (const [bare, possessive] of TURKISH_SUFFIX_PAIRS) {
      if (phrase.endsWith(` ${possessive}`)) {
        pushUnique(phrase.slice(0, -possessive.length) + bare);
      } else if (phrase.endsWith(` ${bare}`)) {
        pushUnique(phrase.slice(0, -bare.length) + possessive);
      }
    }
  };

  appendSuffixSwaps(canonicalKey);
  if (/ yeme(?:ği|k)$/u.test(canonicalKey)) {
    const stem = canonicalKey.replace(/ yeme(?:ği|k)$/u, "").trim();
    if (stem && !isGenericMealKey(stem) && !NON_STEW_STEMS.has(stem)) {
      pushUnique(stem);
      appendSuffixSwaps(stem);
    }
  }
  return variants;
}
