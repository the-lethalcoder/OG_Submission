import { NextResponse } from "next/server";
import { ensureSchema, getPool } from "@/lib/db";
import { sessionCookieConfig, signSession, verifyPassword } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const projectCode = String(body.projectCode || "").trim().toLowerCase();
    const memberCode = String(body.memberCode || "").trim();
    const password = String(body.password || "");

    if (!projectCode || !memberCode || !password) {
      return NextResponse.json(
        { error: "Project code, member ID, and password are required." },
        { status: 400 }
      );
    }

    await ensureSchema();
    const pool = getPool();
    const result = await pool.query(
      `SELECT m.id, m.member_code, m.display_name, m.role, m.password_hash,
              p.id AS project_id, p.code AS project_code, p.name AS project_name
       FROM members m
       JOIN projects p ON p.id = m.project_id
       WHERE LOWER(p.code) = $1 AND LOWER(m.member_code) = LOWER($2)
       LIMIT 1`,
      [projectCode, memberCode]
    );

    if (result.rowCount === 0) {
      return NextResponse.json(
        { error: "Invalid project code, member ID, or password." },
        { status: 401 }
      );
    }

    const row = result.rows[0];
    if (!verifyPassword(password, row.password_hash)) {
      return NextResponse.json(
        { error: "Invalid project code, member ID, or password." },
        { status: 401 }
      );
    }

    const token = signSession({
      memberId: row.id,
      projectId: row.project_id,
      projectCode: row.project_code,
      memberCode: row.member_code,
      displayName: row.display_name,
      role: row.role,
    });

    const res = NextResponse.json({
      session: {
        memberId: row.id,
        projectId: row.project_id,
        projectCode: row.project_code,
        projectName: row.project_name,
        memberCode: row.member_code,
        displayName: row.display_name,
        role: row.role,
      },
    });
    res.cookies.set(sessionCookieConfig(token));
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Login failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
