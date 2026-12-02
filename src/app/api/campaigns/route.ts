import type { NextRequest } from "next/server";
import { ui } from "@/lib/ui-text.js";
import { json, failure } from "@/server/http.js";
import { requireSession, assertSessionActive } from "@/server/session.js";
import { getCampaigns, CampaignSourceError } from "@/server/campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    let result;
    try {
      result = await getCampaigns();
    } catch (error) {
      assertSessionActive(session);
      throw error;
    }
    assertSessionActive(session);
    return json(result);
  } catch (error) {
    if (error instanceof CampaignSourceError) {
      console.error(ui.serverDiagnostics.campaignSourceFailed, error.message);
      return json({ error: ui.campaigns.unavailable, code: "CAMPAIGN_SOURCE_UNAVAILABLE" }, 502);
    }
    return failure(error, request);
  }
}
