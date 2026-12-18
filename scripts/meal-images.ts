import { copyFile, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import sharp from "sharp";
import freqs from "../data/meals/frequencies.json";
import { foods } from "../src/lib/meals/commentary/foods";
import { isGenericMealKey, normalizeMealLookupKey } from "../src/lib/meals/normalize";

interface GridDef {
  id: string;
  category: string;
  slots: Array<string | null>;
  cropBox?: { left: number; top: number; width: number; height: number };
}

interface AssetDef {
  title: string;
  dishes: string[];
  prompt: string;
  meat?: boolean;
  vegetarianFallback?: string;
}

interface DishCatalogManifest {
  style: string;
  aspectRatio: string;
  tileSize: { width: number; height: number };
  insetPct: number;
  webpQuality: number;
  grids: GridDef[];
  standalone?: string[];
  assets: Record<string, AssetDef>;
}

interface PublishedAssetRecord {
  file: string;
  src: string;
  bytes: number;
  meat?: boolean;
  vegetarianFallback?: string;
}

interface PublishedCatalogFile {
  generatedAt: string;
  style: string;
  assets: Record<string, PublishedAssetRecord>;
  dishes: Record<string, string>;
}

const MANIFEST_PATH = resolve(import.meta.dir, "../data/meals/dish-catalog.json");
const WORK_DIR = resolve(import.meta.dir, "../work/meal-images");
const RAW_DIR = resolve(WORK_DIR, "raw");
const TILES_DIR = resolve(WORK_DIR, "tiles");
const SHEETS_DIR = resolve(WORK_DIR, "sheets");
const PUBLIC_MEALS_DIR = resolve(import.meta.dir, "../public/meals");
const IMAGE_CATALOG_PATH = resolve(import.meta.dir, "../src/lib/meals/image-catalog.json");

function parseFlags(args: string[]): Map<string, string | true> {
  const flags = new Map<string, string | true>();
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(key, next);
      i++;
    } else {
      flags.set(key, true);
    }
  }
  return flags;
}

function getStringFlag(flags: Map<string, string | true>, key: string): string | undefined {
  const val = flags.get(key);
  return typeof val === "string" ? val : undefined;
}

async function readManifest(): Promise<DishCatalogManifest> {
  return JSON.parse(await readFile(MANIFEST_PATH, "utf8")) as DishCatalogManifest;
}

