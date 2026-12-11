import { NextResponse } from "next/server";
import crypto from "crypto";
import { getSession } from "@/lib/auth";
import { ensureSchema, getPool } from "@/lib/db";
import { MAX_OVERALL_STORAGE_BYTES } from "@/lib/quota";
import { createUploadPresignedUrl, initMultipartUpload } from "@/lib/r2";
import { formatBytes } from "@/lib/time";

const MULTIPART_THRESHOLD_BYTES = 50 * 1024 * 1024; // >50 MB uses S3 Multipart Upload
const DEFAULT_PART_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per S3 part

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Sign in to upload a video." }, { status: 401 });
    }

    const body = await req.json();
    const sprintId = String(body.sprintId || "");
    const fileName = String(body.fileName || "sprint-video.mp4");
    const contentType = String(body.contentType || "video/mp4");
    const fileSizeBytes = Math.max(0, Number(body.fileSizeBytes) || 0);

    if (!sprintId) {
      return NextResponse.json({ error: "Sprint ID is required." }, { status: 400 });
    }
    if (!contentType.startsWith("video/")) {
      return NextResponse.json(
        { error: "Only video files (MP4, WebM, MOV, etc.) are supported." },
        { status: 400 }
      );
    }
    if (fileSizeBytes <= 0) {
      return NextResponse.json(
        { error: "Invalid or empty video file size." },
        { status: 400 }
      );
    }

    await ensureSchema();
    const pool = getPool();

    const checkRes = await pool.query(
      `SELECT
         (SELECT sprint_number FROM sprints WHERE id = $1 AND project_id = $2) AS sprint_number,
         COALESCE(
           (SELECT SUM(file_size_bytes)
            FROM submissions
            WHERE NOT (sprint_id = $1 AND member_id = $3)),
           0
         )::bigint AS other_bytes`,
      [sprintId, session.projectId, session.memberId]
    );

    const sprintNumber = checkRes.rows[0]?.sprint_number;
    if (sprintNumber === null || sprintNumber === undefined) {
      return NextResponse.json({ error: "Sprint not found in your project." }, { status: 404 });
    }

    const otherBytes = Number(checkRes.rows[0].other_bytes) || 0;
    const projectedBytes = otherBytes + fileSizeBytes;
    if (projectedBytes > MAX_OVERALL_STORAGE_BYTES) {
      const remaining = Math.max(0, MAX_OVERALL_STORAGE_BYTES - otherBytes);
      return NextResponse.json(
        {
          error: `Strict 5 GB overall storage limit reached. ${formatBytes(otherBytes)} used, ${formatBytes(remaining)} remaining (this video is ${formatBytes(fileSizeBytes)}).`,
        },
        { status: 413 }
      );
    }

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80) || "video.mp4";
    const nonce = crypto.randomBytes(6).toString("hex");
    const r2Key = `projects/${session.projectCode}/sprint-${sprintNumber}/${session.memberCode}/${Date.now()}-${nonce}-${safeName}`;

    if (fileSizeBytes > MULTIPART_THRESHOLD_BYTES) {
      const partSize = Math.max(
        DEFAULT_PART_SIZE_BYTES,
        Math.ceil(fileSizeBytes / 900)
      );
      const partCount = Math.ceil(fileSizeBytes / partSize);
      const { uploadId, partUrls } = await initMultipartUpload({
        key: r2Key,
        contentType,
        partCount,
      });

      return NextResponse.json({
        mode: "multipart",
        r2Key,
        uploadId,
        partSize,
        partUrls,
      });
    }

    const uploadUrl = await createUploadPresignedUrl({
      key: r2Key,
      contentType,
    });

    return NextResponse.json({ mode: "single", uploadUrl, r2Key });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to prepare R2 upload.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
