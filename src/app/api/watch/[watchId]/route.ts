import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getWatchPresentation } from "@/lib/project-queries";

export async function GET(
  _req: Request,
  context: { params: Promise<{ watchId: string }> }
) {
  try {
    const { watchId } = await context.params;
    const session = await getSession();
    const presentation = await getWatchPresentation(watchId, session?.projectId);

    if (!presentation) {
      return NextResponse.json({ error: "Video presentation not found." }, { status: 404 });
    }

    if (!presentation.authorized) {
      return NextResponse.json(presentation, { status: 403 });
    }

    return NextResponse.json(presentation);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load presentation.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
