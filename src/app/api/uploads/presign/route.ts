import { NextResponse } from "next/server";
import crypto from "crypto";
import { getSession } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
import { MAX_OVERALL_STORAGE_BYTES } from "@/lib/quota";
import { createUploadPresignedUrl, initMultipartUpload } from "@/lib/r2";
import { formatBytes } from "@/lib/time";
import { parseAllowedSources } from "@/lib/video-links";

const MULTIPART_THRESHOLD_BYTES = 50 * 1024 * 1024; // >50 MB uses S3 Multipart Upload
const DEFAULT_PART_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per S3 part

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Sign in to upload a video." }, { status: 401 });
    }
    if (session.role === "faculty") {
      return NextResponse.json(
        { error: "Faculty accounts are reviewer-only and cannot upload sprint videos." },
        { status: 403 }
      );
    }
    if (await isProjectArchived(session.projectId)) {
      return NextResponse.json(
        { error: "Project is archived. Only the project manager can unarchive it." },
        { status: 403 }
      );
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
         sp.sprint_number,
         sp.allowed_sources,
         sp.lock_after_deadline,
         sp.deadline_at,
         EXISTS(SELECT 1 FROM submissions WHERE sprint_id = $1 AND member_id = $3) AS has_existing,
         COALESCE(
           (SELECT SUM(file_size_bytes)
            FROM submissions),
           0
         )::bigint AS other_bytes
       FROM sprints sp
       WHERE sp.id = $1 AND sp.project_id = $2`,
      [sprintId, session.projectId, session.memberId]
    );

    if (checkRes.rowCount === 0) {
      return NextResponse.json({ error: "Sprint not found in your project." }, { status: 404 });
    }

    const spRow = checkRes.rows[0];
    if (spRow.has_existing) {
      return NextResponse.json(
        { error: "You already have a submission for this sprint. Delete it first before uploading another." },
        { status: 409 }
      );
    }
    const sprintNumber = spRow.sprint_number;
    const allowedSources = parseAllowedSources(spRow.allowed_sources);
    if (!allowedSources.includes("r2")) {
      return NextResponse.json(
        { error: "Direct R2 file upload is disabled for this sprint by the project manager." },
        { status: 403 }
      );
    }
    if (
      spRow.lock_after_deadline &&
      spRow.deadline_at &&
      Date.now() > new Date(spRow.deadline_at).getTime()
    ) {
      return NextResponse.json(
        { error: "Sprint deadline has passed and uploads are locked by the project manager." },
        { status: 403 }
      );
    }

    const otherBytes = Number(checkRes.rows[0].other_bytes) || 0;
    const remaining = Math.max(0, MAX_OVERALL_STORAGE_BYTES - otherBytes);
    if (remaining <= 0) {
      return NextResponse.json(
        {
          error: `R2 storage is completely full (${formatBytes(otherBytes)} / ${formatBytes(MAX_OVERALL_STORAGE_BYTES)} used) and cannot take more uploads.`,
        },
        { status: 413 }
      );
    }
    const projectedBytes = otherBytes + fileSizeBytes;
    if (projectedBytes > MAX_OVERALL_STORAGE_BYTES) {
      return NextResponse.json(
        {
          error: `File size (${formatBytes(fileSizeBytes)}) cannot fit in remaining R2 storage (${formatBytes(remaining)} left of ${formatBytes(MAX_OVERALL_STORAGE_BYTES)}).`,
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
