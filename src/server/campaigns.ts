import { ui } from "@/lib/ui-text.js";
import { getIstanbulDate } from "@/lib/meals/dates";
import { parseCampaignsPayload } from "@/lib/campaigns/parser";
import type { CampaignListResponse } from "@/lib/campaigns/types";
import { readBoundedJson } from "./remote-json";

const SOURCE_URL = "https://kurumsal.trt.net.tr/api/campaign";
const CACHE_MS = 60 * 60 * 1000;
const EMPTY_CACHE_MS = 5 * 60 * 1000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

const serializedCampaigns = new WeakMap<CampaignListResponse, Uint8Array<ArrayBuffer>>();
const textEncoder = new TextEncoder();

export function getSerializedCampaigns(result: CampaignListResponse): Uint8Array<ArrayBuffer> | undefined {
  return serializedCampaigns.get(result);
}

export class CampaignSourceError extends Error {}

type CampaignFetch = (url: URL, init: RequestInit) => Promise<Response>;

function looksRecognizableCampaignArray(payload: unknown): boolean {
  if (!Array.isArray(payload) || payload.length === 0) return true;
  return payload.some(
    (entry) => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry)
      && ("is_active" in entry || "start_date" in entry || "end_date" in entry),
  );
}

export function createCampaignSource(
  fetchImpl: CampaignFetch = fetch,
  clock: () => number = Date.now,
) {
  let cache: {
    date: string;
    checkedAt: number;
    ttlMs: number;
    result: CampaignListResponse;
  } | null = null;
  let inFlight: {
    date: string;
    promise: Promise<CampaignListResponse>;
  } | null = null;

  return async function getCampaigns(): Promise<CampaignListResponse> {
    const now = clock();
    const today = getIstanbulDate(new Date(now));

    if (cache && cache.date === today && now >= cache.checkedAt && now - cache.checkedAt < cache.ttlMs) {
      return cache.result;
    }

    if (inFlight && inFlight.date === today) {
      return inFlight.promise;
    }

    const request = (async () => {
      try {
        const response = await fetchImpl(new URL(SOURCE_URL), {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) {
          throw new CampaignSourceError(ui.campaignErrors.sourceStatus(response.status));
        }
        const payload = await readBoundedJson(response, MAX_RESPONSE_BYTES);
        const checkedAt = clock();
        const activeDay = getIstanbulDate(new Date(checkedAt));
        const campaigns = parseCampaignsPayload(payload, activeDay);
        if (campaigns.length === 0 && !looksRecognizableCampaignArray(payload)) {
          throw new CampaignSourceError(ui.campaignErrors.unexpectedResponse);
        }
        const result: CampaignListResponse = {
          fetchedAt: new Date(checkedAt).toISOString(),
          campaigns,
        };
        serializedCampaigns.set(result, textEncoder.encode(JSON.stringify(result)));
        const ttlMs = campaigns.length === 0 ? EMPTY_CACHE_MS : CACHE_MS;
        if (!cache || (activeDay >= cache.date && checkedAt >= cache.checkedAt)) {
          cache = { date: activeDay, checkedAt, ttlMs, result };
        }
        return result;
      } catch (error) {
        if (error instanceof CampaignSourceError) throw error;
        throw new CampaignSourceError(ui.campaignErrors.sourceFailed, { cause: error });
      }
    })().finally(() => {
      if (inFlight?.promise === request) inFlight = null;
    });

    inFlight = { date: today, promise: request };
    return request;
  };
}

export const getCampaigns = createCampaignSource();
