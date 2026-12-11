import { NextResponse } from "next/server";
import crypto from "crypto";
import { getSession } from "@/lib/auth";
import { ensureSchema, getPool } from "@/lib/db";
import { createUploadPresignedUrl, initMultipartUpload } from "@/lib/r2";

const MULTIPART_THRESHOLD_BYTES = 50 * 1024 * 1024; // >50 MB uses S3 Multipart Upload (supports 250 MB – 5 GB+)
const DEFAULT_PART_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per S3 part
const MAX_VIDEO_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB safety cap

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
    if (fileSizeBytes > MAX_VIDEO_BYTES) {
      return NextResponse.json(
        { error: "Video exceeds maximum 5 GB upload limit." },
        { status: 400 }
      );
    }

    await ensureSchema();
    const pool = getPool();
    const spRes = await pool.query(
      `SELECT id, sprint_number FROM sprints WHERE id = $1 AND project_id = $2`,
      [sprintId, session.projectId]
    );
    if (spRes.rowCount === 0) {
      return NextResponse.json({ error: "Sprint not found in your project." }, { status: 404 });
    }

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80) || "video.mp4";
    const nonce = crypto.randomBytes(6).toString("hex");
    const r2Key = `projects/${session.projectCode}/sprint-${spRes.rows[0].sprint_number}/${session.memberCode}/${Date.now()}-${nonce}-${safeName}`;

    if (fileSizeBytes > MULTIPART_THRESHOLD_BYTES) {
      const partSize = Math.max(
        DEFAULT_PART_SIZE_BYTES,
        Math.ceil(fileSizeBytes / 900) // keep part count <= 900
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