async function writeJsonAtomic(targetPath: string, value: unknown): Promise<void> {
  const tmpPath = `${targetPath}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(tmpPath, targetPath);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (process.platform !== "win32" || !["EPERM", "EACCES"].includes(code ?? "") || attempt >= 4) {
        throw error;
      }
      await Bun.sleep(50 * 2 ** attempt);
    }
  }
}

function validateManifestData(manifest: DishCatalogManifest): {
  issues: string[];
  dishToAsset: Map<string, string>;
} {
  const issues: string[] = [];
  const assetIds = Object.keys(manifest.assets);
  const dishToAsset = new Map<string, string>();
  const assigned = new Map<string, string[]>();

  for (const grid of manifest.grids) {
    if (grid.slots.length !== 9) {
      issues.push(`${grid.id}: slot sayısı 9 değil (${grid.slots.length})`);
    }
    if (grid.id !== "grid-00-poc" && grid.slots.some((slot) => !slot)) {
      issues.push(`${grid.id}: boş (null) hücre var`);
    }
    for (const slot of grid.slots) {
      if (!slot) continue;
      if (!manifest.assets[slot]) {
        issues.push(`${grid.id}: tanımsız asset "${slot}"`);
      }
      assigned.set(slot, [...(assigned.get(slot) ?? []), grid.id]);
    }
  }

  for (const id of manifest.standalone ?? []) {
    if (!manifest.assets[id]) {
      issues.push(`standalone: tanımsız asset "${id}"`);
    }
    assigned.set(id, [...(assigned.get(id) ?? []), "standalone"]);
  }

  for (const id of assetIds) {
    const grids = assigned.get(id) ?? [];
    if (grids.length === 0) issues.push(`Hiçbir grid'e atanmamış asset: ${id}`);
    if (grids.length > 1) issues.push(`Birden fazla konumda yinelenen asset (${id}): ${grids.join(", ")}`);

    const def = manifest.assets[id];
    if (!def.dishes.length) issues.push(`${id}: dishes listesi boş`);
    if (!def.prompt.trim()) issues.push(`${id}: görsel tarifi (prompt) boş`);
    if (def.vegetarianFallback !== undefined) {
      if (def.vegetarianFallback === id) {
        issues.push(`${id}: vegetarianFallback kendine işaret edemez`);
      } else {
        const fbDef = manifest.assets[def.vegetarianFallback];
        if (!fbDef) {
          issues.push(`${id}: tanımsız vegetarianFallback "${def.vegetarianFallback}"`);
        } else if (fbDef.meat) {
          issues.push(`${id}: vegetarianFallback "${def.vegetarianFallback}" meat=true olamaz`);
        }
      }
    }

    for (const rawDish of def.dishes) {
      const key = normalizeMealLookupKey(rawDish);
      if (!key) issues.push(`${id}: boş dish anahtarı`);
      if (key !== rawDish) issues.push(`${id}: normalleştirilmemiş anahtar "${rawDish}" -> "${key}"`);
      const prev = dishToAsset.get(key);
      if (prev) issues.push(`Yinelenen dish anahtarı "${key}": ${prev} ve ${id}`);
      dishToAsset.set(key, id);
    }
  }

  const freqItems = ((freqs as { items?: Array<{ name?: string; key?: string }> }).items ?? []);
  for (const item of freqItems) {
    const key = normalizeMealLookupKey(item.key ?? item.name ?? "");
    if (key && !isGenericMealKey(key) && !dishToAsset.has(key)) {
      issues.push(`frequencies.json eksiği: ${key}`);
    }
  }

  for (const name of Object.values(foods).flat()) {
    const key = normalizeMealLookupKey(name);
    if (key && !isGenericMealKey(key) && !dishToAsset.has(key)) {
      issues.push(`foods.ts eksiği: ${key}`);
    }
  }

  return { issues, dishToAsset };
}

async function runValidate(flags: Map<string, string | true>) {
  const manifest = await readManifest();
  const { issues, dishToAsset } = validateManifestData(manifest);
  const manifestOnly = flags.has("manifest-only");

  if (!manifestOnly) {
    let published: PublishedCatalogFile | null = null;
    try {
      published = JSON.parse(await readFile(IMAGE_CATALOG_PATH, "utf8")) as PublishedCatalogFile;
    } catch {
      issues.push(`Eksik veya okunamayan ${IMAGE_CATALOG_PATH}`);
    }

    if (published) {
      const assetIds = Object.keys(manifest.assets);
      for (const id of assetIds) {
        const def = manifest.assets[id]!;
        const rec = published.assets[id];
        if (!rec) {
          issues.push(`image-catalog.json eksik asset: ${id}`);
          continue;
        }
        const expectedFile = `${id}.webp`;
        if (rec.file !== expectedFile || rec.src !== `/meals/${expectedFile}`) {
          issues.push(`${id}: geçersiz dosya/src kaydı (${rec.file}, ${rec.src})`);
        }
        if (Boolean(rec.meat) !== Boolean(def.meat)) {
          issues.push(`${id}: meat bayrağı uyumsuz (${String(rec.meat)} !== ${String(def.meat)})`);
        }
        if ((rec.vegetarianFallback ?? undefined) !== (def.vegetarianFallback ?? undefined)) {
          issues.push(
            `${id}: vegetarianFallback uyumsuz (${String(rec.vegetarianFallback)} !== ${String(def.vegetarianFallback)})`,
          );
        }
        const diskPath = resolve(PUBLIC_MEALS_DIR, rec.file);
        try {
          const st = await stat(diskPath);
          if (st.size <= 0) issues.push(`Boş WebP dosyası: ${diskPath}`);
        } catch {
          issues.push(`Eksik WebP dosyası: ${diskPath}`);
        }
      }

      const diskFiles = (await readdir(PUBLIC_MEALS_DIR)).filter((name) => name.endsWith(".webp"));
      const expectedFiles = new Set(assetIds.map((id) => `${id}.webp`));
      for (const file of diskFiles) {
        if (!expectedFiles.has(file)) {
          issues.push(`Yetim (manifest dışı) WebP dosyası: ${file}`);
        }
      }

      for (const [key, assetId] of dishToAsset) {
        if (published.dishes[key] !== assetId) {
          issues.push(`image-catalog.json dish uyumsuzluğu "${key}": ${published.dishes[key]} !== ${assetId}`);
        }
      }
      if (Object.keys(published.dishes).length !== dishToAsset.size) {
        issues.push(
          `image-catalog.json dish sayısı uyumsuz: ${Object.keys(published.dishes).length} !== ${dishToAsset.size}`,
        );
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: manifestOnly ? "manifest-only" : "full",
        style: manifest.style,
        assets: Object.keys(manifest.assets).length,
        dishes: dishToAsset.size,
        grids: manifest.grids.length,
        standalone: (manifest.standalone ?? []).length,
        issuesCount: issues.length,
        issues: issues.slice(0, 30),
      },
      null,
      2,
    ),
  );
  if (issues.length > 0) process.exitCode = 1;
}

