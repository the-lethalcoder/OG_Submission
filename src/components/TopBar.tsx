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

  return (
    <header
      style={{ borderBottom: "1px solid var(--border)", background: "var(--surface)" }}
      className="sticky top-0 z-30"
    >
      <div className="max-w-[1140px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-3 sm:gap-5 shrink-0">
          <Link
            href="/"
            className="flex items-center gap-2 text-[14px] sm:text-[15px] font-bold tracking-tight text-[#0F172A] no-underline shrink-0"
          >
            <svg
              width="26"
              height="26"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="64" height="64" rx="15" fill="#0052FF" />
              <path
                d="M25.5 14.5C25.5 12.9 27.3 12 28.6 12.9L42.2 21.4C43.4 22.2 43.4 24 42.2 24.8L28.6 33.3C27.3 34.2 25.5 33.3 25.5 31.7V14.5Z"
                fill="#FFFFFF"
              />
              <rect x="13" y="38.5" width="38" height="4.8" rx="2.4" fill="#FFFFFF" />
              <rect
                x="13"
                y="46"
                width="29"
                height="4.8"
                rx="2.4"
                fill="#FFFFFF"
                fillOpacity="0.82"
              />
              <rect
                x="13"
                y="53.5"
                width="19"
                height="4.8"
                rx="2.4"
                fill="#FFFFFF"
                fillOpacity="0.58"
              />
            </svg>
            <span>OG_Submission</span>
          </Link>

          <span
            className="hidden md:inline-block text-xs font-mono-tabular px-2.5 py-1 rounded-md border"
            style={{
              borderColor: "var(--border)",
              color: "var(--muted)",
              background: "var(--bg)",
            }}
            title={`Active timezone: ${timeZone}`}
          >
            {clock || "Loading clock..."}
          </span>
        </div>

        <nav className="flex items-center gap-2 sm:gap-3 text-sm min-w-0">
          {initialSession ? (
            <>
              <Link
                href={`/project/${initialSession.projectCode}`}
                className="min-w-0 max-w-[125px] sm:max-w-[240px] md:max-w-none truncate px-2.5 sm:px-3 py-1.5 rounded-md border text-xs sm:text-[13px] font-medium no-underline transition-colors"
                style={{
                  borderColor: "var(--border)",
                  color: "var(--ink)",
                  background: "var(--bg)",
                }}
                title={`${initialSession.displayName} (${
                  initialSession.role === "manager"
                    ? "Manager"
                    : initialSession.role === "faculty"
                    ? "Faculty"
                    : "Member"
                })`}
              >
                {initialSession.displayName}
                <span className="hidden sm:inline">
                  {" "}
                  (
                  {initialSession.role === "manager"
                    ? "Manager"
                    : initialSession.role === "faculty"
                    ? "Faculty"
                    : "Member"}
                  )
                </span>
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                className="btn-secondary text-xs sm:text-[13px] py-1.5 px-2.5 sm:px-3 shrink-0"
              >
                Sign out
              </button>
            </>
          ) : (
            <Link
              href="/"
              className="btn-secondary text-xs sm:text-[13px] py-1.5 px-2.5 sm:px-3 no-underline shrink-0"
            >
              Sign in / New
            </Link>
          )}
        </nav>
      </div>
      <div
        className="md:hidden px-3 py-1 text-[11px] font-mono-tabular text-center border-t"
        style={{
          borderColor: "var(--border)",
          color: "var(--muted)",
          background: "var(--bg)",
        }}
      >
        {clock || "Loading clock..."}
      </div>
    </header>
  );
}
