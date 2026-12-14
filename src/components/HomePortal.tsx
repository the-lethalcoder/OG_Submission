"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { SessionPayload } from "@/lib/auth";
import type { ProjectListItem } from "@/lib/project-queries";
import { DEFAULT_TIMEZONE, TIMEZONE_OPTIONS, getTimeZoneShortOffset } from "@/lib/time";
import MemberLoginCard from "./MemberLoginCard";

interface DraftMember {
  memberCode: string;
  displayName: string;
  password: string;
  role: "member" | "faculty";
}

export default function HomePortal({
  session,
  projects = [],
}: {
  session: SessionPayload | null;
  projects?: ProjectListItem[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"signin" | "create">("signin");
  const [selectedProjectCode, setSelectedProjectCode] = useState("");

  // Create Project state
  const [projectName, setProjectName] = useState("");
  const [projectCode, setProjectCode] = useState("");
  const [description, setDescription] = useState("");
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [sprintCount, setSprintCount] = useState(3);
  const [firstSprintTitle, setFirstSprintTitle] = useState("Sprint 1");
  const [firstSprintDeadlineGmt6, setFirstSprintDeadlineGmt6] = useState("");

  const [mgrName, setMgrName] = useState("");
  const [mgrCode, setMgrCode] = useState("");
  const [mgrPass, setMgrPass] = useState("");

  const [members, setMembers] = useState<DraftMember[]>([
    { memberCode: "", displayName: "", password: "", role: "member" },
    { memberCode: "", displayName: "", password: "", role: "member" },
  ]);

  const [watchInput, setWatchInput] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [hasConfirmedCodes, setHasConfirmedCodes] = useState(false);

  function updateMember(index: number, field: keyof DraftMember, value: string) {
    setMembers((prev) =>
      prev.map((m, i) => (i === index ? { ...m, [field]: value } : m))
    );
  }

  function addMemberRow() {
    setMembers((prev) => [
      ...prev,
      { memberCode: "", displayName: "", password: "", role: "member" },
    ]);
  }

  function removeMemberRow(index: number) {
    setMembers((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setCreateError("");
    setCreating(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: projectName,
          projectCode: projectCode || undefined,
          description,
          timezone,
          sprintCount,
          firstSprintTitle,
          firstSprintDeadlineGmt6: firstSprintDeadlineGmt6 || null,
          manager: {
            memberCode: mgrCode,
            displayName: mgrName,
            password: mgrPass,
          },
          members,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error || "Could not create project.");
        return;
      }
      router.push(`/project/${data.project.code}`);
      router.refresh();
    } catch {
      setCreateError("Network error while creating project.");
    } finally {
      setCreating(false);
    }
  }

  function handleOpenWatch(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = watchInput.trim();
    if (!cleaned) return;
    const match = cleaned.match(/\/watch\/([A-Za-z0-9_-]+)/);
    const id = match ? match[1] : cleaned;
    router.push(`/watch/${id}`);
  }

  return (
    <div className="max-w-[1180px] mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10 animate-studio-enter">
      {/* Broadcast Studio Hero */}
      <section className="max-w-[74ch] space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs font-medium bg-[var(--surface)] border-[var(--border)] text-[var(--ink)] shadow-xs">
            <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-live-pulse" aria-hidden="true" />
            Broadcast Screening Studio
          </div>

          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[var(--ink)] leading-[1.08]">
            Sprint video submissions with full timing transparency
          </h1>

          <p className="text-base sm:text-lg leading-relaxed max-w-[60ch]" style={{ color: "var(--muted)" }}>
            Create a project, assign member and faculty credentials, collect sprint demos via R2,
            YouTube, or Drive with exact timestamp logs, and share one unified sequential watch link.
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-medium">
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border"
              style={{
                background: "var(--accent-soft)",
                borderColor: "var(--accent-border)",
                color: "var(--accent-ink)",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              R2 / YouTube / Drive
            </span>
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border"
              style={{
                background: "var(--surface)",
                borderColor: "var(--border)",
                color: "var(--ink)",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15.5 14" />
              </svg>
              Timezone-locked audit logs
            </span>
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border"
              style={{
                background: "var(--surface)",
                borderColor: "var(--border)",
                color: "var(--ink)",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
              Sequential team player
            </span>
          </div>

          {session && (
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <Link
                href={`/project/${session.projectCode}`}
                className="btn-primary no-underline px-5 py-2.5"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M9 10l5 2-5 2V10z" fill="currentColor" />
                </svg>
                Open active project ({session.projectCode})
              </Link>
            </div>
          )}
      </section>

      {/* Main Workspace Portal Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-4">
          {/* Elevated Segmented Tab Track */}
          <div
            className="inline-flex p-1 rounded-xl border shadow-xs"
            style={{ borderColor: "var(--border)", background: "var(--surface)" }}
            role="tablist"
            aria-label="Portal mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "signin"}
              onClick={() => setTab("signin")}
              className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all"
              style={{
                background: tab === "signin" ? "var(--accent)" : "transparent",
                color: tab === "signin" ? "#ffffff" : "var(--muted)",
                boxShadow: tab === "signin" ? "0 1px 3px rgba(0, 82, 255, 0.25)" : "none",
                border: "none",
              }}
            >
              Member sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "create"}
              onClick={() => setTab("create")}
              className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all"
              style={{
                background: tab === "create" ? "var(--accent)" : "transparent",
                color: tab === "create" ? "#ffffff" : "var(--muted)",
                boxShadow: tab === "create" ? "0 1px 3px rgba(0, 82, 255, 0.25)" : "none",
                border: "none",
              }}
            >
              Create new project
            </button>
          </div>

          {tab === "signin" ? (
            <MemberLoginCard prefillProjectCode={selectedProjectCode} />
          ) : (
            <form onSubmit={handleCreateProject} className="studio-panel p-5 sm:p-6 space-y-6 animate-studio-enter">
              <div>
                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--ink)]">
                  Create a sprint project
                </h2>
                <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
                  Set up your project manager credentials and every member&apos;s ID and password.
                </p>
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
                    Save &amp; share your Project Code and Member IDs
                  </p>
                  <p className="text-xs sm:text-sm mt-0.5" style={{ color: "var(--accent-ink)" }}>
                    Every member must remember the Project Code and their own Member ID to log in later.
                  </p>
                </div>
              </div>

              {createError && (
                <div
                  role="alert"
                  className="text-sm font-medium px-3.5 py-2.5 rounded-xl border"
                  style={{
                    color: "var(--warn)",
                    background: "var(--warn-bg)",
                    borderColor: "var(--warn-border)",
                  }}
                >
                  {createError}
                </div>
              )}

              <div className="space-y-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Project Details
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="field-label" htmlFor="proj-name">
                      Project name
                    </label>
                    <input
                      id="proj-name"
                      className="field-input"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      placeholder="e.g. CSE470 Group 4"
                      required
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="proj-code">
                      Project code (optional)
                    </label>
                    <input
                      id="proj-code"
                      className="field-input font-mono-tabular"
                      value={projectCode}
                      onChange={(e) => setProjectCode(e.target.value)}
                      placeholder="Auto-generated if blank"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="field-label" htmlFor="proj-desc">
                      Description (optional)
                    </label>
                    <input
                      id="proj-desc"
                      className="field-input"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Course or product summary"
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="proj-tz">
                      Project timezone
                    </label>
                    <select
                      id="proj-tz"
                      className="field-input"
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                    >
                      {TIMEZONE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div
                className="pt-5 space-y-3"
                style={{ borderTop: "1px solid var(--border)" }}
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Sprint Schedule
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="field-label" htmlFor="sprint-count">
                      Initial sprints
                    </label>
                    <input
                      id="sprint-count"
                      type="number"
                      min={1}
                      max={12}
                      className="field-input font-mono-tabular"
                      value={sprintCount}
                      onChange={(e) => setSprintCount(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="sprint-one-title">
                      First sprint title
                    </label>
                    <input
                      id="sprint-one-title"
                      className="field-input"
                      value={firstSprintTitle}
                      onChange={(e) => setFirstSprintTitle(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="sprint-one-deadline">
                      Sprint 1 deadline ({getTimeZoneShortOffset(timezone)})
                    </label>
                    <input
                      id="sprint-one-deadline"
                      type="datetime-local"
                      className="field-input font-mono-tabular"
                      value={firstSprintDeadlineGmt6}
                      onChange={(e) => setFirstSprintDeadlineGmt6(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="pt-5 space-y-3" style={{ borderTop: "1px solid var(--border)" }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Project manager credentials
                  </h3>
                  <span className="text-xs" style={{ color: "var(--muted)" }}>
                    Controls presentation order &amp; link privacy
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    className="field-input"
                    value={mgrName}
                    onChange={(e) => setMgrName(e.target.value)}
                    placeholder="Manager name"
                    required
                  />
                  <input
                    className="field-input font-mono-tabular"
                    value={mgrCode}
                    onChange={(e) => setMgrCode(e.target.value)}
                    placeholder="Manager ID (e.g. 21201001)"
                    required
                  />
                  <input
                    type="password"
                    className="field-input"
                    value={mgrPass}
                    onChange={(e) => setMgrPass(e.target.value)}
                    placeholder="Password"
                    required
                  />
                </div>
              </div>

              <div className="pt-5 space-y-3" style={{ borderTop: "1px solid var(--border)" }}>
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Project members &amp; faculty
                  </h3>
                  <button
                    type="button"
                    onClick={addMemberRow}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    + Add member
                  </button>
                </div>

                <div className="space-y-2.5">
                  {members.map((m, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto_auto] gap-2 items-center p-2.5 sm:p-0 rounded-xl sm:rounded-none bg-[var(--surface-elevated)] sm:bg-transparent border sm:border-0 border-[var(--border)]"
                    >
                      <input
                        className="field-input"
                        value={m.displayName}
                        onChange={(e) => updateMember(idx, "displayName", e.target.value)}
                        placeholder={`Member ${idx + 1} name`}
                      />
                      <input
                        className="field-input font-mono-tabular"
                        value={m.memberCode}
                        onChange={(e) => updateMember(idx, "memberCode", e.target.value)}
                        placeholder="Member ID"
                      />
                      <input
                        type="password"
                        className="field-input"
                        value={m.password}
                        onChange={(e) => updateMember(idx, "password", e.target.value)}
                        placeholder="Password"
                      />
                      <select
                        aria-label={`Member ${idx + 1} role`}
                        className="field-input w-full sm:w-auto text-xs"
                        value={m.role}
                        onChange={(e) => updateMember(idx, "role", e.target.value)}
                      >
                        <option value="member">Member</option>
                        <option value="faculty">Faculty</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => removeMemberRow(idx)}
                        className="btn-secondary text-xs px-3 py-2 shrink-0"
                        title="Remove member row"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="pt-5 space-y-3"
                style={{ borderTop: "1px solid var(--border)" }}
              >
                <label
                  htmlFor="confirm-codes"
                  className="flex items-start gap-3 p-3.5 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border)] cursor-pointer hover:border-[var(--border-strong)] transition-colors"
                >
                  <input
                    id="confirm-codes"
                    type="checkbox"
                    checked={hasConfirmedCodes}
                    onChange={(e) => setHasConfirmedCodes(e.target.checked)}
                    className="mt-0.5 shrink-0 accent-[var(--accent)]"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[var(--ink)]">
                      Save your Project Code &amp; Member IDs
                    </p>
                    <p className="text-xs mt-0.5" style={{ color: "var(--muted)" }}>
                      Once created, every member needs the Project Code, their Member ID, and
                      password to sign in. There is no self-service password reset — lost codes
                      must be recovered through the project manager. Make sure they&apos;re saved
                      before continuing.
                    </p>
                  </div>
                </label>
              </div>

              <button
                type="submit"
                disabled={creating || !hasConfirmedCodes}
                className="btn-primary w-full sm:w-auto px-6 py-2.5"
              >
                {creating ? "Creating project..." : "Create project"}
              </button>
            </form>
          )}
        </div>

        <aside className="lg:col-span-4 space-y-4">
          {projects.length > 0 && (
            <div className="hairline-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--ink)]">Projects directory</h2>
                <span className="font-mono-tabular text-xs px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] text-[var(--muted)] border border-[var(--border)]">
                  {projects.length}
                </span>
              </div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Click any project to prefill its Project Code for sign-in.
              </p>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {projects.map((p) => {
                  const isSelected = selectedProjectCode === p.code && tab === "signin";
                  const initials = (p.name || p.code)
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || "")
                    .join("");
                  return (
                    <button
                      key={p.code}
                      type="button"
                      onClick={() => {
                        setSelectedProjectCode(p.code);
                        setTab("signin");
                      }}
                      className="w-full text-left p-2.5 rounded-xl border transition-all flex items-center gap-3 cursor-pointer"
                      style={{
                        background: isSelected ? "var(--accent-soft)" : "var(--surface-elevated)",
                        borderColor: isSelected ? "var(--accent-border)" : "var(--border)",
                      }}
                    >
                      <span
                        className="avatar-chip text-xs"
                        style={
                          isSelected
                            ? { background: "var(--accent)", color: "#ffffff", borderColor: "var(--accent)" }
                            : undefined
                        }
                      >
                        {initials || "OG"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-[var(--ink)] truncate">
                            {p.name}
                          </span>
                          {p.isArchived && (
                            <span
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0"
                              style={{
                                background: "var(--amber-bg)",
                                borderColor: "var(--amber-border)",
                                color: "var(--amber)",
                              }}
                            >
                              Archived
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-mono-tabular mt-0.5" style={{ color: "var(--muted)" }}>
                          <span className="truncate">{p.code}</span>
                          <span>·</span>
                          <span>{p.sprintCount} sprints</span>
                          <span>·</span>
                          <span>{p.submissionCount} clips</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleOpenWatch} className="hairline-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <div
                className="w-7 h-7 rounded-lg text-white flex items-center justify-center shrink-0"
                style={{ background: "var(--accent)" }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <polygon points="6 4 20 12 6 20 6 4" />
                </svg>
              </div>
              <h2 className="text-base font-bold text-[var(--ink)]">Watch a presentation</h2>
            </div>
            <p className="text-sm" style={{ color: "var(--muted)" }}>
              Paste a sprint watch link or 11-character ID to play all team videos in order.
            </p>
            <input
              className="field-input font-mono-tabular"
              value={watchInput}
              onChange={(e) => setWatchInput(e.target.value)}
              placeholder="/watch/xxxxxxxxxxx or ID"
            />
            <button type="submit" className="btn-secondary w-full">
              Open player
            </button>
          </form>

          <div className="hairline-card p-5 space-y-3 text-sm" style={{ color: "var(--muted)" }}>
            <h3 className="text-sm font-bold text-[var(--ink)]">How OG_Submission works</h3>
            <ol className="space-y-2.5 text-xs sm:text-sm">
              {[
                "Project manager creates the project with member & faculty IDs and passwords.",
                "Each member logs in and uploads their sprint video (timestamped in the project timezone).",
                "Manager sets the presentation serial and Public/Private link status.",
                "One unified link plays every member's video back to back.",
              ].map((stepText, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span
                    className="w-5 h-5 rounded-full text-[11px] font-bold font-mono-tabular flex items-center justify-center shrink-0 mt-0.5"
                    style={{
                      background: "var(--accent-soft)",
                      color: "var(--accent)",
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span>{stepText}</span>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </section>
    </div>
  );
}
