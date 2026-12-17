import { NextResponse } from "next/server";
import { cacheBypassCookieConfig, getSession } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
import { invalidateProjectAndWatchCache } from "@/lib/project-queries";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ sprintId: string }> }
) {
  try {
    const { sprintId } = await context.params;
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (session.role !== "manager") {
      return NextResponse.json(
        { error: "Only the project manager can set the presentation serial." },
        { status: 403 }
      );
    }
    if (await isProjectArchived(session.projectId)) {
      return NextResponse.json(
        { error: "Project is archived. Unarchive it first to reorder clips." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const orderedIds = Array.isArray(body.orderedSubmissionIds)
      ? (body.orderedSubmissionIds as string[])
      : [];

    if (orderedIds.length === 0) {
      return NextResponse.json({ error: "No submission IDs provided." }, { status: 400 });
    }

    await ensureSchema();
    const pool = getPool();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const spCheck = await client.query(
        `SELECT id, watch_id FROM sprints WHERE id = $1 AND project_id = $2`,
        [sprintId, session.projectId]
      );
      if (spCheck.rowCount === 0) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Sprint not found." }, { status: 404 });
      }
      const watchId = spCheck.rows[0].watch_id as string;

      for (let i = 0; i < orderedIds.length; i += 1) {
        await client.query(
          `UPDATE submissions
           SET presentation_order = $1
           WHERE id = $2 AND sprint_id = $3`,
          [i + 1, orderedIds[i], sprintId]
        );
      }

      await client.query("COMMIT");
      invalidateProjectAndWatchCache({
        projectCode: session.projectCode,
        watchId,
      });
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
    const message = error instanceof Error ? error.message : "Failed to update presentation order.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
