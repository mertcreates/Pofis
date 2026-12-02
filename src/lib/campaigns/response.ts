import { isDateKey } from "@/domain/rules/calendar";
import { ui } from "../ui-text.js";
import type { CampaignItem, CampaignListResponse } from "./types";
import { extractSafeHttpsUrl, isSafeCampaignPortalUrl } from "./urls";

export class CampaignResponseError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readNullableString(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === "string") return value;
  throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
}

function readNullableIsoTimestamp(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) return value;
  throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
}

function readCampaignItem(value: unknown): CampaignItem {
  if (!isRecord(value)) throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
  if (
    typeof value.id !== "string" || !value.id
    || typeof value.rewrite !== "string" || !value.rewrite
    || typeof value.rawTitle !== "string"
    || typeof value.brand !== "string" || !value.brand
    || typeof value.category !== "string" || !value.category
    || typeof value.featured !== "boolean"
    || typeof value.startDate !== "string" || !isDateKey(value.startDate)
    || typeof value.endDate !== "string" || !isDateKey(value.endDate)
    || typeof value.rateInFile !== "boolean"
    || typeof value.cardSummary !== "string"
    || typeof value.eligibility !== "string"
    || typeof value.portalUrl !== "string" || !isSafeCampaignPortalUrl(value.portalUrl)
    || !Array.isArray(value.offers)
    || !Array.isArray(value.codes)
    || !Array.isArray(value.details)
    || !Array.isArray(value.files)
    || !Array.isArray(value.phones)
    || !Array.isArray(value.emails)
  ) {
    throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
  }

  const rawWebsite = readNullableString(value.website);
  const website = rawWebsite === null ? null : extractSafeHttpsUrl(rawWebsite);
  if (rawWebsite !== null && website === null) {
    throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
  }

  return {
    id: value.id,
    rewrite: value.rewrite,
    rawTitle: value.rawTitle,
    brand: value.brand,
    category: value.category,
    city: readNullableString(value.city),
    featured: value.featured,
    startDate: value.startDate,
    endDate: value.endDate,
    createdAt: readNullableIsoTimestamp(value.createdAt),
    rateSummary: readNullableString(value.rateSummary),
    rateInFile: value.rateInFile,
    cardSummary: value.cardSummary,
    eligibility: value.eligibility,
    requirement: readNullableString(value.requirement),
    channel: readNullableString(value.channel),
    offers: value.offers.map((offer) => {
      if (!isRecord(offer) || typeof offer.text !== "string") {
        throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
      }
      return { rate: readNullableString(offer.rate), text: offer.text };
    }),
    codes: value.codes.map((code) => {
      if (!isRecord(code) || typeof code.code !== "string" || !code.code) {
        throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
      }
      return { code: code.code, note: readNullableString(code.note) };
    }),
    details: value.details.map((detail) => {
      if (typeof detail !== "string") throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
      return detail;
    }),
    files: value.files.map((file) => {
      if (
        !isRecord(file)
        || typeof file.id !== "string"
        || typeof file.name !== "string"
        || (file.sizeBytes !== null && (typeof file.sizeBytes !== "number" || !Number.isFinite(file.sizeBytes)))
      ) {
        throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
      }
      return { id: file.id, name: file.name, sizeBytes: file.sizeBytes };
    }),
    phones: value.phones.map((phone) => {
      if (!isRecord(phone) || typeof phone.value !== "string" || !phone.value) {
        throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
      }
      return { label: readNullableString(phone.label), value: phone.value };
    }),
    emails: value.emails.map((email) => {
      if (!isRecord(email) || typeof email.value !== "string" || !email.value || !email.value.includes("@")) {
        throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
      }
      return { label: readNullableString(email.label), value: email.value };
    }),
    address: readNullableString(value.address),
    website,
    portalUrl: value.portalUrl,
  };
}

export function readCampaignsApiResponse(value: unknown): CampaignListResponse {
  if (!isRecord(value) || typeof value.fetchedAt !== "string" || !Array.isArray(value.campaigns)) {
    throw new CampaignResponseError(ui.campaignErrors.invalidResponse);
  }
  return {
    fetchedAt: value.fetchedAt,
    campaigns: value.campaigns.map(readCampaignItem),
  };
}
