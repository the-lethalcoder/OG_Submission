import { NextResponse } from "next/server";
import { clearSessionCookieConfig } from "@/lib/auth";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(clearSessionCookieConfig());
  return res;
}
