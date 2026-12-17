import { NextResponse } from "next/server";
import { cacheBypassCookieConfig, generateWatchId, getSession } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
import { DEFAULT_TIMEZONE, zonedLocalToIso } from "@/lib/time";
import { invalidateProjectAndWatchCache } from "@/lib/project-queries";

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const session = await getSession();
    if (!session || session.projectCode.toLowerCase() !== code.toLowerCase()) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (session.role !== "manager") {
      return NextResponse.json(
        { error: "Only the project manager can create new sprints." },
        { status: 403 }
      );
    }
    if (await isProjectArchived(session.projectId)) {
      return NextResponse.json(
        { error: "Project is archived. Unarchive it first to add sprints." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const title = String(body.title || "").trim();

    await ensureSchema();
    const pool = getPool();

    const projRes = await pool.query(
      `SELECT timezone FROM projects WHERE id = $1`,
      [session.projectId]
    );
    const projectTz = (projRes.rows[0]?.timezone as string) || DEFAULT_TIMEZONE;
    const deadlineIso = zonedLocalToIso(body.deadlineGmt6, projectTz);

    const maxRes = await pool.query(
      `SELECT COALESCE(MAX(sprint_number), 0) AS max_num FROM sprints WHERE project_id = $1`,
      [session.projectId]
    );
    const nextNum = Number(maxRes.rows[0].max_num) + 1;
    const sprintTitle = title || `Sprint ${nextNum}`;
    const watchId = generateWatchId(11);

    const insRes = await pool.query(
      `INSERT INTO sprints (project_id, sprint_number, title, deadline_at, watch_id, is_public)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       RETURNING id, sprint_number, title, deadline_at, watch_id, is_public`,
      [session.projectId, nextNum, sprintTitle, deadlineIso, watchId]
    );

    invalidateProjectAndWatchCache({
      projectCode: session.projectCode,
      watchId: insRes.rows[0].watch_id,
    });

    const res = NextResponse.json({ sprint: insRes.rows[0] }, { status: 201 });
    res.cookies.set(cacheBypassCookieConfig());
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create sprint.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
