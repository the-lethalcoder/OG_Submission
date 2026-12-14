"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function MemberLoginCard({
  defaultProjectCode = "",
  prefillProjectCode = "",
  redirectTo,
  heading = "Sign in to a project",
  subtitle = "Use the project code, member ID, and password created for your team.",
}: {
  defaultProjectCode?: string;
  prefillProjectCode?: string;
  redirectTo?: string;
  heading?: string;
  subtitle?: string;
}) {
  const router = useRouter();
  const [projectCode, setProjectCode] = useState(defaultProjectCode || prefillProjectCode);
  const [memberCode, setMemberCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (prefillProjectCode && !defaultProjectCode) {
      setProjectCode(prefillProjectCode);
    }
  }, [prefillProjectCode, defaultProjectCode]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectCode, memberCode, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }
      const target = redirectTo || `/project/${data.session.projectCode}`;
      router.push(target);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="studio-panel p-5 sm:p-6 space-y-5 animate-studio-enter">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--ink)]">{heading}</h2>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
            {subtitle}
          </p>
        </div>
        <span
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border shrink-0"
          style={{
            background: "var(--accent-soft)",
            borderColor: "var(--accent-border)",
            color: "var(--accent-ink)",
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          Team access
        </span>
      </div>

      <div className="callout-banner px-4 py-3.5 flex items-start gap-3">
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
          style={{ background: "var(--accent)", color: "#ffffff" }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
            <circle cx="12" cy="12" r="9" />
          </svg>
        </div>
        <div>
          <p className="text-base sm:text-lg font-bold tracking-tight text-[var(--ink)]">
            Remember your Project Code &amp; Member ID
          </p>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: "var(--accent-ink)" }}>
            Every member, manager, and faculty reviewer needs their Project Code, Member ID, and password to sign in.
          </p>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-xl text-sm font-medium border flex items-center gap-2"
          style={{
            background: "var(--warn-bg)",
            borderColor: "var(--warn-border)",
            color: "var(--warn)",
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M15 9l-6 6M9 9l6 6" />
          </svg>
          <span>{error}</span>
        </div>
      ) : null}

      <div>
        <label className="field-label" htmlFor="login-project-code">
          Project code
        </label>
        <div className="relative">
          <span
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
            aria-hidden="true"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18" />
            </svg>
          </span>
          <input
            id="login-project-code"
            className="field-input font-mono-tabular !pl-9"
            value={projectCode}
            onChange={(e) => setProjectCode(e.target.value)}
            placeholder="e.g. cse470-team-4a1b"
            required
            disabled={Boolean(defaultProjectCode)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="field-label" htmlFor="login-member-code">
            Member / Faculty ID
          </label>
          <div className="relative">
            <span
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              aria-hidden="true"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6" />
              </svg>
            </span>
            <input
              id="login-member-code"
              className="field-input font-mono-tabular !pl-9"
              value={memberCode}
              onChange={(e) => setMemberCode(e.target.value)}
              placeholder="e.g. 24101279"
              required
            />
          </div>
        </div>

        <div>
          <label className="field-label" htmlFor="login-password">
            Password
          </label>
          <div className="relative">
            <span
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              aria-hidden="true"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="4" y="11" width="16" height="9" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
            </span>
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              className="field-input !pl-9 !pr-14"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-medium px-1.5 py-0.5 rounded text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>
      </div>

      <button type="submit" disabled={loading} className="btn-primary w-full py-2.5 text-sm">
        {loading ? (
          <>
            <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
            Signing in...
          </>
        ) : (
          "Sign in to workspace"
        )}
      </button>
    </form>
  );
}
