import { json } from "@/server/http.js";
import { getPublicHolidayCatalogFromSource } from "@/server/public-holidays";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const catalog = await getPublicHolidayCatalogFromSource();
  return json({ catalog });
}
