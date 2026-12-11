import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { abortMultipartUpload, completeMultipartUpload } from "@/lib/r2";

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Sign in to manage uploads." }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body.action || "");
    const r2Key = String(body.r2Key || "");
    const uploadId = String(body.uploadId || "");

    if (!r2Key || !uploadId) {
      return NextResponse.json({ error: "Missing r2Key or uploadId." }, { status: 400 });
    }
    if (!r2Key.startsWith(`projects/${session.projectCode}/`)) {
      return NextResponse.json({ error: "Invalid R2 key scope." }, { status: 403 });
    }

    if (action === "abort") {
      await abortMultipartUpload({ key: r2Key, uploadId });
      return NextResponse.json({ ok: true });
    }

    if (action === "complete") {
      const parts = Array.isArray(body.parts) ? body.parts : [];
      if (parts.length === 0) {
        return NextResponse.json({ error: "Missing uploaded parts list." }, { status: 400 });
      }
      await completeMultipartUpload({
        key: r2Key,
        uploadId,
        parts: parts.map((p: { PartNumber: number; ETag: string }) => ({
          PartNumber: Number(p.PartNumber),
          ETag: String(p.ETag),
        })),
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Multipart upload finalization failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
