import { NextResponse } from "next/server";
import { cacheBypassCookieConfig, getSession, hashPassword } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";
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
        { error: "Only the project manager can add members." },
        { status: 403 }
      );
    }
    if (await isProjectArchived(session.projectId)) {
      return NextResponse.json(
        { error: "Project is archived. Unarchive it first to add members." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const memberCode = String(body.memberCode || "").trim();
    const displayName = String(body.displayName || "").trim();
    const password = String(body.password || "");
    const role = body.role === "faculty" ? "faculty" : "member";

    if (!memberCode || !displayName || !password) {
      return NextResponse.json(
        { error: "Member ID, display name, and password are required." },
        { status: 400 }
      );
    }

    await ensureSchema();
    const pool = getPool();

    const dup = await pool.query(
      `SELECT id FROM members WHERE project_id = $1 AND LOWER(member_code) = LOWER($2)`,
      [session.projectId, memberCode]
    );
    if (dup.rowCount && dup.rowCount > 0) {
      return NextResponse.json(
        { error: `Member ID "${memberCode}" already exists in this project.` },
        { status: 409 }
      );
    }

    const inserted = await pool.query(
      `INSERT INTO members (project_id, member_code, display_name, role, password_hash)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, member_code, display_name, role, created_at`,
      [session.projectId, memberCode, displayName, role, hashPassword(password)]
    );

    invalidateProjectAndWatchCache({ projectCode: session.projectCode, projectsList: true });

    const res = NextResponse.json({ member: inserted.rows[0] }, { status: 201 });
    res.cookies.set(cacheBypassCookieConfig());
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to add member.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
