import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { ensureSchema, getPool } from "@/lib/db";
import { deleteR2Object, getR2ObjectSize } from "@/lib/r2";
import { MAX_OVERALL_STORAGE_BYTES } from "@/lib/quota";
import { DEFAULT_TIMEZONE, formatBytes, formatInTimeZone } from "@/lib/time";
import { invalidateProjectAndWatchCache } from "@/lib/project-queries";

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Sign in to submit your video." }, { status: 401 });
    }

    const body = await req.json();
    const sprintId = String(body.sprintId || "");
    const r2Key = String(body.r2Key || "");
    const fileName = String(body.fileName || "");
    const contentType = String(body.contentType || "video/mp4");
    const fileSizeBytes = Math.max(0, Number(body.fileSizeBytes) || 0);
    const durationSeconds =
      typeof body.durationSeconds === "number" && Number.isFinite(body.durationSeconds)
        ? body.durationSeconds
        : null;
    const note = String(body.note || "").trim().slice(0, 500);

    if (!sprintId || !r2Key || !fileName) {
      return NextResponse.json(
        { error: "Missing sprint ID, R2 object key, or file name." },
        { status: 400 }
      );
    }

    // Ensure member only registers keys scoped to their project
    if (!r2Key.startsWith(`projects/${session.projectCode}/`)) {
      return NextResponse.json({ error: "Invalid R2 key scope." }, { status: 403 });
    }

    // Verify actual object size on R2 so client-supplied size cannot bypass the 5 GB cap
    const r2Size = await getR2ObjectSize(r2Key).catch(() => null);
    const actualSizeBytes = r2Size !== null ? r2Size : fileSizeBytes;

    await ensureSchema();
    const pool = getPool();
    const client = await pool.connect();

    let oldR2Key: string | null = null;
    try {
      await client.query("BEGIN");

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

      const spCheck = await client.query(
        `SELECT sp.id, sp.watch_id, p.timezone
         FROM sprints sp
         JOIN projects p ON p.id = sp.project_id
         WHERE sp.id = $1 AND sp.project_id = $2`,
        [sprintId, session.projectId]
      );
      if (spCheck.rowCount === 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Sprint not found." }, { status: 404 });
      }
      const watchId = spCheck.rows[0].watch_id as string;
      const projectTz = (spCheck.rows[0].timezone as string) || DEFAULT_TIMEZONE;

      const existingSub = await client.query(
        `SELECT id, r2_key, presentation_order
         FROM submissions
         WHERE sprint_id = $1 AND member_id = $2`,
        [sprintId, session.memberId]
      );

      let action: "uploaded" | "replaced" = "uploaded";
      let savedRow;

      if (existingSub.rowCount && existingSub.rowCount > 0) {
        action = "replaced";
        oldR2Key = existingSub.rows[0].r2_key;
        const upd = await client.query(
          `UPDATE submissions
           SET r2_key = $1,
               file_name = $2,
               content_type = $3,
               file_size_bytes = $4,
               duration_seconds = $5,
               note = $6,
               submitted_at = NOW(),
               updated_at = NOW()
           WHERE id = $7
           RETURNING *`,
          [
            r2Key,
            fileName,
            contentType,
            actualSizeBytes,
            durationSeconds,
            note,
            existingSub.rows[0].id,
          ]
        );
        savedRow = upd.rows[0];
      } else {
        const orderRes = await client.query(
          `SELECT COALESCE(MAX(presentation_order), 0) AS max_order
           FROM submissions
           WHERE sprint_id = $1`,
          [sprintId]
        );
        const nextOrder = Number(orderRes.rows[0].max_order) + 1;

        const ins = await client.query(
          `INSERT INTO submissions (
             sprint_id, member_id, r2_key, file_name, content_type,
             file_size_bytes, duration_seconds, presentation_order, note, submitted_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
           RETURNING *`,
          [
            sprintId,
            session.memberId,
            r2Key,
            fileName,
            contentType,
            actualSizeBytes,
            durationSeconds,
            nextOrder,
            note,
          ]
        );
        savedRow = ins.rows[0];
      }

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
        deleteR2Object(oldR2Key).catch(() => {
          // Best-effort cleanup of replaced video object
        });
      }

      return NextResponse.json(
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
