import { NextResponse } from "next/server";
import { ensureSchema, getPool } from "@/lib/db";
import {
  generateProjectCode,
  generateWatchId,
  hashPassword,
  sessionCookieConfig,
  signSession,
} from "@/lib/auth";
import { DEFAULT_TIMEZONE, isValidTimeZone, zonedLocalToIso } from "@/lib/time";
import { invalidateProjectAndWatchCache } from "@/lib/project-queries";

interface MemberInput {
  memberCode: string;
  displayName: string;
  password: string;
  role?: "member" | "faculty";
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const projectName = String(body.name || "").trim();
    const description = String(body.description || "").trim();
    const rawCode = String(body.projectCode || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");

    const manager = body.manager as MemberInput | undefined;
    const membersInput = Array.isArray(body.members) ? (body.members as MemberInput[]) : [];
    const sprintCount = Math.min(Math.max(Number(body.sprintCount) || 1, 1), 12);
    const firstSprintTitle = String(body.firstSprintTitle || "Sprint 1").trim() || "Sprint 1";
    const rawTz = String(body.timezone || DEFAULT_TIMEZONE).trim();
    const timezone = isValidTimeZone(rawTz) ? rawTz : DEFAULT_TIMEZONE;
    const firstSprintDeadlineIso = zonedLocalToIso(body.firstSprintDeadlineGmt6, timezone);

    if (!projectName) {
      return NextResponse.json({ error: "Project name is required." }, { status: 400 });
    }
    if (!manager?.memberCode?.trim() || !manager?.displayName?.trim() || !manager?.password) {
      return NextResponse.json(
        { error: "Project manager ID, name, and password are required." },
        { status: 400 }
      );
    }

    const seenCodes = new Set<string>([manager.memberCode.trim().toLowerCase()]);
    const cleanedMembers: MemberInput[] = [];
    for (const m of membersInput) {
      const code = String(m?.memberCode || "").trim();
      const name = String(m?.displayName || "").trim();
      const pass = String(m?.password || "");
      if (!code && !name && !pass) continue;
      if (!code || !name || !pass) {
        return NextResponse.json(
          { error: "Every project member needs an ID, display name, and password." },
          { status: 400 }
        );
      }
      const key = code.toLowerCase();
      if (seenCodes.has(key)) {
        return NextResponse.json(
          { error: `Duplicate member ID "${code}". Each member needs a unique ID.` },
          { status: 400 }
        );
      }
      const role = m?.role === "faculty" ? "faculty" : "member";
      seenCodes.add(key);
      cleanedMembers.push({ memberCode: code, displayName: name, password: pass, role });
    }

    await ensureSchema();
    const pool = getPool();
    const client = await pool.connect();

    const projectCode = rawCode || generateProjectCode(projectName);

    try {
      await client.query("BEGIN");

      const existing = await client.query(`SELECT id FROM projects WHERE code = $1`, [projectCode]);
      if (existing.rowCount && existing.rowCount > 0) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: `Project code "${projectCode}" is already taken.` },
          { status: 409 }
        );
      }

      const projRes = await client.query(
        `INSERT INTO projects (code, name, description, timezone)
         VALUES ($1, $2, $3, $4)
         RETURNING id, code, name, description, timezone, created_at`,
        [projectCode, projectName, description, timezone]
      );
      const project = projRes.rows[0];

      const mgrRes = await client.query(
        `INSERT INTO members (project_id, member_code, display_name, role, password_hash)
         VALUES ($1, $2, $3, 'manager', $4)
         RETURNING id, member_code, display_name, role`,
        [
          project.id,
          manager.memberCode.trim(),
          manager.displayName.trim(),
          hashPassword(manager.password),
        ]
      );
      const mgrRow = mgrRes.rows[0];

      for (const m of cleanedMembers) {
        await client.query(
          `INSERT INTO members (project_id, member_code, display_name, role, password_hash)
           VALUES ($1, $2, $3, $4, $5)`,
          [project.id, m.memberCode, m.displayName, m.role || "member", hashPassword(m.password)]
        );
      }

      const createdSprints = [];
      for (let i = 1; i <= sprintCount; i += 1) {
        const title = i === 1 ? firstSprintTitle : `Sprint ${i}`;
        const deadline = i === 1 ? firstSprintDeadlineIso : null;
        const watchId = generateWatchId(11);
        const spRes = await client.query(
          `INSERT INTO sprints (project_id, sprint_number, title, deadline_at, watch_id, is_public)
           VALUES ($1, $2, $3, $4, $5, TRUE)
           RETURNING id, sprint_number, title, watch_id, is_public`,
          [project.id, i, title, deadline, watchId]
        );
        createdSprints.push(spRes.rows[0]);
      }

      await client.query("COMMIT");

      invalidateProjectAndWatchCache({
        projectCode: project.code,
        projectsList: true,
      });

      const token = signSession({
        memberId: mgrRow.id,
        projectId: project.id,
        projectCode: project.code,
        memberCode: mgrRow.member_code,
        displayName: mgrRow.display_name,
        role: "manager",
      });

      const res = NextResponse.json(
        {
          project: { id: project.id, code: project.code, name: project.name },
          sprints: createdSprints,
        },
        { status: 201 }
      );
      res.cookies.set(sessionCookieConfig(token));
      return res;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create project.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
