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
    { memberCode: "", displayName: "", password: "" },
    { memberCode: "", displayName: "", password: "" },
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
    setMembers((prev) => [...prev, { memberCode: "", displayName: "", password: "" }]);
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
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-10 space-y-10">
      <section className="max-w-[68ch] space-y-3">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A] leading-tight">
          Sprint video submissions with full timing transparency
        </h1>
        <p className="text-base leading-relaxed" style={{ color: "var(--muted)" }}>
          Create a project, assign each member an ID and password, collect individual sprint videos
          with exact timestamp logs in your project&apos;s timezone, arrange presentation order, and
          share a single sequential watch link.
        </p>

        {session && (
          <div className="pt-2">
            <Link
              href={`/project/${session.projectCode}`}
              className="btn-primary inline-block no-underline"
            >
              Open active project ({session.projectCode})
            </Link>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-4">
          <div
            className="inline-flex p-1 rounded-lg border"
            style={{ borderColor: "var(--border)", background: "var(--surface)" }}
          >
            <button
              type="button"
              onClick={() => setTab("signin")}
              className="px-4 py-1.5 rounded-md text-sm font-medium cursor-pointer transition-colors"
              style={{
                background: tab === "signin" ? "var(--accent)" : "transparent",
                color: tab === "signin" ? "#ffffff" : "var(--muted)",
                border: "none",
              }}
            >
              Member sign in
            </button>
            <button
              type="button"
              onClick={() => setTab("create")}
              className="px-4 py-1.5 rounded-md text-sm font-medium cursor-pointer transition-colors"
              style={{
                background: tab === "create" ? "var(--accent)" : "transparent",
                color: tab === "create" ? "#ffffff" : "var(--muted)",
                border: "none",
              }}
            >
              Create new project
            </button>
          </div>

          {tab === "signin" ? (
            <MemberLoginCard prefillProjectCode={selectedProjectCode} />
          ) : (
            <form onSubmit={handleCreateProject} className="hairline-card p-6 space-y-6">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">
                  Create a sprint project
                </h2>
                <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
                  Set up your project manager credentials and every member&apos;s ID and password.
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
                  Save &amp; share your Project Code and Member IDs
                </p>
                <p className="text-xs sm:text-sm mt-0.5" style={{ color: "#1e3a8a" }}>
                  Every member must remember the Project Code and their own Member ID to log in later.
                </p>
              </div>

              {createError && (
                <div
                  className="text-sm px-3 py-2 rounded-md border"
                  style={{
                    color: "var(--warn)",
                    background: "var(--warn-bg)",
                    borderColor: "#fecaca",
                  }}
                >
                  {createError}
                </div>
              )}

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

              <div
                className="pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4"
                style={{ borderTop: "1px solid var(--border)" }}
              >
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

              <div className="pt-4 space-y-3" style={{ borderTop: "1px solid var(--border)" }}>
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#0F172A]">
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
                    className="field-input"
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

              <div className="pt-4 space-y-3" style={{ borderTop: "1px solid var(--border)" }}>
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#0F172A]">Project members</h3>
                  <button
                    type="button"
                    onClick={addMemberRow}
                    className="btn-secondary text-xs py-1 px-2.5"
                  >
                    + Add member
                  </button>
                </div>

                <div className="space-y-2.5">
                  {members.map((m, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-center"
                    >
                      <input
                        className="field-input"
                        value={m.displayName}
                        onChange={(e) => updateMember(idx, "displayName", e.target.value)}
                        placeholder={`Member ${idx + 1} name`}
                      />
                      <input
                        className="field-input"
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
                className="pt-4 space-y-3"
                style={{ borderTop: "1px solid var(--border)" }}
              >
                <div className="flex items-start gap-3">
                  <input
                    id="confirm-codes"
                    type="checkbox"
                    checked={hasConfirmedCodes}
                    onChange={(e) => setHasConfirmedCodes(e.target.checked)}
                    className="mt-0.5 shrink-0"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#0F172A]">
                      Save your Project Code &amp; Member IDs
                    </p>
                    <p className="text-xs" style={{ color: "var(--muted)" }}>
                      Once created, every member needs the Project Code, their Member ID, and
                      password to sign in. There is no self-service password reset — lost codes
                      must be recovered through the project manager. Make sure they&apos;re saved
                      before continuing.
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={creating || !hasConfirmedCodes}
                className="btn-primary"
              >
                {creating ? "Creating project..." : "Create project"}
              </button>
            </form>
          )}
        </div>

        <aside className="lg:col-span-4 space-y-4">
          {session && projects.length > 0 && (
            <div className="hairline-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#0F172A]">Projects</h2>
                <span className="text-xs" style={{ color: "var(--muted)" }}>
                  Click to sign in
                </span>
              </div>
              <ul className="divide-y text-sm" style={{ borderColor: "var(--border)" }}>
                {projects.map((p) => (
                  <li key={p.code} className="py-2 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProjectCode(p.code);
                        setTab("signin");
                      }}
                      className="w-full text-left flex items-center justify-between gap-2 bg-transparent border-0 p-0 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#0F172A] truncate">{p.name}</div>
                        <div
                          className="text-xs font-mono-tabular truncate"
                          style={{ color: "var(--muted)" }}
                        >
                          {p.code}
                        </div>
                      </div>
                      <span
                        className="text-xs font-mono-tabular shrink-0"
                        style={{ color: "var(--muted)" }}
                      >
                        {p.submissionCount} video{p.submissionCount === 1 ? "" : "s"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <form onSubmit={handleOpenWatch} className="hairline-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-[#0F172A]">Watch a presentation</h2>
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

          <div className="hairline-card p-5 space-y-2.5 text-sm" style={{ color: "var(--muted)" }}>
            <h3 className="text-sm font-semibold text-[#0F172A]">How OG_Submission works</h3>
            <ol className="list-decimal pl-4 space-y-1.5">
              <li>Project manager creates the project with member IDs and passwords.</li>
              <li>Each member logs in and uploads their own sprint video (timestamped in the project&apos;s timezone).</li>
              <li>Manager sets the presentation serial and Public/Private link status.</li>
              <li>One YouTube-style link plays every member&apos;s video back to back.</li>
            </ol>
          </div>
        </aside>
      </section>
    </div>
  );
}
