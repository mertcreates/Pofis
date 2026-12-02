import type { Report } from "@/domain/report";
import type { OfficeRhythmLoader } from "@/data/use-office-rhythm";

export function createDemoRhythmLoader(
  reports: readonly Report[],
  capturedDate: string,
): OfficeRhythmLoader {
  return async (from, to) => {
    const sorted = [...reports].sort((a, b) => a.from.localeCompare(b.from));
    const latest = sorted[sorted.length - 1];
    if (!latest) {
      throw new Error("Demo raporu bulunamadı.");
    }
    const effectiveTo = to < capturedDate ? to : capturedDate;
    const seen = new Set<string>();
    const passages = [];
    for (const report of sorted) {
      for (const passage of report.passages) {
        if (passage.date < from || passage.date > effectiveTo) continue;
        const key = `${passage.date}|${passage.time}|${passage.direction}`;
        if (seen.has(key)) continue;
        seen.add(key);
        passages.push(passage);
      }
    }
    passages.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    return {
      ...latest,
      from,
      to,
      passages,
    };
  };
}
