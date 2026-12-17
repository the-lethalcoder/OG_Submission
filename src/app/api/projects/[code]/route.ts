import { NextResponse } from "next/server";
import {
  cacheBypassCookieConfig,
  clearSessionCookieConfig,
  getSession,
  shouldBypassReadCache,
} from "@/lib/auth";
import { ensureSchema, getPool } from "@/lib/db";
import {
  getProjectWorkspace,
  invalidateProjectAndWatchCache,
} from "@/lib/project-queries";
import { deleteR2Object } from "@/lib/r2";
import { getTimeZoneShortOffset, isValidTimeZone } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const fresh =
      new URL(req.url).searchParams.get("fresh") === "1" || (await shouldBypassReadCache());
    const session = await getSession();
    const workspace = await getProjectWorkspace(code.toLowerCase(), {
      fresh,
      viewer: session,
    });

    if (!workspace) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    if (!session || session.projectId !== workspace.project.id) {
      return NextResponse.json(
        { error: "Sign in with your project member ID and password to view this workspace." },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { workspace, currentUser: session },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load project.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const normalizedCode = code.toLowerCase();
    const session = await getSession();

    if (!session || session.projectCode.toLowerCase() !== normalizedCode) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (session.role !== "manager") {
      return NextResponse.json(
        { error: "Only the project manager can change project settings." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const hasTz = typeof body.timezone === "string" && body.timezone.trim().length > 0;
    const hasArchived = typeof body.isArchived === "boolean";

    if (!hasTz && !hasArchived) {
      return NextResponse.json({ error: "No valid settings provided." }, { status: 400 });
    }

    let nextTz: string | null = null;
    if (hasTz) {
      const tz = String(body.timezone).trim();
      if (!isValidTimeZone(tz)) {
        return NextResponse.json(
          { error: "Invalid IANA timezone identifier." },
          { status: 400 }
        );
      }
      nextTz = tz;
    }

    await ensureSchema();
    const pool = getPool();

    const currentRes = await pool.query(
      `SELECT id, timezone, is_archived FROM projects WHERE id = $1 AND LOWER(code) = $2`,
      [session.projectId, normalizedCode]
    );
    if (currentRes.rowCount === 0) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }
    const current = currentRes.rows[0];
    if (current.is_archived && !hasArchived) {
      return NextResponse.json(
        { error: "Project is archived. Unarchive it first to change settings." },
        { status: 403 }
      );
    }

    const finalTz = nextTz ?? (current.timezone as string);
    const finalArchived = hasArchived ? Boolean(body.isArchived) : Boolean(current.is_archived);

    await pool.query(
      `UPDATE projects
       SET timezone = $1, is_archived = $2
       WHERE id = $3 AND LOWER(code) = $4`,
      [finalTz, finalArchived, session.projectId, normalizedCode]
    );

    const spRes = await pool.query(
      `SELECT watch_id FROM sprints WHERE project_id = $1`,
      [session.projectId]
    );

    invalidateProjectAndWatchCache({
      projectCode: normalizedCode,
      projectsList: true,
    });
    for (const row of spRes.rows) {
      invalidateProjectAndWatchCache({ watchId: row.watch_id as string });
    }

    const res = NextResponse.json({
      timezone: finalTz,
      timezoneOffset: getTimeZoneShortOffset(finalTz),
      isArchived: finalArchived,
    });
    res.cookies.set(cacheBypassCookieConfig());
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update project settings.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const normalizedCode = code.toLowerCase();
    const session = await getSession();

    if (!session || session.projectCode.toLowerCase() !== normalizedCode) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (session.role !== "manager") {
      return NextResponse.json(
        { error: "Only the project manager can delete this project." },
        { status: 403 }
      );
    }

    await ensureSchema();
    const pool = getPool();

    const metaRes = await pool.query(
      `SELECT
         COALESCE(
           (SELECT json_agg(sp.watch_id) FROM sprints sp WHERE sp.project_id = $1),
           '[]'::json
         ) AS watch_ids,
         COALESCE(
           (SELECT json_agg(sub.r2_key)
            FROM submissions sub
            JOIN sprints sp ON sp.id = sub.sprint_id
            WHERE sp.project_id = $1),
           '[]'::json
         ) AS r2_keys`,
      [session.projectId]
    );

    const watchIds = (metaRes.rows[0]?.watch_ids || []) as string[];
    const r2Keys = (metaRes.rows[0]?.r2_keys || []) as string[];

    const delRes = await pool.query(
      `DELETE FROM projects WHERE id = $1 AND LOWER(code) = $2 RETURNING id`,
      [session.projectId, normalizedCode]
    );
    if (delRes.rowCount === 0) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    // Best-effort cleanup of stored R2 videos
    if (r2Keys.length > 0) {
      Promise.allSettled(r2Keys.map((key) => deleteR2Object(key))).catch(() => {});
    }

    invalidateProjectAndWatchCache({
      projectCode: normalizedCode,
      projectsList: true,
    });
    for (const watchId of watchIds) {
      invalidateProjectAndWatchCache({ watchId });
    }

    const res = NextResponse.json({ ok: true });
    res.cookies.set(clearSessionCookieConfig());
    res.cookies.set(cacheBypassCookieConfig());
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete project.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
