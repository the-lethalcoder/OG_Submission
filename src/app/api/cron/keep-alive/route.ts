import { NextResponse } from "next/server";
import { ensureSchema, getPool } from "@/lib/db";
import { formatGmt6 } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = req.headers.get("authorization");
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  try {
    await ensureSchema();
    const res = await getPool().query("SELECT 1 AS alive, NOW() AS now");
    const dbNow = res.rows[0]?.now;
    return NextResponse.json(
      {
        ok: true,
        alive: res.rows[0]?.alive === 1,
        dbTime: dbNow,
        pingedAtGmt6: formatGmt6(dbNow),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Database ping failed";
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
