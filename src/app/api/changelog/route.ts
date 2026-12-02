import { json } from "@/server/http.js";
import { getChangelogReleases } from "@/server/changelog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const releases = await getChangelogReleases();
  return json({ releases });
}
