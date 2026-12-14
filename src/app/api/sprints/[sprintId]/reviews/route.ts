import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
import { invalidateProjectAndWatchCache } from "@/lib/project-queries";

export async function POST(
  req: Request,
  context: { params: Promise<{ sprintId: string }> }
) {
  try {
    const { sprintId } = await context.params;
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (session.role !== "faculty" && session.role !== "manager") {
      return NextResponse.json(
        { error: "Only faculty reviewers or the project manager can post evaluation remarks." },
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
    const comment = String(body.comment || "").trim().slice(0, 1000);
    if (!comment) {
      return NextResponse.json({ error: "Feedback comment cannot be empty." }, { status: 400 });
    }

    await ensureSchema();
    const pool = getPool();

    const spRes = await pool.query(
      `SELECT id, watch_id FROM sprints WHERE id = $1 AND project_id = $2`,
      [sprintId, session.projectId]
    );
    if (spRes.rowCount === 0) {
      return NextResponse.json({ error: "Sprint not found." }, { status: 404 });
    }
    const watchId = spRes.rows[0].watch_id as string;

    const ins = await pool.query(
      `INSERT INTO sprint_reviews (sprint_id, member_id, comment)
       VALUES ($1, $2, $3)
       RETURNING id, sprint_id, member_id, comment, created_at`,
      [sprintId, session.memberId, comment]
    );

    invalidateProjectAndWatchCache({
      projectCode: session.projectCode,
      watchId,
    });

    return NextResponse.json({ review: ins.rows[0] }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save faculty feedback.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
