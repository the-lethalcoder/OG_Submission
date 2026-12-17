import { NextResponse } from "next/server";
import { getSession, shouldBypassReadCache } from "@/lib/auth";
import { getWatchPresentation } from "@/lib/project-queries";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ watchId: string }> }
) {
  try {
    const { watchId } = await context.params;
    const session = await getSession();
    const fresh = await shouldBypassReadCache();
    const presentation = await getWatchPresentation(watchId, session, { fresh });

    if (!presentation) {
      return NextResponse.json({ error: "Video presentation not found." }, { status: 404 });
    }

    if (!presentation.authorized) {
      return NextResponse.json(presentation, { status: 403 });
    }

    return NextResponse.json(presentation, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load presentation.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
