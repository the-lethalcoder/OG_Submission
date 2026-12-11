import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getWatchStreamClip } from "@/lib/project-queries";
import { getR2ObjectRange } from "@/lib/r2";

export const dynamic = "force-dynamic";

const CHUNK_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB HTTP 206 chunks

function parseByteRange(
  rangeHeader: string | null,
  totalSize: number
): { start: number; end: number } | "invalid" {
  if (!rangeHeader) {
    const end = totalSize > 0 ? Math.min(CHUNK_SIZE_BYTES - 1, totalSize - 1) : CHUNK_SIZE_BYTES - 1;
    return { start: 0, end };
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return "invalid";

  const rawStart = match[1];
  const rawEnd = match[2];

  let start = 0;
  let end = CHUNK_SIZE_BYTES - 1;

  if (rawStart === "" && rawEnd !== "") {
    // Suffix byte range e.g. bytes=-500
    if (totalSize <= 0) return "invalid";
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return "invalid";
    start = Math.max(0, totalSize - suffixLen);
    end = Math.min(totalSize - 1, start + CHUNK_SIZE_BYTES - 1);
  } else if (rawStart !== "") {
    start = Number(rawStart);
    if (!Number.isFinite(start) || start < 0) return "invalid";
    if (totalSize > 0 && start >= totalSize) return "invalid";

    const requestedEnd = rawEnd !== "" ? Number(rawEnd) : start + CHUNK_SIZE_BYTES - 1;
    if (!Number.isFinite(requestedEnd) || requestedEnd < start) return "invalid";

    end = Math.min(requestedEnd, start + CHUNK_SIZE_BYTES - 1);
    if (totalSize > 0) {
      end = Math.min(end, totalSize - 1);
    }
  } else {
    return "invalid";
  }

  return { start, end };
}

export async function HEAD(
  _req: Request,
  context: { params: Promise<{ watchId: string; submissionId: string }> }
) {
  const { watchId, submissionId } = await context.params;
  const session = await getSession();
  const clip = await getWatchStreamClip(watchId, submissionId, session?.projectId);

  if (!clip) {
    return new NextResponse(null, { status: 404 });
  }
  if (!clip.authorized) {
    return new NextResponse(null, { status: 403 });
  }

  return new NextResponse(null, {
    status: 200,
    headers: {
      "Content-Type": clip.contentType,
      "Accept-Ranges": "bytes",
      ...(clip.fileSizeBytes > 0 ? { "Content-Length": String(clip.fileSizeBytes) } : {}),
      "Cache-Control": clip.isPublic ? "public, max-age=3600" : "private, no-store",
    },
  });
}

export async function GET(
  req: Request,
  context: { params: Promise<{ watchId: string; submissionId: string }> }
) {
  try {
    const { watchId, submissionId } = await context.params;
    const session = await getSession();
    const clip = await getWatchStreamClip(watchId, submissionId, session?.projectId);

    if (!clip) {
      return NextResponse.json({ error: "Video not found." }, { status: 404 });
    }
    if (!clip.authorized) {
      return NextResponse.json({ error: "Private video." }, { status: 403 });
    }

    const parsed = parseByteRange(req.headers.get("range"), clip.fileSizeBytes);
    if (parsed === "invalid") {
      return new NextResponse(null, {
        status: 416,
        headers: {
          "Content-Range":
            clip.fileSizeBytes > 0 ? `bytes */${clip.fileSizeBytes}` : "bytes */*",
        },
      });
    }

    const r2Resp = await getR2ObjectRange({
      key: clip.r2Key,
      start: parsed.start,
      end: parsed.end,
    });

    if (!r2Resp.Body) {
      return NextResponse.json({ error: "Empty video chunk." }, { status: 502 });
    }

    const webStream = r2Resp.Body.transformToWebStream();
    const contentRange =
      r2Resp.ContentRange ||
      (clip.fileSizeBytes > 0
        ? `bytes ${parsed.start}-${parsed.end}/${clip.fileSizeBytes}`
        : `bytes ${parsed.start}-${parsed.end}/*`);
    const contentLength =
      typeof r2Resp.ContentLength === "number"
        ? String(r2Resp.ContentLength)
        : String(parsed.end - parsed.start + 1);

    return new NextResponse(webStream, {
      status: 206,
      headers: {
        "Content-Type": r2Resp.ContentType || clip.contentType,
        "Content-Range": contentRange,
        "Content-Length": contentLength,
        "Accept-Ranges": "bytes",
        "Cache-Control": clip.isPublic ? "public, max-age=3600" : "private, no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to stream video chunk.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
