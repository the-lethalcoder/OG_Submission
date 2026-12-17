import { NextResponse } from "next/server";
import { cacheBypassCookieConfig, getSession } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
import { invalidateProjectAndWatchCache } from "@/lib/project-queries";
import { deleteR2Object } from "@/lib/r2";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ submissionId: string }> }
) {
  try {
    const { submissionId } = await context.params;
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (await isProjectArchived(session.projectId)) {
      return NextResponse.json(
        { error: "Project is archived. Only the project manager can unarchive it." },
        { status: 403 }
      );
    }

    await ensureSchema();
    const pool = getPool();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const subRes = await client.query(
        `SELECT s.id, s.sprint_id, s.member_id, s.r2_key, s.source_type, s.file_name,
                sp.watch_id, sp.project_id, sp.lock_after_deadline, sp.deadline_at
         FROM submissions s
         JOIN sprints sp ON sp.id = s.sprint_id
         WHERE s.id = $1 AND sp.project_id = $2`,
        [submissionId, session.projectId]
      );

      if (subRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Submission not found." }, { status: 404 });
      }

      const sub = subRes.rows[0];
      const isManager = session.role === "manager";
      const isOwner = sub.member_id === session.memberId;

      if (!isManager && !isOwner) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: "Only the project manager or the submitting member can delete this video." },
          { status: 403 }
        );
      }

      if (
        !isManager &&
        sub.lock_after_deadline &&
        sub.deadline_at &&
        Date.now() > new Date(sub.deadline_at).getTime()
      ) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: "Sprint deadline has passed and submissions are locked." },
          { status: 403 }
        );
      }

      await client.query(`DELETE FROM submissions WHERE id = $1`, [submissionId]);

      await client.query(
        `INSERT INTO submission_logs (sprint_id, member_id, action, file_name, logged_at)
         VALUES ($1, $2, 'deleted', $3, NOW())`,
        [sub.sprint_id, sub.member_id, sub.file_name]
      );

      await client.query("COMMIT");

      invalidateProjectAndWatchCache({
        projectCode: session.projectCode,
        watchId: sub.watch_id as string,
        projectsList: true,
      });

      if (sub.source_type === "r2" && sub.r2_key) {
        deleteR2Object(sub.r2_key as string).catch(() => {});
      }

      const res = NextResponse.json({ ok: true });
      res.cookies.set(cacheBypassCookieConfig());
      return res;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete submission.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
