"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { SessionPayload } from "@/lib/auth";
import type { ProjectListItem } from "@/lib/project-queries";
import { DEFAULT_TIMEZONE, TIMEZONE_OPTIONS, getTimeZoneShortOffset } from "@/lib/time";
import MemberLoginCard from "./MemberLoginCard";
import DesktopSelect from "./DesktopSelect";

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

  // Collapsible window states (Desktop 90)
  const [portalOpen, setPortalOpen] = useState(true);
  const [dirOpen, setDirOpen] = useState(true);
  const [watchOpen, setWatchOpen] = useState(true);
  const [guideOpen, setGuideOpen] = useState(true);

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
    <div className="max-w-[1180px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Desktop Intro */}
      <section className="max-w-[74ch] space-y-3">
        <h1 className="font-display-90 text-3xl sm:text-5xl font-bold text-[var(--text)] leading-[1.08]">
          Sprint video submissions with timing transparency
        </h1>

        <p className="text-base sm:text-[17px] leading-relaxed max-w-[62ch] text-[var(--text)]">
          Create a project, give each member and faculty reviewer a login, collect sprint videos via R2,
          YouTube, or Drive with exact timestamp logs, and share one sequential watch link.
        </p>

        {session && (
          <div className="pt-1">
            <Link
              href={`/project/${session.projectCode}`}
              className="btn-primary no-underline px-5 py-2"
            >
              Open active project ({session.projectCode})
            </Link>
          </div>
        )}
      </section>

      {/* Main Desktop Windows Grid */}
      <section
        className={`grid grid-cols-1 lg:grid-cols-12 gap-6 ${
          tab === "signin" && portalOpen && (watchOpen || guideOpen)
            ? "lg:items-stretch"
            : "lg:items-start"
        }`}
      >
        {/* Left Main Program Window */}
        <div className={tab === "create" ? "lg:col-span-12" : "lg:col-span-7 flex flex-col"}>
          <div className={`win-window ${tab === "signin" ? "flex-1 flex flex-col" : ""}`}>
            <div className={`win-titlebar ${!portalOpen ? "win-titlebar-inactive" : ""}`}>
              <span>
                {tab === "signin" ? "Project Sign In" : "New Sprint Project Setup"}
              </span>
              <button
                type="button"
                onClick={() => setPortalOpen((v) => !v)}
                className="win-chrome-btn"
                aria-label={portalOpen ? "Collapse portal window" : "Expand portal window"}
                title={portalOpen ? "Minimize" : "Restore"}
              >
                {portalOpen ? "_" : "+"}
              </button>
            </div>

            {portalOpen && (
              <div className="p-3 sm:p-4 space-y-3">
                {/* Classic 90s Folder Tabs */}
                <div
                  className="flex items-end gap-1 border-b border-[var(--control-border)]"
                  role="tablist"
                  aria-label="Portal mode"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "signin"}
                    onClick={() => setTab("signin")}
                    className="px-4 py-2 text-sm font-bold cursor-pointer border border-b-0"
                    style={
                      tab === "signin"
                        ? {
                            background: "var(--surface-well)",
                            color: "var(--accent)",
                            borderColor: "var(--control-border)",
                            boxShadow: "inset 1px 1px #ffffff",
                            marginBottom: "-1px",
                            paddingBottom: "9px",
                          }
                        : {
                            background: "var(--surface)",
                            color: "var(--muted)",
                            borderColor: "var(--border)",
                            boxShadow: "inset -1px 0 #555555, inset 1px 1px #ffffff",
                          }
                    }
                  >
                    Member sign in
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "create"}
                    onClick={() => setTab("create")}
                    className="px-4 py-2 text-sm font-bold cursor-pointer border border-b-0"
                    style={
                      tab === "create"
                        ? {
                            background: "var(--surface-well)",
                            color: "var(--accent)",
                            borderColor: "var(--control-border)",
                            boxShadow: "inset 1px 1px #ffffff",
                            marginBottom: "-1px",
                            paddingBottom: "9px",
                          }
                        : {
                            background: "var(--surface)",
                            color: "var(--muted)",
                            borderColor: "var(--border)",
                            boxShadow: "inset -1px 0 #555555, inset 1px 1px #ffffff",
                          }
                    }
                  >
                    Create new project
                  </button>
                </div>

                <div className="pt-1">
                  {tab === "signin" ? (
                    <MemberLoginCard prefillProjectCode={selectedProjectCode} embedded />
                  ) : (
                    <form onSubmit={handleCreateProject} className="space-y-5">
                      <div>
                        <h2 className="text-lg font-bold text-[var(--text)]">
                          Create a sprint project
                        </h2>
                        <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
                          Set up your project manager credentials and every member&apos;s ID and password.
                        </p>
                      </div>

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
                            Save and share your Project Code and Member IDs
                          </p>
                          <p className="text-xs sm:text-sm mt-0.5" style={{ color: "var(--muted)" }}>
                            Every member must remember the Project Code and their own Member ID to log in later.
                          </p>
                        </div>
                      </div>

                      {createError && (
                        <div
                          role="alert"
                          className="text-sm font-bold px-3.5 py-2.5 border"
                          style={{
                            color: "var(--warn)",
                            background: "var(--warn-bg)",
                            borderColor: "var(--warn-border)",
                          }}
                        >
                          {createError}
                        </div>
                      )}

                      <fieldset className="win-groupbox space-y-3">
                        <legend className="text-xs font-bold px-1.5 text-[var(--text)]">
                          Project details
                        </legend>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                            <DesktopSelect
                              id="proj-tz"
                              ariaLabel="Project timezone"
                              className="w-full"
                              buttonClassName="text-sm"
                              value={timezone}
                              options={TIMEZONE_OPTIONS}
                              onChange={setTimezone}
                            />
                          </div>
                        </div>
                      </fieldset>

                      <fieldset className="win-groupbox space-y-3">
                        <legend className="text-xs font-bold px-1.5 text-[var(--text)]">
                          Sprint schedule
                        </legend>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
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
                      </fieldset>

                      <fieldset className="win-groupbox space-y-3">
                        <legend className="text-xs font-bold px-1.5 text-[var(--text)]">
                          Project manager credentials
                        </legend>
                        <p className="text-xs" style={{ color: "var(--muted)" }}>
                          Controls presentation order and link privacy
                        </p>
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
                      </fieldset>

                      <fieldset className="win-groupbox space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[var(--text)]">
                            Project members &amp; faculty
                          </span>
                          <button
                            type="button"
                            onClick={addMemberRow}
                            className="btn-secondary text-xs py-1 px-3"
                          >
                            + Add member
                          </button>
                        </div>

                        <div className="space-y-2">
                          {members.map((m, idx) => (
                            <div
                              key={idx}
                              className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto_auto] gap-2 items-center p-2 sm:p-0 border sm:border-0 border-[var(--border)] bg-[var(--surface-subtle)] sm:bg-transparent"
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
                              <DesktopSelect
                                ariaLabel={`Member ${idx + 1} role`}
                                className="w-full sm:w-28"
                                buttonClassName="text-xs"
                                value={m.role}
                                options={[
                                  { value: "member", label: "Member" },
                                  { value: "faculty", label: "Faculty" },
                                ]}
                                onChange={(val) => updateMember(idx, "role", val)}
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
                      </fieldset>

                      <label
                        htmlFor="confirm-codes"
                        className="flex items-start gap-3 p-3 win-well cursor-pointer"
                      >
                        <input
                          id="confirm-codes"
                          type="checkbox"
                          checked={hasConfirmedCodes}
                          onChange={(e) => setHasConfirmedCodes(e.target.checked)}
                          className="mt-0.5 shrink-0 accent-[#000080]"
                        />
                        <div>
                          <p className="text-sm font-bold text-[var(--text)]">
                            Save your Project Code &amp; Member IDs
                          </p>
                          <p className="text-xs mt-0.5" style={{ color: "var(--muted)" }}>
                            Every member needs the Project Code, their Member ID, and password to sign in.
                            There is no self-service password reset; lost codes must be recovered through
                            the project manager.
                          </p>
                        </div>
                      </label>

                      <button
                        type="submit"
                        disabled={creating || !hasConfirmedCodes}
                        className="btn-primary w-full sm:w-auto px-6 py-2"
                      >
                        {creating ? "Creating project..." : "Create project"}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Side / Secondary Desktop Utility Windows */}
        <aside className="contents">
          {projects.length > 0 && (
            <div className="win-window lg:col-span-12 order-last">
              <div className={`win-titlebar ${!dirOpen ? "win-titlebar-inactive" : ""}`}>
                <span>Projects Directory ({projects.length})</span>
                <button
                  type="button"
                  onClick={() => setDirOpen((v) => !v)}
                  className="win-chrome-btn"
                  aria-label={dirOpen ? "Collapse directory window" : "Expand directory window"}
                >
                  {dirOpen ? "_" : "+"}
                </button>
              </div>
              {dirOpen && (
                <div className="p-3.5 space-y-2.5">
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    Click a project to fill its Project Code for sign-in.
                  </p>
                  <div className="win-well p-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto">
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
                            setPortalOpen(true);
                          }}
                          className="w-full text-left p-2 flex items-center gap-2.5 cursor-pointer border-0"
                          style={{
                            background: isSelected ? "var(--accent)" : "transparent",
                            color: isSelected ? "var(--on-accent)" : "var(--text)",
                          }}
                        >
                          <span
                            className="w-7 h-7 flex items-center justify-center text-[11px] font-bold shrink-0 border"
                            style={
                              isSelected
                                ? {
                                    background: "var(--surface)",
                                    color: "var(--text)",
                                    borderColor: "var(--control-border)",
                                  }
                                : {
                                    background: "var(--accent)",
                                    color: "var(--on-accent)",
                                    borderColor: "var(--control-border)",
                                  }
                            }
                          >
                            {initials || "OG"}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold truncate">{p.name}</span>
                              {p.isArchived && (
                                <span
                                  className="text-[10px] font-bold px-1 py-0.5 border shrink-0"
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
                            <div
                              className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono-tabular"
                              style={{
                                color: isSelected ? "#e5e7eb" : "var(--muted)",
                              }}
                            >
                              <span className="truncate">{p.code}</span>
                              <span>{p.sprintCount} sprints</span>
                              <span>{p.submissionCount} clips</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div
            className={
              tab === "create"
                ? `lg:col-span-12 grid grid-cols-1 md:grid-cols-2 gap-6 ${
                    watchOpen && guideOpen ? "md:items-stretch" : "md:items-start"
                  }`
                : "lg:col-span-5 flex flex-col gap-5"
            }
          >
            <div
              className={`win-window ${
                tab === "create" || (tab === "signin" && watchOpen && !guideOpen)
                  ? "flex flex-col"
                  : ""
              }`}
            >
              <div className={`win-titlebar ${!watchOpen ? "win-titlebar-inactive" : ""}`}>
                <span>Watch Player Launcher</span>
                <button
                  type="button"
                  onClick={() => setWatchOpen((v) => !v)}
                  className="win-chrome-btn"
                  aria-label={watchOpen ? "Collapse watch launcher" : "Expand watch launcher"}
                >
                  {watchOpen ? "_" : "+"}
                </button>
              </div>
              {watchOpen && (
                <form onSubmit={handleOpenWatch} className="p-3.5 space-y-3 flex-1 flex flex-col">
                  <p className="text-sm" style={{ color: "var(--muted)" }}>
                    Paste a sprint watch link or 11-character ID to play team videos in order.
                  </p>
                  <input
                    className="field-input font-mono-tabular"
                    value={watchInput}
                    onChange={(e) => setWatchInput(e.target.value)}
                    placeholder="/watch/xxxxxxxxxxx or ID"
                  />
                  <button type="submit" className="btn-secondary w-full mt-auto">
                    Open player
                  </button>
                </form>
              )}
            </div>

            <div className={`win-window ${guideOpen ? "flex-1 flex flex-col" : ""}`}>
              <div className={`win-titlebar ${!guideOpen ? "win-titlebar-inactive" : ""}`}>
                <span>How OG_Submission Works</span>
                <button
                  type="button"
                  onClick={() => setGuideOpen((v) => !v)}
                  className="win-chrome-btn"
                  aria-label={guideOpen ? "Collapse guide window" : "Expand guide window"}
                >
                  {guideOpen ? "_" : "+"}
                </button>
              </div>
              {guideOpen && (
                <div className="p-3.5 flex-1 flex flex-col">
                  <ol className="win-well p-3 space-y-2.5 text-xs sm:text-sm flex-1">
                    {[
                      "Project manager creates the project with member & faculty IDs and passwords.",
                      "Each member logs in and uploads their sprint video (timestamped in the project timezone).",
                      "Manager sets the presentation serial and Public/Private link status.",
                      "One watch link plays every member's video back to back.",
                    ].map((stepText, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span
                          className="w-5 h-5 text-[11px] font-bold font-mono-tabular flex items-center justify-center shrink-0 mt-0.5 border"
                          style={{
                            background: "var(--surface)",
                            borderColor: "var(--control-border)",
                            color: "var(--text)",
                          }}
                        >
                          {idx + 1}
                        </span>
                        <span className="text-[var(--text)]">{stepText}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </div>
        </aside>
      </section>
    </div>
  );
}
