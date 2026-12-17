"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function MemberLoginCard({
  defaultProjectCode = "",
  prefillProjectCode = "",
  redirectTo,
  heading = "Sign in to a project",
  subtitle = "Use the project code, member ID, and password created for your team.",
  embedded = false,
}: {
  defaultProjectCode?: string;
  prefillProjectCode?: string;
  redirectTo?: string;
  heading?: string;
  subtitle?: string;
  embedded?: boolean;
}) {
  const router = useRouter();
  const [projectCode, setProjectCode] = useState(defaultProjectCode || prefillProjectCode);
  const [memberCode, setMemberCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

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

  const formBody = (
    <form onSubmit={handleSubmit} className="space-y-4">
      {embedded ? (
        <div>
          <h2 className="text-lg font-bold text-[var(--text)]">{heading}</h2>
          <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
            {subtitle}
          </p>
        </div>
      ) : (
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          {subtitle}
        </p>
      )}

      <div
        className="callout-banner px-3.5 py-3 flex items-start gap-3"
        style={{ borderLeft: "4px solid var(--accent)" }}
      >
        <div
          className="w-7 h-7 flex items-center justify-center shrink-0 mt-0.5 font-mono-tabular font-bold text-sm"
          style={{ background: "var(--accent)", color: "var(--on-accent)" }}
          aria-hidden="true"
        >
          !
        </div>
        <div>
          <p className="text-sm sm:text-base font-bold text-[var(--text)]">
            Remember your Project Code &amp; Member ID
          </p>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: "var(--muted)" }}>
            Every member, manager, and faculty reviewer needs their Project Code, Member ID, and password to sign in.
          </p>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="px-3 py-2 text-sm font-bold border"
          style={{
            background: "var(--warn-bg)",
            borderColor: "var(--warn-border)",
            color: "var(--warn)",
          }}
        >
          {error}
        </div>
      ) : null}

      <div>
        <label className="field-label" htmlFor="login-project-code">
          Project code
        </label>
        <input
          id="login-project-code"
          className="field-input font-mono-tabular"
          value={projectCode}
          onChange={(e) => setProjectCode(e.target.value)}
          placeholder="e.g. cse470-team-4a1b"
          required
          disabled={Boolean(defaultProjectCode)}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="field-label" htmlFor="login-member-code">
            Member / Faculty ID
          </label>
          <input
            id="login-member-code"
            className="field-input font-mono-tabular"
            value={memberCode}
            onChange={(e) => setMemberCode(e.target.value)}
            placeholder="e.g. 24101279"
            required
          />
        </div>

        <div>
          <label className="field-label" htmlFor="login-password">
            Password
          </label>
          <div className="flex items-stretch gap-1.5">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              className="field-input flex-1 min-w-0"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="btn-secondary text-xs px-2.5 shrink-0"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>
      </div>

      <button type="submit" disabled={loading} className="btn-primary w-full py-2 text-sm">
        {loading ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );

  if (embedded) {
    return formBody;
  }

  return (
    <div className="win-window">
      <div className={`win-titlebar ${collapsed ? "win-titlebar-inactive" : ""}`}>
        <span className="truncate">{heading}</span>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="win-chrome-btn"
          aria-label={collapsed ? "Expand sign in window" : "Collapse sign in window"}
          title={collapsed ? "Expand" : "Collapse"}
        >
          {collapsed ? "+" : "_"}
        </button>
      </div>
      {!collapsed && <div className="p-4 sm:p-5">{formBody}</div>}
    </div>
  );
}