function buildGridPrompt(manifest: DishCatalogManifest, grid: GridDef): string {
  const rowNames = ["Row 1, Col 1 (Top-Left)", "Row 1, Col 2 (Top-Center)", "Row 1, Col 3 (Top-Right)",
    "Row 2, Col 1 (Middle-Left)", "Row 2, Col 2 (Center)", "Row 2, Col 3 (Middle-Right)",
    "Row 3, Col 1 (Bottom-Left)", "Row 3, Col 2 (Bottom-Center)", "Row 3, Col 3 (Bottom-Right)"];
  const lines = grid.slots.map((id, idx) => {
    const prompt = id ? manifest.assets[id]?.prompt ?? id : "Empty warm stone tabletop tile matching grid background";
    return `- ${rowNames[idx]}: ${prompt}`;
  });
  return [
    `GRID ${grid.id} — ${grid.category}`,
    `Create a single edge-to-edge 4:3 photograph (aspect ratio 4:3) composed as a strict, mathematically uniform 3x3 grid (3 columns x 3 equal rows, separated only by crisp 2px neutral warm-gray #d8d2c9 hairline dividers, zero outer border or margin around the 3x3 grid).`,
    ``,
    `VISUAL STYLE (LOCKED — Style A: Warm Turkish Lokanta Studio Photography):`,
    `- Consistent 35-degree high-angle editorial Turkish food photography in soft, diffused natural window daylight coming from upper-left.`,
    `- Every dish is served in a matching matte warm off-white stoneware plate or bowl (#f6f2eb) resting on a uniform matte warm-beige/stone tabletop (#e7e1d9), with soft natural shadows and rich authentic food textures.`,
    `- Each plate/bowl is centered cleanly inside its cell with ~10-12% clean empty tabletop breathing room on all 4 sides so no food touches any divider line.`,
    `- STRICTLY FORBIDDEN: ZERO text, ZERO numbers, ZERO dish names, ZERO labels, ZERO watermarks, ZERO logos, ZERO hands, ZERO menus, ZERO extra props/clutter. Only the plate/bowl with authentic Turkish canteen/lokanta food.`,
    ``,
    `EXACT 9 TURKISH DISHES (Row-major order: Top-Left to Bottom-Right):`,
    ...lines,
  ].join("\n");
}

function buildSinglePrompt(manifest: DishCatalogManifest, assetId: string): string {
  const def = manifest.assets[assetId];
  if (!def) throw new Error(`Tanımsız asset: ${assetId}`);
  return [
    `SINGLE ${assetId} — ${def.title}`,
    `Create a single 4:3 photograph (NOT a grid, zero divider lines, zero outer border).`,
    ``,
    `VISUAL STYLE (LOCKED — Style A: Warm Turkish Lokanta Studio Photography):`,
    `- Consistent 35-degree high-angle editorial Turkish food photography in soft, diffused natural window daylight coming from upper-left.`,
    `- Matching matte warm off-white stoneware plate/bowl (#f6f2eb) resting on a uniform matte warm-beige/stone tabletop (#e7e1d9), with soft natural shadows and rich authentic food textures.`,
    `- Clean warm-beige tabletop breathing room (~10-12%) around all outer edges.`,
    `- STRICTLY FORBIDDEN: ZERO text, ZERO numbers, ZERO dish names, ZERO labels, ZERO watermarks, ZERO logos, ZERO hands, ZERO menus, ZERO extra clutter.`,
    ``,
    `DISH: ${def.prompt}`,
  ].join("\n");
}

