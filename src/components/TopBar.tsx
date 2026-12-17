"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SessionPayload } from "@/lib/auth";
import { DEFAULT_TIMEZONE, formatInTimeZone } from "@/lib/time";

export default function TopBar({
  initialSession,
}: {
  initialSession: SessionPayload | null;
}) {
  const router = useRouter();
  const [timeZone, setTimeZone] = useState<string>(DEFAULT_TIMEZONE);
  const [clock, setClock] = useState<string>("");

  useEffect(() => {
    const onTz = (evt: Event) => {
      const next = (evt as CustomEvent<string>).detail;
      if (next) setTimeZone(next);
    };
    window.addEventListener("og-timezone", onTz);
    return () => window.removeEventListener("og-timezone", onTz);
  }, []);

  useEffect(() => {
    const tick = () => setClock(formatInTimeZone(new Date(), timeZone));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timeZone]);

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  const roleLabel =
    initialSession?.role === "manager"
      ? "Manager"
      : initialSession?.role === "faculty"
      ? "Faculty"
      : "Member";

  return (
    <header
      style={{
        background: "var(--surface)",
        borderBottom: "2px solid var(--control-border)",
        boxShadow: "inset 0 1px #ffffff, inset 0 -1px #555555",
      }}
      className="sticky top-0 z-30"
    >
      <div className="max-w-[1200px] mx-auto px-3 sm:px-6 py-2 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <Link
            href="/"
            className="btn-secondary py-1 px-2.5 text-sm font-bold tracking-tight no-underline shrink-0"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="64" height="64" fill="#000080" />
              <path
                d="M25 14L43 23L25 32V14Z"
                fill="#FFFFFF"
              />
              <rect x="13" y="39" width="38" height="5" fill="#FFFFFF" />
              <rect x="13" y="47" width="28" height="5" fill="#C3C3C3" />
              <rect x="13" y="55" width="18" height="4" fill="#808080" />
            </svg>
            <span className="font-display-90 text-[16px]">OG_Submission</span>
          </Link>

          <span
            className="hidden md:inline-flex items-center gap-2 text-xs font-mono-tabular px-2.5 py-1.5 win-well"
            title={`Active timezone: ${timeZone}`}
          >
            <span
              className="w-2 h-2 shrink-0"
              style={{ background: "var(--ok)", border: "1px solid #000" }}
              aria-hidden="true"
            />
            <span>{clock || "Loading clock..."}</span>
          </span>
        </div>

        <nav className="flex items-center gap-2 text-sm min-w-0">
          {initialSession ? (
            <>
              <Link
                href={`/project/${initialSession.projectCode}`}
                className="inline-flex items-center gap-2 min-w-0 max-w-[140px] sm:max-w-[260px] md:max-w-none px-2.5 py-1.5 win-well text-xs sm:text-[13px] font-bold no-underline"
                title={`${initialSession.displayName} (${roleLabel})`}
              >
                <span className="truncate">{initialSession.displayName}</span>
                <span
                  className="hidden sm:inline text-xs font-normal shrink-0"
                  style={{ color: "var(--muted)" }}
                >
                  [{roleLabel}]
                </span>
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                className="btn-secondary text-xs sm:text-[13px] py-1 px-2.5 shrink-0"
              >
                Sign out
              </button>
            </>
          ) : (
            <Link
              href="/"
              className="btn-secondary text-xs sm:text-[13px] py-1 px-3 no-underline shrink-0"
            >
              Sign in
            </Link>
          )}
        </nav>
      </div>
      <div
        className="md:hidden px-3 py-1 text-[11px] font-mono-tabular flex items-center justify-center gap-1.5 border-t"
        style={{
          borderColor: "var(--border)",
          color: "var(--text)",
          background: "var(--surface-well)",
        }}
      >
        <span
          className="w-2 h-2 shrink-0"
          style={{ background: "var(--ok)", border: "1px solid #000" }}
          aria-hidden="true"
        />
        <span>{clock || "Loading clock..."}</span>
      </div>
    </header>
  );
}
