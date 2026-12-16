import type { AnnualLeaveSourceId } from "@/domain/rules/annual-leave";

export type RememberedResult<T> = { ok: true; value: T } | {
  ok: false; error: { code: string; status: number; details: Record<string, string | number> };
};

export type DesktopRememberedSessionBridge = {
  connect(input: { username: FormDataEntryValue | null; password: FormDataEntryValue | null; remember: boolean }): Promise<RememberedResult<{ remembered: boolean; cleanupFailed?: boolean; workPlanSession?: string }>>;
  disconnect(): Promise<RememberedResult<void>>;
  recover(force: boolean): Promise<RememberedResult<boolean | { connected: boolean; workPlanSession?: string }>>;
  connectAnnualLeave(source?: "auto" | AnnualLeaveSourceId): Promise<RememberedResult<{ connected: true; hasRemembered: true; payload: unknown } | { connected: false; hasRemembered: false }>>;
  onRecovered(callback: () => void): () => void;
  onInvalid(callback: (cleanupFailed: boolean) => void): () => void;
};

declare global { interface Window { pofisRememberedSession?: DesktopRememberedSessionBridge } }