async function runPrompts(flags: Map<string, string | true>) {
  const manifest = await readManifest();
  const singleId = getStringFlag(flags, "single");
  if (singleId) {
    console.log("=================================================================");
    console.log(buildSinglePrompt(manifest, singleId));
    console.log();
    return;
  }
  const gridFilter = getStringFlag(flags, "grid");
  const targets = gridFilter
    ? manifest.grids.filter((g) => g.id === gridFilter)
    : manifest.grids.filter((g) => g.id !== "grid-00-poc");

  if (targets.length === 0) {
    throw new Error(`Grid bulunamadı: ${gridFilter}`);
  }
  for (const grid of targets) {
    console.log("=================================================================");
    console.log(buildGridPrompt(manifest, grid));
    console.log();
  }
}

async function runSlice(flags: Map<string, string | true>) {
  const manifest = await readManifest();
  await mkdir(TILES_DIR, { recursive: true });

  const insetFlag = getStringFlag(flags, "inset");
  const insetPct = insetFlag ? Number(insetFlag) : manifest.insetPct;
  const singleId = getStringFlag(flags, "single");
  const fileOverride = getStringFlag(flags, "file");
  const onlyRaw = getStringFlag(flags, "only");
  const onlySet = onlyRaw ? new Set(onlyRaw.split(",").map((s) => s.trim()).filter(Boolean)) : null;

  if (singleId) {
    if (!manifest.assets[singleId]) throw new Error(`Tanımsız asset: ${singleId}`);
    if (!fileOverride) throw new Error(`--single ile birlikte --file <yol> gereklidir.`);
    const outPath = resolve(TILES_DIR, `${singleId}.webp`);
    await sharp(fileOverride)
      .rotate()
      .resize(manifest.tileSize.width, manifest.tileSize.height, { fit: "cover", position: "centre" })
      .webp({ quality: manifest.webpQuality })
      .toFile(outPath);
    const info = await stat(outPath);
    console.log(`SLICE SINGLE: ${singleId}.webp (${info.size} bytes)`);
    return;
  }

  const gridId = getStringFlag(flags, "grid");
  if (!gridId) throw new Error("--grid <id> veya --single <assetId> belirtin.");
  const grid = manifest.grids.find((g) => g.id === gridId);
  if (!grid) throw new Error(`Grid bulunamadı: ${gridId}`);

  const srcPath = resolve(fileOverride ?? resolve(RAW_DIR, `${gridId}.jpg`));
  const baseBuffer = await sharp(srcPath).rotate().toBuffer();
  const baseMeta = await sharp(baseBuffer).metadata();
  const baseW = baseMeta.width ?? 0;
  const baseH = baseMeta.height ?? 0;
  if (!baseW || !baseH) throw new Error(`Görsel boyutları okunamadı: ${srcPath}`);

  let workBuffer = baseBuffer;
  let workW = baseW;
  let workH = baseH;
  if (grid.cropBox) {
    workBuffer = await sharp(baseBuffer).extract(grid.cropBox).toBuffer();
    workW = grid.cropBox.width;
    workH = grid.cropBox.height;
  }

  const ratio = workW / workH;
  if (Math.abs(ratio - 4 / 3) > 0.12) {
    throw new Error(`${gridId}: en-boy oranı 4:3 (~1.333) değil: ${workW}x${workH} (${ratio.toFixed(3)})`);
  }

  const cellW = workW / 3;
  const cellH = workH / 3;
  const results: Array<{ slot: number; assetId: string; bytes: number }> = [];

  for (let slot = 0; slot < 9; slot++) {
    const assetId = grid.slots[slot];
    if (!assetId) continue;
    if (onlySet && !onlySet.has(assetId)) continue;

    const col = slot % 3;
    const row = Math.floor(slot / 3);
    const x0 = col * cellW;
    const y0 = row * cellH;
    const left = Math.max(0, Math.round(x0 + cellW * insetPct));
    const top = Math.max(0, Math.round(y0 + cellH * insetPct));
    const width = Math.min(workW - left, Math.round(cellW * (1 - 2 * insetPct)));
    const height = Math.min(workH - top, Math.round(cellH * (1 - 2 * insetPct)));

    const outPath = resolve(TILES_DIR, `${assetId}.webp`);
    await sharp(workBuffer)
      .extract({ left, top, width, height })
      .resize(manifest.tileSize.width, manifest.tileSize.height, { fit: "cover", position: "centre" })
      .webp({ quality: manifest.webpQuality })
      .toFile(outPath);

    const info = await stat(outPath);
    results.push({ slot, assetId, bytes: info.size });
  }

  console.log(JSON.stringify({ gridId, source: basename(srcPath), dimensions: `${workW}x${workH}`, sliced: results }, null, 2));
}

