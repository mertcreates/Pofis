import type { NextRequest } from "next/server";
import { failure, json } from "@/server/http.js";
import { resolveMealImage } from "@/server/meal-images";
import { assertSessionActive, requireSession } from "@/server/session.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    const name = request.nextUrl.searchParams.get("name")?.trim() ?? "";
    if (!name || name.length > 120) {
      return json({ error: "Geçerli bir yemek adı gerekli.", code: "INVALID_INPUT" }, 400);
    }

    let image;
    try {
      image = await resolveMealImage(name);
    } catch (error) {
      assertSessionActive(session);
      throw error;
    }

    assertSessionActive(session);
    return json({ image });
  } catch (error) {
    return failure(error, request);
  }
}
