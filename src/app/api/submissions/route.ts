import { NextResponse } from "next/server";
import { cacheBypassCookieConfig, getSession } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
import { deleteR2Object, getR2ObjectSize } from "@/lib/r2";
import { MAX_OVERALL_STORAGE_BYTES } from "@/lib/quota";
import { DEFAULT_TIMEZONE, formatBytes, formatInTimeZone } from "@/lib/time";
import { invalidateProjectAndWatchCache } from "@/lib/project-queries";
import {
  extractGoogleDriveId,
  extractYouTubeId,
  parseAllowedSources,
  type SubmissionSourceType,
} from "@/lib/video-links";

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Sign in to submit your video." }, { status: 401 });
    }
    if (session.role === "faculty") {
      return NextResponse.json(
        { error: "Faculty accounts are reviewer-only and cannot submit sprint videos." },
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
    const rawSourceType = String(body.sourceType || "r2").toLowerCase();
    const sourceType: SubmissionSourceType | null =
      rawSourceType === "r2" || rawSourceType === "youtube" || rawSourceType === "drive"
        ? rawSourceType
        : null;

    if (!sprintId || !sourceType) {
      return NextResponse.json(
        { error: "Missing sprint ID or invalid submission source type." },
        { status: 400 }
      );
    }

    const note = String(body.note || "").trim().slice(0, 500);
    let durationSeconds =
      typeof body.durationSeconds === "number" &&
      Number.isFinite(body.durationSeconds) &&
      body.durationSeconds > 0
        ? body.durationSeconds
        : null;

    let r2Key = "";
    let externalUrl = "";
    let externalId = "";
    let fileName = String(body.fileName || "").trim();
    let contentType = String(body.contentType || "video/mp4");
    let actualSizeBytes = 0;

    if (sourceType === "youtube") {
      const rawUrl = String(body.externalUrl || "").trim();
      const ytId = extractYouTubeId(rawUrl);
      if (!ytId) {
        return NextResponse.json(
          { error: "Please enter a valid YouTube video URL (youtube.com/watch?v=... or youtu.be/...)." },
          { status: 400 }
        );
      }
      externalId = ytId;
      externalUrl = `https://www.youtube.com/watch?v=${ytId}`;
      fileName = fileName || `YouTube (${ytId})`;
      contentType = "video/youtube";
    } else if (sourceType === "drive") {
      const rawUrl = String(body.externalUrl || "").trim();
      const driveId = extractGoogleDriveId(rawUrl);
      if (!driveId) {
        return NextResponse.json(
          { error: "Please enter a valid Google Drive file link (drive.google.com/file/d/...)." },
          { status: 400 }
        );
      }
      externalId = driveId;
      externalUrl = `https://drive.google.com/file/d/${driveId}/view`;
      fileName = fileName || `Google Drive (${driveId.slice(0, 8)})`;
      contentType = "video/gdrive";
      if (durationSeconds === null || durationSeconds <= 0) {
        return NextResponse.json(
          { error: "Video length (mm:ss, e.g. 2:45) is required for Google Drive submissions." },
          { status: 400 }
        );
      }
    } else {
      r2Key = String(body.r2Key || "");
      const fileSizeBytes = Math.max(0, Number(body.fileSizeBytes) || 0);
      if (!r2Key || !fileName) {
        return NextResponse.json(
          { error: "Missing R2 object key or file name." },
          { status: 400 }
        );
      }
      if (!r2Key.startsWith(`projects/${session.projectCode}/`)) {
        return NextResponse.json({ error: "Invalid R2 key scope." }, { status: 403 });
      }
      const r2Size = await getR2ObjectSize(r2Key).catch(() => null);
      actualSizeBytes = r2Size !== null ? r2Size : fileSizeBytes;
    }

    await ensureSchema();
    const pool = getPool();
    const client = await pool.connect();

    let oldR2Key: string | null = null;
    try {
      await client.query("BEGIN");

      const spCheck = await client.query(
        `SELECT sp.id, sp.watch_id, sp.allowed_sources, sp.lock_after_deadline, sp.deadline_at, p.timezone
         FROM sprints sp
         JOIN projects p ON p.id = sp.project_id
         WHERE sp.id = $1 AND sp.project_id = $2`,
        [sprintId, session.projectId]
      );
      if (spCheck.rowCount === 0) {
        await client.query("ROLLBACK");
        if (r2Key) deleteR2Object(r2Key).catch(() => {});
        return NextResponse.json({ error: "Sprint not found." }, { status: 404 });
      }

      const spRow = spCheck.rows[0];
      const allowedSources = parseAllowedSources(spRow.allowed_sources);
      if (!allowedSources.includes(sourceType)) {
        await client.query("ROLLBACK");
        if (r2Key) deleteR2Object(r2Key).catch(() => {});
        return NextResponse.json(
          { error: `Submissions via ${sourceType.toUpperCase()} are disabled for this sprint.` },
          { status: 403 }
        );
      }

      if (
        spRow.lock_after_deadline &&
        spRow.deadline_at &&
        Date.now() > new Date(spRow.deadline_at).getTime()
      ) {
        await client.query("ROLLBACK");
        if (r2Key) deleteR2Object(r2Key).catch(() => {});
        return NextResponse.json(
          { error: "Sprint deadline has passed and uploads are locked by the project manager." },
          { status: 403 }
        );
      }

      if (sourceType === "r2") {
        const quotaCheck = await client.query(
          `SELECT COALESCE(SUM(file_size_bytes), 0)::bigint AS other_bytes
           FROM submissions
           WHERE NOT (sprint_id = $1 AND member_id = $2)`,
          [sprintId, session.memberId]
        );
        const otherBytes = Number(quotaCheck.rows[0]?.other_bytes) || 0;
        if (otherBytes + actualSizeBytes > MAX_OVERALL_STORAGE_BYTES) {
          await client.query("ROLLBACK");
          deleteR2Object(r2Key).catch(() => {});
          return NextResponse.json(
            {
              error: `Strict 5 GB overall storage limit exceeded (${formatBytes(otherBytes + actualSizeBytes)} > 5.0 GB). Upload rejected and cleaned up.`,
            },
            { status: 413 }
          );
        }
      }

      const watchId = spRow.watch_id as string;
      const projectTz = (spRow.timezone as string) || DEFAULT_TIMEZONE;

      const existingSub = await client.query(
        `SELECT id FROM submissions WHERE sprint_id = $1 AND member_id = $2`,
        [sprintId, session.memberId]
      );

      if (existingSub.rowCount && existingSub.rowCount > 0) {
        await client.query("ROLLBACK");
        if (r2Key) deleteR2Object(r2Key).catch(() => {});
        return NextResponse.json(
          {
            error:
              "You already have a submission for this sprint. Delete your current submission first before uploading another.",
          },
          { status: 409 }
        );
      }

      const action = "uploaded" as const;
      const orderRes = await client.query(
        `SELECT COALESCE(MAX(presentation_order), 0) AS max_order
         FROM submissions
         WHERE sprint_id = $1`,
        [sprintId]
      );
      const nextOrder = Number(orderRes.rows[0].max_order) + 1;

      const ins = await client.query(
        `INSERT INTO submissions (
           sprint_id, member_id, r2_key, source_type, external_url, external_id,
           file_name, content_type, file_size_bytes, duration_seconds,
           presentation_order, note, submitted_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())
         RETURNING *`,
        [
          sprintId,
          session.memberId,
          r2Key,
          sourceType,
          externalUrl,
          externalId,
          fileName,
          contentType,
          actualSizeBytes,
          durationSeconds,
          nextOrder,
          note,
        ]
      );
      const savedRow = ins.rows[0];

      await client.query(
        `INSERT INTO submission_logs (sprint_id, member_id, action, file_name, logged_at)
         VALUES ($1, $2, $3, $4, NOW())`,
        [sprintId, session.memberId, action, fileName]
      );

      await client.query("COMMIT");

      invalidateProjectAndWatchCache({
        projectCode: session.projectCode,
        watchId,
        projectsList: true,
      });

      if (oldR2Key && oldR2Key !== r2Key) {
        deleteR2Object(oldR2Key).catch(() => {});
      }

      const res = NextResponse.json(
        {
          submission: {
            id: savedRow.id,
            submittedAt: new Date(savedRow.submitted_at).toISOString(),
            submittedAtGmt6: formatInTimeZone(savedRow.submitted_at, projectTz),
            action,
          },
        },
        { status: 201 }
      );
      res.cookies.set(cacheBypassCookieConfig());
      return res;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save submission.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