function escapeXml(text: string): string {
  return text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

async function runSheets(flags: Map<string, string | true>) {
  const manifest = await readManifest();
  await mkdir(SHEETS_DIR, { recursive: true });

  const oldFiles = await readdir(SHEETS_DIR);
  for (const f of oldFiles) {
    if (/^sheet-\d+\.png$/u.test(f)) await unlink(resolve(SHEETS_DIR, f));
  }

  const gridFilter = getStringFlag(flags, "grid");
  const allIds = gridFilter
    ? (manifest.grids.find((g) => g.id === gridFilter)?.slots.filter((s): s is string => Boolean(s)) ?? [])
    : Object.keys(manifest.assets);

  const presentIds: string[] = [];
  for (const id of allIds) {
    try {
      const st = await stat(resolve(TILES_DIR, `${id}.webp`));
      if (st.size > 0) presentIds.push(id);
    } catch {
      // Skip unsliced tiles cleanly when inspecting partial waves.
    }
  }
  if (presentIds.length === 0) {
    throw new Error(`${TILES_DIR} içinde kesilmiş .webp bulunamadı.`);
  }

  const cols = 6;
  const rows = 5;
  const perSheet = cols * rows;
  const pad = 16;
  const tileW = 280;
  const tileH = 210;
  const labelH = 44;
  const cellW = tileW;
  const cellH = tileH + labelH;
  const numSheets = Math.ceil(presentIds.length / perSheet);
  const written: Array<{ file: string; tiles: number }> = [];

  for (let s = 0; s < numSheets; s++) {
    const chunk = presentIds.slice(s * perSheet, (s + 1) * perSheet);
    const sheetRows = Math.ceil(chunk.length / cols);
    const canvasW = pad + cols * (cellW + pad);
    const canvasH = pad + sheetRows * (cellH + pad);
    const composites: sharp.OverlayOptions[] = [];
    const svgBoxes: string[] = [];

    for (let idx = 0; idx < chunk.length; idx++) {
      const id = chunk[idx];
      const def = manifest.assets[id];
      const globalNum = s * perSheet + idx + 1;
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = pad + c * (cellW + pad);
      const y = pad + r * (cellH + pad);

      composites.push({
        input: await sharp(resolve(TILES_DIR, `${id}.webp`)).png().toBuffer(),
        left: x,
        top: y,
      });

      const title = escapeXml(`#${String(globalNum).padStart(3, "0")} ${def.title}`);
      const slug = escapeXml(id);
      svgBoxes.push(
        `<rect x="${x}" y="${y + tileH}" width="${tileW}" height="${labelH}" fill="#262832" rx="4"/>`,
        `<text x="${x + 8}" y="${y + tileH + 17}" fill="#f5f5f7" font-family="Arial, sans-serif" font-size="13" font-weight="bold">${title}</text>`,
        `<text x="${x + 8}" y="${y + tileH + 34}" fill="#9ca3b8" font-family="Consolas, monospace" font-size="11">${slug}</text>`,
      );
    }

    const overlaySvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}">${svgBoxes.join("")}</svg>`,
    );
    composites.push({ input: overlaySvg, left: 0, top: 0 });

    const outFile = resolve(SHEETS_DIR, `sheet-${String(s + 1).padStart(2, "0")}.png`);
    await sharp({
      create: { width: canvasW, height: canvasH, channels: 4, background: { r: 22, g: 24, b: 30, alpha: 1 } },
    })
      .composite(composites)
      .png()
      .toFile(outFile);
    written.push({ file: outFile, tiles: chunk.length });
  }

  console.log(JSON.stringify({ totalTiles: presentIds.length, sheets: written }, null, 2));
}

