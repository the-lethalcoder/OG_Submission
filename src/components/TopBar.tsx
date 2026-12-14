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
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    const active = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    setTheme(active);
  }, []);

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

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("og-theme", next);
    } catch {
      // ignore storage errors
    }
    setTheme(next);
  }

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

  const roleDotColor =
    initialSession?.role === "manager"
      ? "var(--accent)"
      : initialSession?.role === "faculty"
      ? "var(--faculty)"
      : "var(--ok)";

  return (
    <header
      style={{
        borderBottom: "1px solid var(--border)",
        background: "var(--header-bg)",
      }}
      className="sticky top-0 z-30 backdrop-blur-md"
    >
      <div className="max-w-[1200px] mx-auto px-3 sm:px-6 h-15 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-3 sm:gap-5 shrink-0">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[14px] sm:text-[15px] font-bold tracking-tight text-[var(--ink)] no-underline shrink-0"
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="shrink-0 shadow-xs rounded-[7px]"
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
            className="hidden md:inline-flex items-center gap-2 text-xs font-mono-tabular px-2.5 py-1 rounded-md border"
            style={{
              borderColor: "var(--border)",
              color: "var(--muted)",
              background: "var(--surface)",
            }}
            title={`Active timezone: ${timeZone}`}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0 animate-live-pulse"
              style={{ background: "#10b981" }}
              aria-hidden="true"
            />
            <span>{clock || "Loading clock..."}</span>
          </span>
        </div>

        <nav className="flex items-center gap-2 sm:gap-2.5 text-sm min-w-0">
          <button
            type="button"
            onClick={toggleTheme}
            className="btn-secondary text-xs py-1.5 px-2.5 shrink-0"
            aria-label={theme === "dark" ? "Switch to day mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to day mode" : "Switch to dark mode"}
          >
            {theme === "dark" ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
            <span className="hidden sm:inline">{theme === "dark" ? "Day" : "Dark"}</span>
          </button>

          {initialSession ? (
            <>
              <Link
                href={`/project/${initialSession.projectCode}`}
                className="inline-flex items-center gap-2 min-w-0 max-w-[130px] sm:max-w-[260px] md:max-w-none px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs sm:text-[13px] font-medium no-underline transition-colors"
                style={{
                  borderColor: "var(--border)",
                  color: "var(--ink)",
                  background: "var(--surface)",
                }}
                title={`${initialSession.displayName} (${roleLabel})`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: roleDotColor }}
                  aria-hidden="true"
                />
                <span className="truncate">{initialSession.displayName}</span>
                <span
                  className="hidden sm:inline text-xs font-medium shrink-0"
                  style={{ color: "var(--muted)" }}
                >
                  {roleLabel}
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
              Sign in
            </Link>
          )}
        </nav>
      </div>
      <div
        className="md:hidden px-3 py-1 text-[11px] font-mono-tabular flex items-center justify-center gap-1.5 border-t"
        style={{
          borderColor: "var(--border)",
          color: "var(--muted)",
          background: "var(--surface)",
        }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0 animate-live-pulse"
          style={{ background: "#10b981" }}
          aria-hidden="true"
        />
        <span>{clock || "Loading clock..."}</span>
      </div>
    </header>
  );
}
