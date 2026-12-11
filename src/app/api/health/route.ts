import { NextResponse } from "next/server";
import { ensureSchema, getPool } from "@/lib/db";

export async function GET() {
  try {
    await ensureSchema();
    const res = await getPool().query("SELECT NOW() AS now");
    return NextResponse.json({ ok: true, dbTime: res.rows[0].now });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Database connection error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