async function runPublish() {
  const manifest = await readManifest();
  const { issues, dishToAsset } = validateManifestData(manifest);
  if (issues.length > 0) {
    throw new Error(`Manifest doğrulaması başarısız:\n${issues.slice(0, 15).join("\n")}`);
  }

  const assetIds = Object.keys(manifest.assets);
  const sourcePaths = new Map<string, string>();
  const missingTiles: string[] = [];
  for (const id of assetIds) {
    const fileName = `${id}.webp`;
    let resolvedPath: string | null = null;
    for (const candidate of [resolve(TILES_DIR, fileName), resolve(PUBLIC_MEALS_DIR, fileName)]) {
      try {
        const st = await stat(candidate);
        if (st.size > 0) {
          resolvedPath = candidate;
          break;
        }
      } catch {
        // Ignore missing candidate so incremental publishes reuse existing public WebPs.
      }
    }
    if (resolvedPath) sourcePaths.set(id, resolvedPath);
    else missingTiles.push(id);
  }
  if (missingTiles.length > 0) {
    throw new Error(`Eksik veya boş tile var (${missingTiles.length}): ${missingTiles.slice(0, 15).join(", ")}`);
  }

  await mkdir(PUBLIC_MEALS_DIR, { recursive: true });
  const expectedFiles = new Set(assetIds.map((id) => `${id}.webp`));
  for (const file of await readdir(PUBLIC_MEALS_DIR)) {
    if (file.endsWith(".webp") && !expectedFiles.has(file)) {
      await unlink(resolve(PUBLIC_MEALS_DIR, file));
    }
  }

  const assets: Record<string, PublishedAssetRecord> = {};
  let totalBytes = 0;
  for (const id of assetIds) {
    const fileName = `${id}.webp`;
    const srcTile = sourcePaths.get(id)!;
    const dstTile = resolve(PUBLIC_MEALS_DIR, fileName);
    if (srcTile !== dstTile) {
      await copyFile(srcTile, dstTile);
    }
    const def = manifest.assets[id]!;
    const st = await stat(dstTile);
    totalBytes += st.size;
    assets[id] = {
      file: fileName,
      src: `/meals/${fileName}`,
      bytes: st.size,
      ...(def.meat ? { meat: true } : {}),
      ...(def.vegetarianFallback ? { vegetarianFallback: def.vegetarianFallback } : {}),
    };
  }

  const dishes: Record<string, string> = {};
  for (const key of [...dishToAsset.keys()].sort((a, b) => a.localeCompare(b, "tr"))) {
    dishes[key] = dishToAsset.get(key)!;
  }

  const catalog: PublishedCatalogFile = {
    generatedAt: new Date().toISOString(),
    style: manifest.style,
    assets,
    dishes,
  };
  await writeJsonAtomic(IMAGE_CATALOG_PATH, catalog);

  console.log(
    JSON.stringify(
      {
        publishedAssets: assetIds.length,
        dishKeys: Object.keys(dishes).length,
        totalBytes,
        totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
        catalogPath: IMAGE_CATALOG_PATH,
      },
      null,
      2,
    ),
  );
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);

  switch (command) {
    case "validate":
      await runValidate(flags);
      break;
    case "prompts":
      await runPrompts(flags);
      break;
    case "slice":
      await runSlice(flags);
      break;
    case "sheets":
      await runSheets(flags);
      break;
    case "publish":
      await runPublish();
      break;
    default:
      console.log("Kullanım: bun scripts/meal-images.ts <validate|prompts|slice|sheets|publish> [seçenekler]");
      console.log("  validate [--manifest-only]");
      console.log("  prompts  [--grid <id> | --single <assetId>]");
      console.log("  slice    --grid <id> [--file <yol>] [--only <id1,id2>] [--inset <oran>]");
      console.log("  slice    --single <assetId> --file <yol>");
      console.log("  sheets   [--grid <id>]");
      console.log("  publish");
      if (command && command !== "--help" && command !== "-h") process.exitCode = 1;
  }
}

await main();
