import type { NextRequest } from "next/server";
import { ui } from "@/lib/ui-text.js";
import { failure, json } from "@/server/http.js";
import { KkysError } from "@/server/kkys";
import { assertSessionActive, getAnnualLeave, requireSession } from "@/server/session.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    const bypassCache = request.nextUrl.searchParams.get("refresh") === "1";
    let result;
    try {
      result = await getAnnualLeave(session, { signal: request.signal, bypassCache });
    } catch (error) {
      assertSessionActive(session);
      if (error instanceof KkysError) {
        console.error(ui.serverDiagnostics.kkysSourceFailed, error.code);
        return json({ error: error.message, code: error.code }, error.status);
      }
      throw error;
    }
    assertSessionActive(session);
    return json(result);
  } catch (error) {
    return failure(error, request);
  }
}
