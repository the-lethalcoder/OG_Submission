import { NextResponse } from "next/server";
import { cacheBypassCookieConfig, getSession } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
import { DEFAULT_TIMEZONE, zonedLocalToIso } from "@/lib/time";
import { invalidateProjectAndWatchCache } from "@/lib/project-queries";
import { deleteR2Object } from "@/lib/r2";
import { parseAllowedSources } from "@/lib/video-links";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ code: string; sprintId: string }> }
) {
  try {
    const { code, sprintId } = await context.params;
    const session = await getSession();
    if (!session || session.projectCode.toLowerCase() !== code.toLowerCase()) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (session.role !== "manager") {
      return NextResponse.json(
        { error: "Only the project manager can modify sprint visibility or deadlines." },
        { status: 403 }
      );
    }
    if (await isProjectArchived(session.projectId)) {
      return NextResponse.json(
        { error: "Project is archived. Unarchive it first to modify sprints." },
        { status: 403 }
      );
    }

    const body = await req.json();
    await ensureSchema();
    const pool = getPool();

    const existing = await pool.query(
      `SELECT sp.id, sp.title, sp.deadline_at, sp.is_public, sp.allowed_sources, sp.lock_after_deadline, p.timezone
       FROM sprints sp
       JOIN projects p ON p.id = sp.project_id
       WHERE sp.id = $1 AND sp.project_id = $2`,
      [sprintId, session.projectId]
    );
    if (existing.rowCount === 0) {
      return NextResponse.json({ error: "Sprint not found." }, { status: 404 });
    }

    const current = existing.rows[0];
    const projectTz = (current.timezone as string) || DEFAULT_TIMEZONE;
    const nextPublic = typeof body.isPublic === "boolean" ? body.isPublic : current.is_public;
    const nextLock =
      typeof body.lockAfterDeadline === "boolean"
        ? body.lockAfterDeadline
        : current.lock_after_deadline;
    const nextAllowedSources = Array.isArray(body.allowedSources)
      ? parseAllowedSources(body.allowedSources.join(",")).join(",")
      : current.allowed_sources;
    const nextTitle =
      typeof body.title === "string" && body.title.trim() ? body.title.trim() : current.title;
    const nextDeadline =
      "deadlineGmt6" in body
        ? zonedLocalToIso(body.deadlineGmt6, projectTz)
        : current.deadline_at;

    const updated = await pool.query(
      `UPDATE sprints
       SET is_public = $1, title = $2, deadline_at = $3, allowed_sources = $4, lock_after_deadline = $5
       WHERE id = $6 AND project_id = $7
       RETURNING id, sprint_number, title, deadline_at, watch_id, is_public, allowed_sources, lock_after_deadline`,
      [nextPublic, nextTitle, nextDeadline, nextAllowedSources, nextLock, sprintId, session.projectId]
    );

    invalidateProjectAndWatchCache({
      projectCode: session.projectCode,
      watchId: updated.rows[0].watch_id,
    });

    const res = NextResponse.json({ sprint: updated.rows[0] });
    res.cookies.set(cacheBypassCookieConfig());
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update sprint.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ code: string; sprintId: string }> }
) {
  try {
    const { code, sprintId } = await context.params;
    const session = await getSession();
    if (!session || session.projectCode.toLowerCase() !== code.toLowerCase()) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (session.role !== "manager") {
      return NextResponse.json(
        { error: "Only the project manager can delete sprints." },
        { status: 403 }
      );
    }
    if (await isProjectArchived(session.projectId)) {
      return NextResponse.json(
        { error: "Project is archived. Unarchive it first to delete sprints." },
        { status: 403 }
      );
    }

    await ensureSchema();
    const pool = getPool();

    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM sprints WHERE project_id = $1`,
      [session.projectId]
    );
    if (Number(countRes.rows[0]?.cnt) <= 1) {
      return NextResponse.json(
        { error: "Cannot delete the only sprint in a project." },
        { status: 400 }
      );
    }

    const spRes = await pool.query(
      `SELECT id, watch_id FROM sprints WHERE id = $1 AND project_id = $2`,
      [sprintId, session.projectId]
    );
    if (spRes.rowCount === 0) {
      return NextResponse.json({ error: "Sprint not found." }, { status: 404 });
    }
    const watchId = spRes.rows[0].watch_id as string;

    const r2Res = await pool.query(
      `SELECT r2_key FROM submissions WHERE sprint_id = $1 AND source_type = 'r2' AND r2_key <> ''`,
      [sprintId]
    );
    const r2Keys = r2Res.rows.map((r) => r.r2_key as string);

    await pool.query(`DELETE FROM sprints WHERE id = $1 AND project_id = $2`, [
      sprintId,
      session.projectId,
    ]);

    if (r2Keys.length > 0) {
      Promise.allSettled(r2Keys.map((key) => deleteR2Object(key))).catch(() => {});
    }

    invalidateProjectAndWatchCache({
      projectCode: session.projectCode,
      watchId,
      projectsList: true,
    });

    const res = NextResponse.json({ ok: true });
    res.cookies.set(cacheBypassCookieConfig());
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete sprint.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
