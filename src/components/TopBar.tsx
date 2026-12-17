"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { SessionPayload } from "@/lib/auth";

export default function TopBar({
  initialSession,
}: {
  initialSession: SessionPayload | null;
}) {
  const router = useRouter();
  const pathname = usePathname();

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

  const contextLabel = pathname.startsWith("/project/")
    ? `Workspace / ${initialSession?.projectCode || pathname.split("/")[2] || ""}`
    : pathname.startsWith("/watch/")
    ? "Screening / Watch Player"
    : "Desktop / Portal";

  return (
    <header
      style={{
        background: "var(--surface)",
        borderBottom: "2px solid var(--control-border)",
        boxShadow: "inset 0 1px #ffffff, inset 0 -1px #555555",
      }}
      className="sticky top-0 z-30"
    >
      <div className="max-w-[1200px] mx-auto px-2.5 sm:px-6 py-2 flex items-center justify-between gap-1.5 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
          <Link
            href="/"
            className="btn-secondary min-h-0 py-1 px-2 sm:px-2.5 text-sm font-bold tracking-tight no-underline shrink-0"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="w-4 h-4 sm:w-5 sm:h-5 shrink-0"
            >
              <rect width="64" height="64" fill="#000080" />
              <path d="M25 14L43 23L25 32V14Z" fill="#FFFFFF" />
              <rect x="13" y="39" width="38" height="5" fill="#FFFFFF" />
              <rect x="13" y="47" width="28" height="5" fill="#C3C3C3" />
              <rect x="13" y="55" width="18" height="4" fill="#808080" />
            </svg>
            <span className="font-display-90 text-[13px] sm:text-[16px]">OG_Submission</span>
          </Link>

          <span
            className="hidden sm:inline-block text-xs font-mono-tabular truncate px-2 py-1 win-well"
            style={{ color: "var(--muted)" }}
          >
            {contextLabel}
          </span>
        </div>

        <nav className="flex items-center justify-end gap-1.5 sm:gap-2 text-sm flex-1 min-w-0">
          {initialSession ? (
            <>
              <Link
                href={`/project/${initialSession.projectCode}`}
                className="inline-flex items-center gap-1.5 sm:gap-2 min-w-0 flex-initial sm:max-w-[260px] md:max-w-none px-2 sm:px-2.5 py-1 sm:py-1.5 win-well text-xs sm:text-[13px] font-bold no-underline"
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
                className="btn-secondary min-h-0 text-xs sm:text-[13px] py-1 px-2 sm:px-2.5 shrink-0"
              >
                Sign out
              </button>
            </>
          ) : pathname !== "/" ? (
            <Link
              href="/"
              className="btn-secondary min-h-0 text-xs sm:text-[13px] py-1 px-2.5 sm:px-3 no-underline shrink-0"
            >
              Sign in
            </Link>
          ) : (
            <span
              className="text-xs font-mono-tabular px-2 sm:px-2.5 py-1 sm:py-1.5 win-well truncate"
              style={{ color: "var(--muted)" }}
            >
              Guest session
            </span>
          )}
        </nav>
      </div>
    </header>
  );
}
