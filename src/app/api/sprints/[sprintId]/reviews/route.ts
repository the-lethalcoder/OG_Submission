import { NextResponse } from "next/server";
import { cacheBypassCookieConfig, getSession } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
import { invalidateProjectAndWatchCache, type SprintReviewItem } from "@/lib/project-queries";
import { DEFAULT_TIMEZONE, formatInTimeZone, isValidTimeZone } from "@/lib/time";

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
    const submissionId = typeof body.submissionId === "string" ? body.submissionId.trim() : "";

    if (!comment) {
      return NextResponse.json({ error: "Feedback comment cannot be empty." }, { status: 400 });
    }
    if (submissionId && session.role !== "faculty") {
      return NextResponse.json(
        { error: "Only faculty reviewers can submit per-video member feedback." },
        { status: 403 }
      );
    }

    await ensureSchema();
    const pool = getPool();

    const spRes = await pool.query(
      `SELECT sp.id, sp.watch_id, p.timezone
       FROM sprints sp
       JOIN projects p ON p.id = sp.project_id
       WHERE sp.id = $1 AND sp.project_id = $2`,
      [sprintId, session.projectId]
    );
    if (spRes.rowCount === 0) {
      return NextResponse.json({ error: "Sprint not found." }, { status: 404 });
    }
    const watchId = spRes.rows[0].watch_id as string;
    const rawTz = spRes.rows[0].timezone as string;
    const projectTz = isValidTimeZone(rawTz) ? rawTz : DEFAULT_TIMEZONE;

    let targetMemberId: string | null = null;
    let targetMemberCode: string | null = null;
    let targetDisplayName: string | null = null;
    let resolvedSubmissionId: string | null = null;
    let submissionFileName: string | null = null;

    if (submissionId) {
      const subRes = await pool.query(
        `SELECT s.id, s.member_id, s.file_name, m.member_code, m.display_name
         FROM submissions s
         JOIN members m ON m.id = s.member_id
         WHERE s.id = $1 AND s.sprint_id = $2`,
        [submissionId, sprintId]
      );
      if (subRes.rowCount === 0) {
        return NextResponse.json(
          { error: "Submitted video clip not found for this sprint." },
          { status: 404 }
        );
      }
      const subRow = subRes.rows[0];
      resolvedSubmissionId = subRow.id as string;
      targetMemberId = subRow.member_id as string;
      targetMemberCode = subRow.member_code as string;
      targetDisplayName = subRow.display_name as string;
      submissionFileName = subRow.file_name as string;
    }

    const ins = await pool.query(
      `INSERT INTO sprint_reviews (sprint_id, member_id, target_member_id, submission_id, comment)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, sprint_id, member_id, target_member_id, submission_id, comment, created_at`,
      [sprintId, session.memberId, targetMemberId, resolvedSubmissionId, comment]
    );
    const created = ins.rows[0];
    const createdAtIso = new Date(created.created_at).toISOString();

    const review: SprintReviewItem = {
      id: created.id as string,
      sprintId: created.sprint_id as string,
      memberId: session.memberId,
      memberCode: session.memberCode,
      displayName: session.displayName,
      role: session.role,
      targetMemberId,
      targetMemberCode,
      targetDisplayName,
      submissionId: resolvedSubmissionId,
      submissionFileName,
      comment: created.comment as string,
      createdAt: createdAtIso,
      createdAtFormatted: formatInTimeZone(createdAtIso, projectTz),
    };

    invalidateProjectAndWatchCache({
      projectCode: session.projectCode,
      watchId,
    });

    const res = NextResponse.json({ review }, { status: 201 });
    res.cookies.set(cacheBypassCookieConfig());
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save faculty feedback.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
