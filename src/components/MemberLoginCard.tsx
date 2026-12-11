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
    <form onSubmit={handleSubmit} className="hairline-card p-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">{heading}</h2>
        <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
          {subtitle}
        </p>
      </div>

      <div
        className="px-4 py-3 rounded-lg border"
        style={{
          background: "#eff6ff",
          borderColor: "#bfdbfe",
          color: "#0f172a",
        }}
      >
        <p className="text-base sm:text-lg font-bold tracking-tight">
          Remember your Project Code &amp; Member ID
        </p>
        <p className="text-xs sm:text-sm mt-0.5" style={{ color: "#1e3a8a" }}>
          Every member needs their Project Code, Member ID, and password to sign in and upload sprints.
        </p>
      </div>

      {error && (
        <div
          className="text-sm px-3 py-2 rounded-md border"
          style={{
            color: "var(--warn)",
            background: "var(--warn-bg)",
            borderColor: "#fecaca",
          }}
        >
          {error}
        </div>
      )}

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

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="field-label" htmlFor="login-member-id">
            Member ID
          </label>
          <input
            id="login-member-id"
            className="field-input"
            value={memberCode}
            onChange={(e) => setMemberCode(e.target.value)}
            placeholder="e.g. 21201001"
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor="login-password">
            Password
          </label>
          <input
            id="login-password"
            type="password"
            className="field-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Member password"
            required
          />
        </div>
      </div>

      <button type="submit" disabled={loading} className="btn-primary w-full">
        {loading ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
