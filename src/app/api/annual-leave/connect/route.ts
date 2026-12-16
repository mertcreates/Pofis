import type { NextRequest } from "next/server";
import { ui } from "@/lib/ui-text.js";
import { failure, json, readBody } from "@/server/http.js";
import { AnnualLeaveError, publicAnnualLeaveErrorBody } from "@/server/annual-leave/contract";
import { assertSessionActive, connectAnnualLeave, requireSession } from "@/server/session.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const session = await requireSession(request);
    const body = await readBody(request);
    let result;
    try {
      result = await connectAnnualLeave(session, body, { signal: request.signal });
    } catch (error) {
      assertSessionActive(session);
      if (error instanceof AnnualLeaveError) {
        console.error(ui.serverDiagnostics.annualLeaveSourceFailed, error.code);
        return json(publicAnnualLeaveErrorBody(error), error.status);
      }
      throw error;
    }
    assertSessionActive(session);
    return json(result);
  } catch (error) {
    return failure(error, request);
  }
}
