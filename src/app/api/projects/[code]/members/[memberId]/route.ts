import { NextResponse } from "next/server";
import { getSession, hashPassword, verifyPassword } from "@/lib/auth";
import { ensureSchema, getPool, isProjectArchived } from "@/lib/db";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ code: string; memberId: string }> }
) {
  try {
    const { code, memberId } = await context.params;
    const session = await getSession();
    if (!session || session.projectCode.toLowerCase() !== code.toLowerCase()) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const isSelf = session.memberId === memberId;
    const isManager = session.role === "manager";
    if (!isManager && !isSelf) {
      return NextResponse.json(
        { error: "You can only change your own password." },
        { status: 403 }
      );
    }
    if (await isProjectArchived(session.projectId)) {
      return NextResponse.json(
        { error: "Project is archived. Unarchive it first to change passwords." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const newPassword = String(body.newPassword || "");
    const currentPassword = String(body.currentPassword || "");

    if (!newPassword.trim()) {
      return NextResponse.json(
        { error: "New password is required." },
        { status: 400 }
      );
    }

    await ensureSchema();
    const pool = getPool();

    const targetRes = await pool.query(
      `SELECT id, password_hash FROM members WHERE id = $1 AND project_id = $2`,
      [memberId, session.projectId]
    );
    if (targetRes.rowCount === 0) {
      return NextResponse.json({ error: "Member not found." }, { status: 404 });
    }

    // Non-manager members must confirm their current password
    if (!isManager) {
      if (!currentPassword || !verifyPassword(currentPassword, targetRes.rows[0].password_hash)) {
        return NextResponse.json(
          { error: "Current password is incorrect." },
          { status: 400 }
        );
      }
    }

    await pool.query(
      `UPDATE members SET password_hash = $1 WHERE id = $2 AND project_id = $3`,
      [hashPassword(newPassword), memberId, session.projectId]
    );

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update password.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
