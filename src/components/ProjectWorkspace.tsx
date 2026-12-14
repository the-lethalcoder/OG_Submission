"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SessionPayload } from "@/lib/auth";
import type {
  MemberSummary,
  SprintWorkspaceData,
  SubmissionItem,
  SubmissionLogEntry,
} from "@/lib/project-queries";
import {
  DEFAULT_TIMEZONE,
  TIMEZONE_OPTIONS,
  formatBytes,
  formatDuration,
  isoToZonedLocalInput,
} from "@/lib/time";
import { parseDurationInput, type SubmissionSourceType } from "@/lib/video-links";

interface WorkspaceProps {
  initialWorkspace: {
    project: {
      id: string;
      code: string;
      name: string;
      description: string;
      timezone: string;
      timezoneOffset: string;
      isArchived: boolean;
      createdAt: string;
      createdAtGmt6: string;
    };
    members: MemberSummary[];
    sprints: SprintWorkspaceData[];
    logs: SubmissionLogEntry[];
    storage: {
      usedBytes: number;
      maxBytes: number;
    };
  };
  currentUser: SessionPayload;
}

function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    const url = URL.createObjectURL(file);
    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) ? video.duration : null;
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    video.src = url;
  });
}

function putBlobWithProgress(
  url: string,
  body: Blob,
  contentType: string | null,
  onLoaded: (loadedBytes: number) => void
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    if (contentType) {
      xhr.setRequestHeader("Content-Type", contentType);
    }
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        onLoaded(evt.loaded);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onLoaded(body.size);
        resolve(xhr.getResponseHeader("ETag"));
      } else {
        reject(new Error(`R2 S3 upload failed with status ${xhr.status}. Check R2 bucket CORS.`));
      }
    };
    xhr.onerror = () => {
      reject(
        new Error(
          "Could not upload to R2 S3 API directly. Ensure Cloudflare R2 CORS allows PUT and exposes ETag."
        )
      );
    };
    xhr.send(body);
  });
}

async function uploadMultipartToR2(params: {
  file: File;
  r2Key: string;
  uploadId: string;
  partSize: number;
  partUrls: string[];
  onProgress: (pct: number) => void;
}): Promise<void> {
  const { file, r2Key, uploadId, partSize, partUrls, onProgress } = params;
  const loadedPerPart = new Array<number>(partUrls.length).fill(0);
  const completedParts = new Array<{ PartNumber: number; ETag: string }>(partUrls.length);

  const reportProgress = () => {
    const totalLoaded = loadedPerPart.reduce((acc, val) => acc + val, 0);
    onProgress(Math.min(99, Math.round((totalLoaded / file.size) * 100)));
  };

  let nextIdx = 0;
  const concurrency = Math.min(3, partUrls.length);

  async function uploadWorker() {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= partUrls.length) return;

      const start = idx * partSize;
      const end = Math.min(file.size, start + partSize);
      const chunk = file.slice(start, end);

      let etag: string | null = null;
      let lastErr: unknown = null;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          etag = await putBlobWithProgress(partUrls[idx], chunk, null, (loaded) => {
            loadedPerPart[idx] = loaded;
            reportProgress();
          });
          break;
        } catch (err) {
          lastErr = err;
          loadedPerPart[idx] = 0;
        }
      }

      if (!etag) {
        throw (
          lastErr instanceof Error
            ? lastErr
            : new Error(
                `Part ${idx + 1} failed or missing ETag header. Ensure R2 CORS ExposeHeaders includes "ETag".`
              )
        );
      }

      completedParts[idx] = {
        PartNumber: idx + 1,
        ETag: etag,
      };
    }
  }

  try {
    await Promise.all(Array.from({ length: concurrency }, () => uploadWorker()));

    const completeRes = await fetch("/api/uploads/multipart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "complete",
        r2Key,
        uploadId,
        parts: completedParts,
      }),
    });
    const completeData = await completeRes.json();
    if (!completeRes.ok) {
      throw new Error(completeData.error || "Failed to finalize multipart upload.");
    }
    onProgress(100);
  } catch (err) {
    fetch("/api/uploads/multipart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "abort", r2Key, uploadId }),
    }).catch(() => {});
    throw err;
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDeadlineCountdown(deadlineIso: string | null, nowMs: number): {
  label: string;
  tone: "ok" | "amber" | "warn" | "none";
} | null {
  if (!deadlineIso) return null;
  const targetMs = new Date(deadlineIso).getTime();
  if (!Number.isFinite(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  const absMins = Math.floor(Math.abs(diffMs) / 60000);
  const days = Math.floor(absMins / (60 * 24));
  const hours = Math.floor((absMins % (60 * 24)) / 60);
  const mins = absMins % 60;
  const compact =
    days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  if (diffMs <= 0) {
    return { label: `Past due by ${compact}`, tone: "warn" };
  }
  if (diffMs <= 12 * 3600 * 1000) {
    return { label: `Due in ${compact}`, tone: "amber" };
  }
  return { label: `Due in ${compact}`, tone: "ok" };
}

export default function ProjectWorkspace({ initialWorkspace, currentUser }: WorkspaceProps) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState(initialWorkspace);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedSprintId, setSelectedSprintId] = useState(() => {
    const withSubs = [...initialWorkspace.sprints]
      .reverse()
      .find((s) => s.submissions.length > 0);
    return withSubs?.id ?? initialWorkspace.sprints[0]?.id ?? "";
  });

  useEffect(() => {
    const storageKey = `og_sub_sprint_${initialWorkspace.project.code}`;
    const saved = window.sessionStorage.getItem(storageKey);
    if (saved && initialWorkspace.sprints.some((s) => s.id === saved)) {
      setSelectedSprintId(saved);
    }
  }, [initialWorkspace.project.code, initialWorkspace.sprints]);

  function handleSelectSprint(sprintId: string) {
    setSelectedSprintId(sprintId);
    window.sessionStorage.setItem(`og_sub_sprint_${workspace.project.code}`, sprintId);
  }

  // Sync with server refreshes only when initialWorkspace prop actually updates
  useEffect(() => {
    setWorkspace(initialWorkspace);
    setSelectedSprintId((prev) => {
      if (initialWorkspace.sprints.some((s) => s.id === prev)) return prev;
      return initialWorkspace.sprints[0]?.id ?? "";
    });
  }, [initialWorkspace]);

  const activeSprint =
    workspace.sprints.find((s) => s.id === selectedSprintId) ?? workspace.sprints[0];

  const isManager = currentUser.role === "manager";
  const isFaculty = currentUser.role === "faculty";
  const presentingMemberCount = workspace.members.filter((m) => m.role !== "faculty").length;

  // Serial ordering state
  const [orderedSubs, setOrderedSubs] = useState<SubmissionItem[]>([]);
  const [orderDirty, setOrderDirty] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);

  useEffect(() => {
    if (activeSprint) {
      setOrderedSubs(activeSprint.submissions);
      setOrderDirty(false);
    }
  }, [activeSprint]);

  // Upload state
  const [sourceType, setSourceType] = useState<SubmissionSourceType>(
    initialWorkspace.sprints[0]?.allowedSources[0] ?? "r2"
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [externalUrl, setExternalUrl] = useState("");
  const [externalTitle, setExternalTitle] = useState("");
  const [externalDuration, setExternalDuration] = useState("");
  const [note, setNote] = useState("");
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadMsg, setUploadMsg] = useState("");
  const [uploadErr, setUploadErr] = useState("");
  const [uploading, setUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [deletingSubId, setDeletingSubId] = useState<string | null>(null);
  const [updatingSprintRules, setUpdatingSprintRules] = useState(false);
  const [deletingSprint, setDeletingSprint] = useState(false);
  const [sprintErr, setSprintErr] = useState("");

  useEffect(() => {
    if (activeSprint && !activeSprint.allowedSources.includes(sourceType)) {
      setSourceType(activeSprint.allowedSources[0] ?? "r2");
    }
  }, [activeSprint, sourceType]);

  // Share link copy state
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [togglingVis, setTogglingVis] = useState(false);

  // Deadline edit state (PM)
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [deadlineInput, setDeadlineInput] = useState("");
  const [savingDeadline, setSavingDeadline] = useState(false);

  // Add sprint state (PM)
  const [showAddSprint, setShowAddSprint] = useState(false);
  const [newSprintTitle, setNewSprintTitle] = useState("");
  const [newSprintDeadline, setNewSprintDeadline] = useState("");
  const [addingSprint, setAddingSprint] = useState(false);

  // Add member state (PM)
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberCode, setNewMemberCode] = useState("");
  const [newMemberPass, setNewMemberPass] = useState("");
  const [newMemberRole, setNewMemberRole] = useState<"member" | "faculty">("member");
  const [memberErr, setMemberErr] = useState("");
  const [addingMember, setAddingMember] = useState(false);

  // Faculty / reviewer feedback state
  const [reviewComment, setReviewComment] = useState("");
  const [savingReview, setSavingReview] = useState(false);
  const [reviewErr, setReviewErr] = useState("");

  // Change member password state
  const [editingPassMemberId, setEditingPassMemberId] = useState<string | null>(null);
  const [currentPassInput, setCurrentPassInput] = useState("");
  const [newPassInput, setNewPassInput] = useState("");
  const [passErr, setPassErr] = useState("");
  const [passSuccessMemberId, setPassSuccessMemberId] = useState<string | null>(null);
  const [savingPass, setSavingPass] = useState(false);

  // Delete project state (PM)
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [deleteErr, setDeleteErr] = useState("");
  const [updatingTz, setUpdatingTz] = useState(false);
  const [togglingArchive, setTogglingArchive] = useState(false);

  // Audit log pagination state
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(5);

  const tzLabel = workspace.project.timezoneOffset || "GMT+6";

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("og-timezone", { detail: workspace.project.timezone })
    );
    return () => {
      window.dispatchEvent(new CustomEvent("og-timezone", { detail: DEFAULT_TIMEZONE }));
    };
  }, [workspace.project.timezone]);

  async function refreshWorkspace() {
    const res = await fetch(`/api/projects/${workspace.project.code}?fresh=1`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setWorkspace(data.workspace);
    }
    router.refresh();
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    setIsDragOver(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    setIsDragOver(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith("video/")) {
      setSelectedFile(file);
      setUploadErr("");
    } else {
      setUploadErr("Please drop a video file (MP4, WebM, MOV, etc.).");
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSprint) return;
    if (sourceType === "r2" && !selectedFile) return;
    if ((sourceType === "youtube" || sourceType === "drive") && !externalUrl.trim()) return;

    // Client-side pre-validation: video type + remaining 5 GB quota
    if (sourceType === "r2" && selectedFile) {
      if (!selectedFile.type.startsWith("video/")) {
        setUploadErr("Please select a video file (MP4, WebM, MOV, etc.).");
        setUploading(false);
        return;
      }
      const remainingBytes =
        workspace.storage.maxBytes - workspace.storage.usedBytes;
      if (selectedFile.size > remainingBytes) {
        setUploadErr(
          `File too large: ${formatBytes(selectedFile.size)} exceeds remaining storage of ${formatBytes(remainingBytes)} (5 GB overall cap).`
        );
        setUploading(false);
        return;
      }
    }

    setUploadErr("");
    setUploadMsg("");
    setUploading(true);
    setUploadPct(sourceType === "r2" ? 0 : null);

    try {
      let payload: Record<string, unknown>;

      if (sourceType === "r2" && selectedFile) {
        const durationSeconds = await readVideoDuration(selectedFile);
        const contentType = selectedFile.type || "video/mp4";

        const presignRes = await fetch("/api/uploads/presign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sprintId: activeSprint.id,
            fileName: selectedFile.name,
            contentType,
            fileSizeBytes: selectedFile.size,
          }),
        });
        const presignData = await presignRes.json();
        if (!presignRes.ok) {
          throw new Error(presignData.error || "Could not prepare upload URL.");
        }

        if (presignData.mode === "multipart") {
          await uploadMultipartToR2({
            file: selectedFile,
            r2Key: presignData.r2Key,
            uploadId: presignData.uploadId,
            partSize: presignData.partSize,
            partUrls: presignData.partUrls,
            onProgress: setUploadPct,
          });
        } else {
          await putBlobWithProgress(presignData.uploadUrl, selectedFile, contentType, (loaded) => {
            setUploadPct(Math.round((loaded / selectedFile.size) * 100));
          });
        }

        payload = {
          sprintId: activeSprint.id,
          sourceType: "r2",
          r2Key: presignData.r2Key,
          fileName: selectedFile.name,
          contentType,
          fileSizeBytes: selectedFile.size,
          durationSeconds,
          note,
        };
      } else {
        payload = {
          sprintId: activeSprint.id,
          sourceType,
          externalUrl: externalUrl.trim(),
          fileName: externalTitle.trim() || undefined,
          durationSeconds: parseDurationInput(externalDuration),
          note,
        };
      }

      const saveRes = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok) {
        throw new Error(saveData.error || "Failed to save submission.");
      }

      setUploadMsg(
        `Submitted at ${saveData.submission.submittedAtGmt6} (${saveData.submission.action}).`
      );
      setSelectedFile(null);
      setExternalUrl("");
      setExternalTitle("");
      setExternalDuration("");
      setNote("");
      setUploadPct(null);
      await refreshWorkspace();
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : "Upload failed.");
      setUploadPct(null);
    } finally {
      setUploading(false);
    }
  }

  function moveSubmission(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= orderedSubs.length) return;
    const copy = [...orderedSubs];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    setOrderedSubs(copy);
    setOrderDirty(true);
  }

  async function savePresentationOrder() {
    if (!activeSprint || orderedSubs.length === 0) return;
    setSavingOrder(true);
    try {
      const res = await fetch(`/api/sprints/${activeSprint.id}/order`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderedSubmissionIds: orderedSubs.map((s) => s.id),
        }),
      });
      if (res.ok) {
        setOrderDirty(false);
        await refreshWorkspace();
      }
    } finally {
      setSavingOrder(false);
    }
  }

  function applyOptimisticSprintPatch(
    sprintId: string,
    patch: Partial<SprintWorkspaceData>
  ) {
    setWorkspace((prev) => ({
      ...prev,
      sprints: prev.sprints.map((s) => (s.id === sprintId ? { ...s, ...patch } : s)),
    }));
  }

  async function toggleVisibility() {
    if (!activeSprint || !isManager) return;
    const sprintId = activeSprint.id;
    const prevPublic = activeSprint.isPublic;
    const nextPublic = !prevPublic;
    setSprintErr("");
    setTogglingVis(true);
    applyOptimisticSprintPatch(sprintId, { isPublic: nextPublic });
    try {
      const res = await fetch(
        `/api/projects/${workspace.project.code}/sprints/${sprintId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isPublic: nextPublic }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        applyOptimisticSprintPatch(sprintId, { isPublic: prevPublic });
        setSprintErr(data.error || "Could not update sprint visibility.");
      }
    } catch {
      applyOptimisticSprintPatch(sprintId, { isPublic: prevPublic });
      setSprintErr("Network error updating sprint visibility.");
    } finally {
      setTogglingVis(false);
    }
  }

  async function handleSaveDeadline(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSprint || !isManager) return;
    setSprintErr("");
    setSavingDeadline(true);
    try {
      const res = await fetch(
        `/api/projects/${workspace.project.code}/sprints/${activeSprint.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deadlineGmt6: deadlineInput || null }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setSprintErr(data.error || "Could not update deadline.");
        return;
      }
      setEditingDeadline(false);
      await refreshWorkspace();
    } catch {
      setSprintErr("Network error updating deadline.");
    } finally {
      setSavingDeadline(false);
    }
  }

  async function handleAddSprint(e: React.FormEvent) {
    e.preventDefault();
    setSprintErr("");
    setAddingSprint(true);
    try {
      const res = await fetch(`/api/projects/${workspace.project.code}/sprints`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newSprintTitle,
          deadlineGmt6: newSprintDeadline || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSprintErr(data.error || "Could not create sprint.");
        return;
      }
      setNewSprintTitle("");
      setNewSprintDeadline("");
      setShowAddSprint(false);
      await refreshWorkspace();
      if (data.sprint?.id) {
        handleSelectSprint(data.sprint.id);
      }
    } catch {
      setSprintErr("Network error while creating sprint.");
    } finally {
      setAddingSprint(false);
    }
  }

  async function handleDeleteSprint() {
    if (!activeSprint || !isManager) return;
    if (
      !window.confirm(
        `Delete "${activeSprint.title}" and all its submissions? This cannot be undone.`
      )
    ) {
      return;
    }
    setSprintErr("");
    setDeletingSprint(true);
    try {
      const res = await fetch(
        `/api/projects/${workspace.project.code}/sprints/${activeSprint.id}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setSprintErr(data.error || "Could not delete sprint.");
        return;
      }
      const nextSprint = workspace.sprints.find((s) => s.id !== activeSprint.id);
      if (nextSprint) {
        handleSelectSprint(nextSprint.id);
      }
      await refreshWorkspace();
    } catch {
      setSprintErr("Network error while deleting sprint.");
    } finally {
      setDeletingSprint(false);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setMemberErr("");
    setAddingMember(true);
    try {
      const res = await fetch(`/api/projects/${workspace.project.code}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: newMemberName,
          memberCode: newMemberCode,
          password: newMemberPass,
          role: newMemberRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMemberErr(data.error || "Could not add member.");
        return;
      }
      setNewMemberName("");
      setNewMemberCode("");
      setNewMemberPass("");
      setNewMemberRole("member");
      setShowAddMember(false);
      if (data.member) {
        setWorkspace((prev) => ({
          ...prev,
          members: [
            ...prev.members,
            {
              id: data.member.id,
              memberCode: data.member.member_code,
              displayName: data.member.display_name,
              role: data.member.role,
              createdAt: data.member.created_at,
            },
          ],
        }));
      }
      await refreshWorkspace();
    } catch {
      setMemberErr("Network error while adding member.");
    } finally {
      setAddingMember(false);
    }
  }

  async function handlePostReview(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSprint || !reviewComment.trim()) return;
    setReviewErr("");
    setSavingReview(true);
    try {
      const res = await fetch(`/api/sprints/${activeSprint.id}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: reviewComment }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReviewErr(data.error || "Could not save feedback.");
        return;
      }
      setReviewComment("");
      await refreshWorkspace();
    } catch {
      setReviewErr("Network error while saving feedback.");
    } finally {
      setSavingReview(false);
    }
  }

  async function handleChangeMemberPassword(e: React.FormEvent, memberId: string) {
    e.preventDefault();
    setPassErr("");
    setSavingPass(true);
    try {
      const res = await fetch(
        `/api/projects/${workspace.project.code}/members/${memberId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            currentPassword: isManager ? undefined : currentPassInput,
            newPassword: newPassInput,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setPassErr(data.error || "Could not update password.");
        return;
      }
      setEditingPassMemberId(null);
      setCurrentPassInput("");
      setNewPassInput("");
      setPassSuccessMemberId(memberId);
      setTimeout(() => setPassSuccessMemberId(null), 2500);
    } catch {
      setPassErr("Network error while updating password.");
    } finally {
      setSavingPass(false);
    }
  }

  function copyProjectCode() {
    navigator.clipboard.writeText(workspace.project.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  }

  function copyWatchLink() {
    if (!activeSprint) return;
    const url = `${window.location.origin}/watch/${activeSprint.watchId}`;
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleToggleSource(target: SubmissionSourceType) {
    if (!activeSprint || !isManager) return;
    const sprintId = activeSprint.id;
    const prevSources = activeSprint.allowedSources;
    const exists = prevSources.includes(target);
    const next = exists
      ? prevSources.filter((s) => s !== target)
      : [...prevSources, target];
    if (next.length === 0) return;

    setSprintErr("");
    setUpdatingSprintRules(true);
    applyOptimisticSprintPatch(sprintId, { allowedSources: next });
    try {
      const res = await fetch(
        `/api/projects/${workspace.project.code}/sprints/${sprintId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ allowedSources: next }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        applyOptimisticSprintPatch(sprintId, { allowedSources: prevSources });
        setSprintErr(data.error || "Could not update allowed sources.");
      }
    } catch {
      applyOptimisticSprintPatch(sprintId, { allowedSources: prevSources });
      setSprintErr("Network error updating allowed sources.");
    } finally {
      setUpdatingSprintRules(false);
    }
  }

  async function handleToggleLockAfterDeadline() {
    if (!activeSprint || !isManager) return;
    const sprintId = activeSprint.id;
    const prevLock = activeSprint.lockAfterDeadline;
    const nextLock = !prevLock;
    setSprintErr("");
    setUpdatingSprintRules(true);
    applyOptimisticSprintPatch(sprintId, { lockAfterDeadline: nextLock });
    try {
      const res = await fetch(
        `/api/projects/${workspace.project.code}/sprints/${sprintId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lockAfterDeadline: nextLock }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        applyOptimisticSprintPatch(sprintId, { lockAfterDeadline: prevLock });
        setSprintErr(data.error || "Could not update deadline lock.");
      }
    } catch {
      applyOptimisticSprintPatch(sprintId, { lockAfterDeadline: prevLock });
      setSprintErr("Network error updating deadline lock.");
    } finally {
      setUpdatingSprintRules(false);
    }
  }

  async function handleDeleteSubmission(submissionId: string, label: string) {
    if (!window.confirm(`Delete "${label}" from ${activeSprint?.title ?? "this sprint"}?`)) {
      return;
    }
    setDeletingSubId(submissionId);
    setUploadErr("");
    try {
      const res = await fetch(`/api/submissions/${submissionId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setUploadErr(data.error || "Could not delete video.");
        return;
      }
      await refreshWorkspace();
    } finally {
      setDeletingSubId(null);
    }
  }

  async function handleChangeTimezone(nextTimezone: string) {
    if (!isManager || !nextTimezone) return;
    setUpdatingTz(true);
    try {
      const res = await fetch(`/api/projects/${workspace.project.code}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone: nextTimezone }),
      });
      if (res.ok) {
        await refreshWorkspace();
      }
    } finally {
      setUpdatingTz(false);
    }
  }

  async function handleToggleArchive() {
    if (!isManager) return;
    const prevArchived = workspace.project.isArchived;
    const nextArchived = !prevArchived;
    setSprintErr("");
    setTogglingArchive(true);
    setWorkspace((prev) => ({
      ...prev,
      project: { ...prev.project, isArchived: nextArchived },
    }));
    try {
      const res = await fetch(`/api/projects/${workspace.project.code}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: nextArchived }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setWorkspace((prev) => ({
          ...prev,
          project: { ...prev.project, isArchived: prevArchived },
        }));
        setSprintErr(data.error || "Could not update archive status.");
      }
    } catch {
      setWorkspace((prev) => ({
        ...prev,
        project: { ...prev.project, isArchived: prevArchived },
      }));
      setSprintErr("Network error updating archive status.");
    } finally {
      setTogglingArchive(false);
    }
  }

  async function handleDeleteProject() {
    if (!isManager) return;
    setDeleteErr("");
    setDeletingProject(true);
    try {
      const res = await fetch(`/api/projects/${workspace.project.code}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteErr(data.error || "Could not delete project.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setDeleteErr("Network error while deleting project.");
    } finally {
      setDeletingProject(false);
    }
  }

  const mySubmission = activeSprint?.submissions.find(
    (s) => s.memberId === currentUser.memberId
  );

  const isArchived = workspace.project.isArchived;
  const isDeadlinePassed = Boolean(
    activeSprint?.deadlineAt && Date.now() > new Date(activeSprint.deadlineAt).getTime()
  );
  const isSprintLocked = Boolean(activeSprint?.lockAfterDeadline && isDeadlinePassed);

  const storagePct = Math.min(
    100,
    Math.round(
      ((workspace.storage.usedBytes || 0) / Math.max(1, workspace.storage.maxBytes || 1)) * 100
    )
  );
  const countdown = activeSprint
    ? formatDeadlineCountdown(activeSprint.deadlineAt, nowMs)
    : null;
  const roleDotColor =
    currentUser.role === "manager"
      ? "var(--accent)"
      : currentUser.role === "faculty"
      ? "var(--faculty)"
      : "var(--ok)";
  const roleLabel =
    currentUser.role === "manager"
      ? "Project Manager"
      : currentUser.role === "faculty"
      ? "Faculty Reviewer"
      : "Member";

  return (
    <div className="max-w-[1180px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 animate-studio-enter">
      {/* Project Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3.5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)]">
              {workspace.project.name}
            </h1>
            {isArchived && (
              <span
                className="text-xs font-semibold px-2.5 py-1 rounded-full border"
                style={{
                  color: "var(--amber)",
                  background: "var(--amber-bg)",
                  borderColor: "var(--amber-border)",
                }}
              >
                Archived
              </span>
            )}
            <span
              className="text-xs font-mono-tabular px-2.5 py-1 rounded-full border font-medium"
              style={{
                borderColor: "var(--border)",
                background: "var(--surface)",
                color: "var(--muted)",
              }}
            >
              Code: {workspace.project.code}
            </span>
          </div>
          {workspace.project.description && (
            <p className="text-sm max-w-[65ch]" style={{ color: "var(--muted)" }}>
              {workspace.project.description}
            </p>
          )}
        </div>

        <div className="flex flex-col items-start sm:items-end gap-2.5">
          <div className="inline-flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs sm:text-sm shadow-xs">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: roleDotColor }}
              aria-hidden="true"
            />
            <span className="font-semibold text-[var(--ink)]">{currentUser.displayName}</span>
            <span className="font-mono-tabular text-[var(--muted)]">({currentUser.memberCode})</span>
            <span className="text-[var(--border-strong)]">·</span>
            <span className="font-medium text-[var(--muted)]">{roleLabel}</span>
          </div>
          <div className="flex items-center gap-2 text-xs" style={{ color: "var(--muted)" }}>
            <span className="shrink-0">Timezone:</span>
            {isManager ? (
              <select
                aria-label="Project timezone"
                value={workspace.project.timezone}
                disabled={updatingTz}
                onChange={(e) => handleChangeTimezone(e.target.value)}
                className="field-input text-xs py-1.5 px-2.5 w-auto max-w-full font-mono-tabular"
              >
                {TIMEZONE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-mono-tabular font-medium text-[var(--ink)]">
                {workspace.project.timezone} ({tzLabel})
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Archived Read-Only Notice */}
      {isArchived && (
        <section
          className="px-5 py-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{
            background: "var(--amber-bg)",
            borderColor: "var(--amber-border)",
            color: "var(--amber)",
          }}
        >
          <div className="space-y-0.5">
            <p className="text-sm sm:text-base font-bold">
              This project is archived (read-only)
            </p>
            <p className="text-xs sm:text-sm">
              Members and faculty can still sign in and watch videos, but all uploads, edits, and deletions are locked. Only the Project Manager can unarchive it.
            </p>
          </div>
          {isManager && (
            <button
              type="button"
              disabled={togglingArchive}
              onClick={handleToggleArchive}
              className="btn-primary text-xs px-3.5 py-2 shrink-0"
            >
              {togglingArchive ? "Updating..." : "Unarchive project"}
            </button>
          )}
        </section>
      )}

      {/* Hero Project Code & R2 Storage Meter */}
      <section className="callout-banner px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-base sm:text-lg font-bold tracking-tight text-[var(--ink)] flex items-center gap-2.5 flex-wrap">
            <span>Project Code:</span>
            <code
              className="text-lg sm:text-xl font-bold font-mono-tabular px-3 py-0.5 rounded-lg border shadow-xs"
              style={{
                background: "var(--surface)",
                borderColor: "var(--accent-border)",
                color: "var(--accent-ink)",
              }}
            >
              {workspace.project.code}
            </code>
            <button
              type="button"
              onClick={copyProjectCode}
              className="btn-primary text-xs px-3 py-1.5 shrink-0"
            >
              {copiedCode ? "Copied code" : "Copy Project Code"}
            </button>
          </div>
          <p className="text-xs sm:text-sm font-medium" style={{ color: "var(--accent-ink)" }}>
            Remember &amp; share this Project Code — every member needs it along with their Member ID ({currentUser.memberCode}) to sign in.
          </p>
        </div>

        <div
          className="min-w-[230px] rounded-xl bg-[var(--surface)] border px-3.5 py-2.5 space-y-1.5"
          style={{ borderColor: "var(--accent-border)" }}
          title="Overall R2 storage cap across all projects"
        >
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-[var(--ink)]">R2 Storage Quota</span>
            <span className="font-mono-tabular font-medium" style={{ color: "var(--accent-ink)" }}>
              {formatBytes(workspace.storage.usedBytes)} / {formatBytes(workspace.storage.maxBytes)}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${storagePct}%`,
                background:
                  storagePct >= 90 ? "var(--warn)" : storagePct >= 75 ? "var(--amber)" : "var(--accent)",
              }}
            />
          </div>
        </div>
      </section>

      {/* Mobile 2-Column Sprint Grid / Desktop Pill Strip */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-2 gap-2.5 w-full sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:w-auto">
          {workspace.sprints.map((sp) => {
            const active = sp.id === activeSprint?.id;
            const completionPct = Math.min(
              100,
              Math.round((sp.submissions.length / Math.max(1, presentingMemberCount)) * 100)
            );
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => handleSelectSprint(sp.id)}
                className="px-3.5 py-2.5 sm:py-2 rounded-xl text-sm font-semibold border cursor-pointer transition-all flex flex-col items-stretch sm:flex-row sm:items-center gap-2 sm:shrink-0 min-w-0 text-left"
                style={{
                  background: active ? "var(--accent)" : "var(--surface)",
                  color: active ? "#ffffff" : "var(--ink)",
                  borderColor: active ? "var(--accent)" : "var(--border)",
                  boxShadow: active ? "0 2px 8px rgba(59, 130, 246, 0.24)" : "none",
                }}
              >
                <div className="flex items-center justify-between gap-2 w-full sm:w-auto min-w-0">
                  <span className="truncate">{sp.title}</span>
                  <span
                    className="text-xs font-mono-tabular px-1.5 py-0.5 rounded-md shrink-0"
                    style={{
                      background: active ? "rgba(255,255,255,0.2)" : "var(--surface-subtle)",
                      color: active ? "#ffffff" : "var(--muted)",
                    }}
                  >
                    {sp.submissions.length}/{presentingMemberCount}
                  </span>
                </div>
                <div
                  className="sm:hidden w-full h-1 rounded-full overflow-hidden"
                  style={{
                    background: active ? "rgba(255,255,255,0.25)" : "var(--surface-subtle)",
                  }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${completionPct}%`,
                      background: active
                        ? "#ffffff"
                        : completionPct === 100
                        ? "var(--ok)"
                        : "var(--accent)",
                    }}
                  />
                </div>
              </button>
            );
          })}
          {isManager && (
            <button
              type="button"
              onClick={() => {
                setSprintErr("");
                setShowAddSprint((v) => !v);
              }}
              className={`btn-secondary text-sm py-2.5 sm:py-2 px-3.5 whitespace-nowrap sm:shrink-0 ${
                workspace.sprints.length % 2 === 0 ? "col-span-2 sm:w-auto" : "h-full"
              }`}
            >
              + Add sprint
            </button>
          )}
        </div>
        {sprintErr && (
          <p className="text-xs font-medium" style={{ color: "var(--warn)" }}>
            {sprintErr}
          </p>
        )}
      </section>

      {showAddSprint && isManager && (
        <form
          onSubmit={handleAddSprint}
          className="hairline-card p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label className="field-label">Sprint title</label>
            <input
              className="field-input"
              value={newSprintTitle}
              onChange={(e) => setNewSprintTitle(e.target.value)}
              placeholder={`Sprint ${workspace.sprints.length + 1}`}
            />
          </div>
          <div>
            <label className="field-label">Deadline ({tzLabel}, optional)</label>
            <input
              type="datetime-local"
              className="field-input font-mono-tabular"
              value={newSprintDeadline}
              onChange={(e) => setNewSprintDeadline(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={addingSprint} className="btn-primary">
              {addingSprint ? "Adding..." : "Create sprint"}
            </button>
            <button
              type="button"
              onClick={() => setShowAddSprint(false)}
              className="btn-secondary"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {activeSprint && (
        <>
          {/* Broadcast Control Strip: Watch Link + Deadline Countdown & Rules */}
          <section className="studio-panel p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-sm font-bold text-[var(--ink)]">
                  Presentation watch link
                </span>
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full border"
                  style={
                    activeSprint.isPublic
                      ? {
                          color: "var(--ok)",
                          background: "var(--ok-bg)",
                          borderColor: "var(--ok-border)",
                        }
                      : {
                          color: "var(--warn)",
                          background: "var(--warn-bg)",
                          borderColor: "var(--warn-border)",
                        }
                  }
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ background: activeSprint.isPublic ? "var(--ok)" : "var(--warn)" }}
                    aria-hidden="true"
                  />
                  {activeSprint.isPublic ? "Public link" : "Private (members only)"}
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <code
                  className="text-xs sm:text-sm font-mono-tabular px-2.5 py-1.5 rounded-lg border"
                  style={{
                    borderColor: "var(--border)",
                    background: "var(--bg)",
                    color: "var(--ink)",
                  }}
                >
                  /watch/{activeSprint.watchId}
                </code>
                <button
                  type="button"
                  onClick={copyWatchLink}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  {copied ? "Copied" : "Copy URL"}
                </button>
                <Link
                  href={`/watch/${activeSprint.watchId}`}
                  className="btn-primary text-xs py-1.5 px-3.5 no-underline"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <polygon points="6 4 20 12 6 20 6 4" />
                  </svg>
                  Open player
                </Link>
                {isManager && (
                  <button
                    type="button"
                    disabled={togglingVis}
                    onClick={toggleVisibility}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    {togglingVis
                      ? "Updating..."
                      : activeSprint.isPublic
                      ? "Make private"
                      : "Make public"}
                  </button>
                )}
                {isManager && workspace.sprints.length > 1 && (
                  <button
                    type="button"
                    disabled={deletingSprint}
                    onClick={handleDeleteSprint}
                    className="btn-danger text-xs py-1.5 px-3"
                  >
                    {deletingSprint ? "Deleting..." : "Delete sprint"}
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 text-sm space-y-2 lg:border-l lg:border-[var(--border)] lg:pl-5">
              <div className="flex flex-wrap items-center gap-2">
                <span style={{ color: "var(--muted)" }}>Deadline ({tzLabel}):</span>
                <span className="font-mono-tabular font-semibold text-[var(--ink)]">
                  {activeSprint.deadlineAtGmt6}
                </span>
                {countdown && (
                  <span
                    className="text-xs font-mono-tabular font-semibold px-2 py-0.5 rounded-full border"
                    style={
                      countdown.tone === "warn"
                        ? { color: "var(--warn)", background: "var(--warn-bg)", borderColor: "var(--warn-border)" }
                        : countdown.tone === "amber"
                        ? { color: "var(--amber)", background: "var(--amber-bg)", borderColor: "var(--amber-border)" }
                        : { color: "var(--ok)", background: "var(--ok-bg)", borderColor: "var(--ok-border)" }
                    }
                  >
                    {countdown.label}
                  </span>
                )}
              </div>
              {isManager && !editingDeadline && (
                <button
                  type="button"
                  onClick={() => {
                    setDeadlineInput(
                      isoToZonedLocalInput(activeSprint.deadlineAt, workspace.project.timezone)
                    );
                    setEditingDeadline(true);
                  }}
                  className="text-xs font-semibold cursor-pointer bg-transparent border-0 p-0 hover:underline"
                  style={{ color: "var(--accent)" }}
                >
                  Edit {tzLabel} deadline
                </button>
              )}
              {isManager && editingDeadline && (
                <form onSubmit={handleSaveDeadline} className="flex items-center gap-2 pt-1">
                  <input
                    type="datetime-local"
                    className="field-input text-xs py-1 px-2 font-mono-tabular"
                    value={deadlineInput}
                    onChange={(e) => setDeadlineInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    disabled={savingDeadline}
                    className="btn-primary text-xs py-1 px-2.5"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingDeadline(false)}
                    className="btn-secondary text-xs py-1 px-2"
                  >
                    Cancel
                  </button>
                </form>
              )}

              <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                <span
                  className="px-2.5 py-0.5 rounded-full border font-medium"
                  style={
                    activeSprint.lockAfterDeadline
                      ? { color: "var(--warn)", background: "var(--warn-bg)", borderColor: "var(--warn-border)" }
                      : { color: "var(--muted)", background: "var(--surface-subtle)", borderColor: "var(--border)" }
                  }
                >
                  {activeSprint.lockAfterDeadline
                    ? "Hard lock after deadline"
                    : "Late uploads allowed (flagged)"}
                </span>
                {isManager && (
                  <button
                    type="button"
                    disabled={updatingSprintRules}
                    onClick={handleToggleLockAfterDeadline}
                    className="btn-secondary text-xs py-1 px-2.5"
                  >
                    {activeSprint.lockAfterDeadline ? "Allow late uploads" : "Enable hard lock"}
                  </button>
                )}
              </div>

              {isManager && (
                <div className="pt-1 flex flex-wrap items-center gap-3 text-xs">
                  <span style={{ color: "var(--muted)" }}>Allowed uploads:</span>
                  {(
                    [
                      { id: "r2", label: "R2 Bucket" },
                      { id: "youtube", label: "YouTube" },
                      { id: "drive", label: "Google Drive" },
                    ] as const
                  ).map((opt) => {
                    const checked = activeSprint.allowedSources.includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ink)] font-medium"
                      >
                        <input
                          type="checkbox"
                          className="accent-[var(--accent)]"
                          checked={checked}
                          disabled={updatingSprintRules}
                          onChange={() => handleToggleSource(opt.id)}
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Upload / Faculty Review + Serial Ordering Grid */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {isFaculty ? (
              <div className="lg:col-span-6 hairline-card p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-[var(--ink)]">
                    Faculty review — {activeSprint.title}
                  </h2>
                  <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
                    Watch all team clips in order and leave evaluation feedback for {activeSprint.title}.
                  </p>
                </div>

                <form onSubmit={handlePostReview} className="space-y-3">
                  {reviewErr && (
                    <div
                      className="text-xs px-3 py-2 rounded-md border"
                      style={{
                        color: "var(--warn)",
                        background: "var(--warn-bg)",
                        borderColor: "var(--warn-border)",
                      }}
                    >
                      {reviewErr}
                    </div>
                  )}
                  <textarea
                    rows={3}
                    className="field-input text-sm"
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder={`Write faculty feedback for ${activeSprint.title}...`}
                    required
                  />
                  <button
                    type="submit"
                    disabled={savingReview || !reviewComment.trim()}
                    className="btn-primary w-full"
                  >
                    {savingReview ? "Posting feedback..." : "Post faculty feedback"}
                  </button>
                </form>

                {activeSprint.reviews.length > 0 && (
                  <div className="pt-3 border-t space-y-2.5" style={{ borderColor: "var(--border)" }}>
                    <h3 className="text-xs font-semibold text-[var(--ink)]">
                      Posted remarks ({activeSprint.reviews.length})
                    </h3>
                    <ul className="divide-y text-xs" style={{ borderColor: "var(--border)" }}>
                      {activeSprint.reviews.map((rev) => (
                        <li key={rev.id} className="py-2 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--ink)]">
                              {rev.displayName} ({rev.role === "faculty" ? "Faculty" : "Manager"})
                            </span>
                            <span className="font-mono-tabular" style={{ color: "var(--muted)" }}>
                              {rev.createdAtFormatted}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--ink)] leading-relaxed">{rev.comment}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
            <form onSubmit={handleUpload} className="lg:col-span-6 hairline-card p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink)]">
                  Submit your video for {activeSprint.title}
                </h2>
                <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
                  Your submission timestamp is locked on the server and displayed in {tzLabel}.
                </p>
              </div>

              {mySubmission && (
                <div
                  className="text-xs p-3.5 rounded-md border flex items-center justify-between gap-3"
                  style={{
                    borderColor: "var(--ok-border)",
                    background: "var(--ok-bg)",
                    color: "var(--ok)",
                  }}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="font-semibold break-all">
                      Current ({mySubmission.sourceType.toUpperCase()}): {mySubmission.fileName}
                      {mySubmission.durationSeconds ? ` (${formatDuration(mySubmission.durationSeconds)})` : ""}
                    </div>
                    <div className="font-mono-tabular">
                      Submitted at {mySubmission.submittedAtGmt6}
                    </div>
                  </div>
                  {(!isSprintLocked || isManager) && (
                    <button
                      type="button"
                      disabled={deletingSubId === mySubmission.id}
                      onClick={() => handleDeleteSubmission(mySubmission.id, mySubmission.fileName)}
                      className="btn-danger text-xs py-1 px-2.5 shrink-0"
                    >
                      {deletingSubId === mySubmission.id ? "Deleting..." : "Delete"}
                    </button>
                  )}
                </div>
              )}

              {uploadErr && (
                <div
                  className="text-sm px-3 py-2 rounded-md border"
                  style={{
                    color: "var(--warn)",
                    background: "var(--warn-bg)",
                    borderColor: "var(--warn-border)",
                  }}
                >
                  {uploadErr}
                </div>
              )}

              {uploadMsg && (
                <div
                  className="text-sm px-3 py-2 rounded-md border"
                  style={{
                    color: "var(--ok)",
                    background: "var(--ok-bg)",
                    borderColor: "var(--ok-border)",
                  }}
                >
                  {uploadMsg}
                </div>
              )}

              {isArchived ? (
                <div
                  className="text-sm p-4 rounded-lg border font-medium"
                  style={{
                    color: "var(--amber)",
                    background: "var(--amber-bg)",
                    borderColor: "var(--amber-border)",
                  }}
                >
                  This project is archived. Only the Project Manager can unarchive it before new videos can be submitted.
                </div>
              ) : isSprintLocked ? (
                <div
                  className="text-sm p-4 rounded-lg border font-medium"
                  style={{
                    color: "var(--warn)",
                    background: "var(--warn-bg)",
                    borderColor: "var(--warn-border)",
                  }}
                >
                  Submissions are locked because the {activeSprint.title} deadline ({activeSprint.deadlineAtGmt6}) has passed.
                </div>
              ) : mySubmission ? (
                <div
                  className="text-sm p-4 rounded-lg border"
                  style={{
                    borderColor: "var(--border)",
                    background: "var(--bg)",
                    color: "var(--muted)",
                  }}
                >
                  You already submitted a video for {activeSprint.title}. Delete your current submission above if you want to upload another video or link.
                </div>
              ) : (
                <>
                  {activeSprint.allowedSources.length > 1 && (
                    <div className="flex flex-wrap gap-2">
                      {activeSprint.allowedSources.map((src) => {
                        const active = sourceType === src;
                        const label =
                          src === "r2"
                            ? "R2 Upload"
                            : src === "youtube"
                            ? "YouTube Link"
                            : "Google Drive Link";
                        return (
                          <button
                            key={src}
                            type="button"
                            onClick={() => setSourceType(src)}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
                            style={{
                              background: active ? "var(--accent)" : "var(--bg)",
                              color: active ? "#ffffff" : "var(--ink)",
                              borderColor: active ? "var(--accent)" : "var(--border)",
                            }}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {sourceType === "r2" ? (
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onClick={() => document.getElementById("video-file-input")?.click()}
                      className={`rounded-xl p-6 text-center flex flex-col items-center justify-center gap-3 cursor-pointer transition-all ${
                        isDragOver ? "dropzone-active" : "dropzone-idle"
                      }`}
                    >
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center border"
                        style={{
                          background: isDragOver ? "var(--accent)" : "var(--surface)",
                          borderColor: isDragOver ? "var(--accent)" : "var(--border-strong)",
                          color: isDragOver ? "#ffffff" : "var(--accent)",
                        }}
                      >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="17 8 12 3 7 8" />
                          <line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-[var(--ink)]">
                          {isDragOver ? "Release to stage sprint video" : "Drop sprint video here"}
                        </p>
                        <p className="text-xs mt-0.5" style={{ color: "var(--muted)" }}>
                          or click to browse (MP4, WebM, MOV · multipart streaming ready)
                        </p>
                      </div>
                      <input
                        id="video-file-input"
                        type="file"
                        accept="video/*"
                        className="hidden"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                        required
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          document.getElementById("video-file-input")?.click();
                        }}
                        className="btn-secondary text-xs py-1.5 px-3.5 shrink-0"
                      >
                        Browse files
                      </button>
                      {selectedFile && (
                        <div
                          className="flex flex-wrap items-center justify-center gap-2 text-xs font-mono-tabular px-3 py-1.5 rounded-lg bg-[var(--surface)] border text-[var(--ink)]"
                          style={{ borderColor: "var(--accent-border)" }}
                        >
                          <span className="font-semibold truncate max-w-[220px]" style={{ color: "var(--accent)" }}>
                            {selectedFile.name}
                          </span>
                          <span>·</span>
                          <span>{formatBytes(selectedFile.size)}</span>
                          <span className="text-[var(--muted)]">|</span>
                          <span style={{ color: "var(--muted)" }}>
                            {formatBytes(
                              Math.max(0, workspace.storage.maxBytes - workspace.storage.usedBytes)
                            )}{" "}
                            left
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label className="field-label" htmlFor="external-video-url">
                          {sourceType === "youtube" ? "YouTube video URL" : "Google Drive video link"}
                        </label>
                        <input
                          id="external-video-url"
                          type="url"
                          className="field-input font-mono-tabular text-xs sm:text-sm"
                          value={externalUrl}
                          onChange={(e) => setExternalUrl(e.target.value)}
                          placeholder={
                            sourceType === "youtube"
                              ? "https://www.youtube.com/watch?v=..."
                              : "https://drive.google.com/file/d/.../view"
                          }
                          required
                        />
                        {sourceType === "drive" && (
                          <p className="text-xs mt-1" style={{ color: "var(--muted)" }}>
                            Set Drive file sharing to &quot;Anyone with the link&quot; so team viewers can play it.
                          </p>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="field-label" htmlFor="external-video-title">
                            Clip title (optional)
                          </label>
                          <input
                            id="external-video-title"
                            className="field-input"
                            value={externalTitle}
                            onChange={(e) => setExternalTitle(e.target.value)}
                            placeholder="e.g. Sprint 2 Demo"
                          />
                        </div>
                        <div>
                          <label className="field-label" htmlFor="external-video-duration">
                            Length (mm:ss, optional)
                          </label>
                          <input
                            id="external-video-duration"
                            className="field-input font-mono-tabular"
                            value={externalDuration}
                            onChange={(e) => setExternalDuration(e.target.value)}
                            placeholder="e.g. 2:45"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="field-label" htmlFor="submission-note">
                      Summary note (optional)
                    </label>
                    <input
                      id="submission-note"
                      className="field-input"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="What did you demo in this sprint?"
                    />
                  </div>

                  {uploadPct !== null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs font-mono-tabular">
                        <span>Uploading to R2 bucket...</span>
                        <span>{uploadPct}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full transition-all"
                          style={{ width: `${uploadPct}%`, background: "var(--accent)" }}
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={
                      uploading ||
                      (sourceType === "r2" ? !selectedFile : !externalUrl.trim())
                    }
                    className="btn-primary w-full"
                  >
                    {uploading
                      ? "Submitting..."
                      : mySubmission
                      ? "Replace my sprint submission"
                      : sourceType === "r2"
                      ? "Upload sprint video"
                      : `Submit ${sourceType === "youtube" ? "YouTube" : "Drive"} link`}
                  </button>
                </>
              )}
            </form>
            )}

            {/* Presentation Serial Manager */}
            <div className="lg:col-span-6 hairline-card p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[var(--ink)]">
                    Presentation serial order
                  </h2>
                  <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
                    {isManager
                      ? "Arrange the exact order videos play one after another."
                      : "Set by the project manager for the unified sprint player."}
                  </p>
                </div>
                {isManager && orderDirty && (
                  <button
                    type="button"
                    onClick={savePresentationOrder}
                    disabled={savingOrder}
                    className="btn-primary text-xs py-1.5 px-3"
                  >
                    {savingOrder ? "Saving..." : "Save serial"}
                  </button>
                )}
              </div>

              {orderedSubs.length === 0 ? (
                <div
                  className="p-6 rounded-lg border text-sm text-center"
                  style={{
                    borderColor: "var(--border)",
                    background: "var(--bg)",
                    color: "var(--muted)",
                  }}
                >
                  No videos uploaded for {activeSprint.title} yet.
                </div>
              ) : (
                <ol className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {orderedSubs.map((sub, idx) => (
                    <li
                      key={sub.id}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono-tabular font-bold shrink-0"
                          style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                        >
                          {idx + 1}
                        </span>
                        <span className="avatar-chip text-[11px]">
                          {getInitials(sub.displayName)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--ink)] truncate">
                            {sub.displayName}{" "}
                            <span
                              className="text-xs font-mono-tabular font-normal"
                              style={{ color: "var(--muted)" }}
                            >
                              ({sub.memberCode})
                            </span>
                          </div>
                          <div
                            className="text-xs font-mono-tabular truncate"
                            style={{ color: "var(--muted)" }}
                          >
                            [{sub.sourceType.toUpperCase()}] {sub.fileName}
                            {sub.durationSeconds ? ` · ${formatDuration(sub.durationSeconds)}` : ""}
                          </div>
                        </div>
                      </div>

                      {isManager && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveSubmission(idx, -1)}
                            className="btn-secondary text-xs py-1 px-2"
                          >
                            Up
                          </button>
                          <button
                            type="button"
                            disabled={idx === orderedSubs.length - 1}
                            onClick={() => moveSubmission(idx, 1)}
                            className="btn-secondary text-xs py-1 px-2"
                          >
                            Down
                          </button>
                          <button
                            type="button"
                            disabled={deletingSubId === sub.id}
                            onClick={() => handleDeleteSubmission(sub.id, sub.fileName)}
                            className="btn-danger text-xs py-1 px-2"
                            title="Delete this member's sprint video"
                          >
                            {deletingSubId === sub.id ? "..." : "Delete"}
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          {/* GMT+6 Submission Timing Transparency Ledger */}
          <section className="hairline-card overflow-hidden">
            <div className="px-4 sm:px-6 py-4" style={{ borderBottom: "1px solid var(--border)" }}>
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Submission timing transparency ({activeSprint.title})
              </h2>
              <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
                Live {tzLabel} submission status for every project member.
              </p>
            </div>

            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y" style={{ borderColor: "var(--border)" }}>
              {activeSprint.transparencyLedger.map((row) => {
                const badgeStyle =
                  row.timingStatus.state === "on_time" ||
                  row.timingStatus.state === "submitted"
                    ? {
                        color: "var(--ok)",
                        background: "var(--ok-bg)",
                        borderColor: "var(--ok-border)",
                      }
                    : row.timingStatus.state === "late"
                    ? {
                        color: "var(--warn)",
                        background: "var(--warn-bg)",
                        borderColor: "var(--warn-border)",
                      }
                    : {
                        color: "var(--muted)",
                        background: "var(--surface-subtle)",
                        borderColor: "var(--border)",
                      };

                return (
                  <div key={row.memberId} className="p-4 space-y-2 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="text-xs font-mono-tabular font-semibold px-1.5 py-0.5 rounded border"
                            style={{
                              borderColor: "var(--border)",
                              background: "var(--surface-subtle)",
                              color: "var(--muted)",
                            }}
                          >
                            {row.presentationOrder ? `#${row.presentationOrder}` : "—"}
                          </span>
                          <span className="font-semibold text-[var(--ink)] truncate">
                            {row.displayName}
                          </span>
                        </div>
                        <div
                          className="text-xs font-mono-tabular mt-0.5"
                          style={{ color: "var(--muted)" }}
                        >
                          {row.memberCode} · {row.role === "manager" ? "Manager" : "Member"}
                        </div>
                      </div>

                      <span
                        className="inline-block text-xs font-medium px-2.5 py-0.5 rounded-full border whitespace-nowrap shrink-0"
                        style={badgeStyle}
                      >
                        {row.timingStatus.label}
                      </span>
                    </div>

                    <div
                      className="text-xs space-y-1 pt-1"
                      style={{ color: "var(--muted)" }}
                    >
                      <div className="font-mono-tabular">
                        Submitted: <span className="text-[var(--ink)]">{row.submittedAtGmt6}</span>
                      </div>
                      <div className="truncate">
                        Video:{" "}
                        <span className="text-[var(--ink)]">
                          {row.fileName
                            ? `${row.fileName}${row.durationSeconds ? ` (${formatDuration(row.durationSeconds)})` : ""}`
                            : "—"}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr
                    className="text-xs font-semibold"
                    style={{
                      background: "var(--surface-elevated)",
                      color: "var(--muted)",
                      borderBottom: "1px solid var(--border)",
                    }}
                  >
                    <th className="py-3 px-4">Serial</th>
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Timing status</th>
                    <th className="py-3 px-4">Submitted at ({tzLabel})</th>
                    <th className="py-3 px-4">Video file</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {activeSprint.transparencyLedger.map((row) => {
                    const badgeStyle =
                      row.timingStatus.state === "on_time" ||
                      row.timingStatus.state === "submitted"
                        ? {
                            color: "var(--ok)",
                            background: "var(--ok-bg)",
                            borderColor: "var(--ok-border)",
                          }
                        : row.timingStatus.state === "late"
                        ? {
                            color: "var(--warn)",
                            background: "var(--warn-bg)",
                            borderColor: "var(--warn-border)",
                          }
                        : {
                            color: "var(--muted)",
                            background: "var(--surface-subtle)",
                            borderColor: "var(--border)",
                          };

                    return (
                      <tr key={row.memberId} className="hover:bg-[var(--surface-elevated)] transition-colors">
                        <td className="py-3 px-4 font-mono-tabular text-xs font-semibold whitespace-nowrap text-[var(--muted)]">
                          {row.presentationOrder ? `#${row.presentationOrder}` : "—"}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <span className="avatar-chip text-[11px]">
                              {getInitials(row.displayName)}
                            </span>
                            <div>
                              <div className="font-semibold text-[var(--ink)]">{row.displayName}</div>
                              <div
                                className="text-xs font-mono-tabular"
                                style={{ color: "var(--muted)" }}
                              >
                                {row.memberCode} · {row.role === "manager" ? "Manager" : "Member"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className="inline-block text-xs font-medium px-2.5 py-0.5 rounded-full border whitespace-nowrap"
                            style={badgeStyle}
                          >
                            {row.timingStatus.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-xs whitespace-nowrap">
                          {row.submittedAtGmt6}
                        </td>
                        <td className="py-3 px-4 text-xs" style={{ color: "var(--muted)" }}>
                          {row.fileName
                            ? `${row.fileName}${row.durationSeconds ? ` (${formatDuration(row.durationSeconds)})` : ""}`
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {!isFaculty && activeSprint.reviews.length > 0 && (
            <section className="hairline-card p-6 space-y-3">
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Faculty &amp; reviewer feedback ({activeSprint.title})
              </h2>
              <ul className="divide-y text-sm" style={{ borderColor: "var(--border)" }}>
                {activeSprint.reviews.map((rev) => (
                  <li key={rev.id} className="py-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--ink)]">
                        {rev.displayName} ({rev.role === "faculty" ? "Faculty" : "Manager"})
                      </span>
                      <span className="font-mono-tabular" style={{ color: "var(--muted)" }}>
                        {rev.createdAtFormatted}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--ink)] leading-relaxed">{rev.comment}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {/* Team Members & Audit Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 hairline-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Team &amp; faculty ({workspace.members.length})
            </h2>
            {isManager && (
              <button
                type="button"
                onClick={() => setShowAddMember((v) => !v)}
                className="btn-secondary text-xs py-1 px-2.5"
              >
                + Add member / faculty
              </button>
            )}
          </div>

          {showAddMember && isManager && (
            <form
              onSubmit={handleAddMember}
              className="p-4 rounded-lg border space-y-3"
              style={{ borderColor: "var(--border)", background: "var(--bg)" }}
            >
              {memberErr && (
                <div className="text-xs" style={{ color: "var(--warn)" }}>
                  {memberErr}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  className="field-input text-xs"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="Name"
                  required
                />
                <input
                  className="field-input text-xs"
                  value={newMemberCode}
                  onChange={(e) => setNewMemberCode(e.target.value)}
                  placeholder="Member / Faculty ID"
                  required
                />
                <input
                  type="password"
                  className="field-input text-xs"
                  value={newMemberPass}
                  onChange={(e) => setNewMemberPass(e.target.value)}
                  placeholder="Password"
                  required
                />
                <select
                  aria-label="Member role"
                  className="field-input text-xs"
                  value={newMemberRole}
                  onChange={(e) =>
                    setNewMemberRole(e.target.value === "faculty" ? "faculty" : "member")
                  }
                >
                  <option value="member">Member (Student)</option>
                  <option value="faculty">Faculty Reviewer</option>
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={addingMember}
                  className="btn-primary text-xs py-1.5 px-3"
                >
                  {addingMember ? "Adding..." : "Save member"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddMember(false)}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <ul className="divide-y text-sm" style={{ borderColor: "var(--border)" }}>
            {workspace.members.map((m) => {
              const canChangePassword = isManager || m.id === currentUser.memberId;
              const isEditingPass = editingPassMemberId === m.id;
              return (
                <li key={m.id} className="py-3 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="avatar-chip text-[11px]">
                        {getInitials(m.displayName)}
                      </span>
                      <div className="min-w-0">
                        <span className="font-semibold text-[var(--ink)]">{m.displayName}</span>{" "}
                        <span
                          className="text-xs font-mono-tabular"
                          style={{ color: "var(--muted)" }}
                        >
                          ({m.memberCode})
                        </span>
                        {passSuccessMemberId === m.id && (
                          <span
                            className="ml-2 text-xs font-semibold"
                            style={{ color: "var(--ok)" }}
                          >
                            Password updated
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto pl-[42px] sm:pl-0 shrink-0">
                      <span
                        className="inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full border"
                        style={
                          m.role === "manager"
                            ? { background: "var(--accent-soft)", borderColor: "var(--accent-border)", color: "var(--accent-ink)" }
                            : m.role === "faculty"
                            ? { background: "var(--faculty-bg)", borderColor: "var(--faculty-border)", color: "var(--faculty)" }
                            : { background: "var(--surface-subtle)", borderColor: "var(--border)", color: "var(--muted)" }
                        }
                      >
                        {m.role === "manager"
                          ? "Project Manager"
                          : m.role === "faculty"
                          ? "Faculty Reviewer"
                          : "Member"}
                      </span>
                      {canChangePassword && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingPass) {
                              setEditingPassMemberId(null);
                            } else {
                              setEditingPassMemberId(m.id);
                              setCurrentPassInput("");
                              setNewPassInput("");
                              setPassErr("");
                            }
                          }}
                          className="btn-secondary text-xs py-1 px-2.5"
                        >
                          {isEditingPass ? "Close" : "Change password"}
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditingPass && (
                    <form
                      onSubmit={(e) => handleChangeMemberPassword(e, m.id)}
                      className="p-3 rounded-lg border space-y-2.5"
                      style={{ borderColor: "var(--border)", background: "var(--bg)" }}
                    >
                      {passErr && (
                        <div className="text-xs" style={{ color: "var(--warn)" }}>
                          {passErr}
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {!isManager && (
                          <input
                            type="password"
                            className="field-input text-xs"
                            value={currentPassInput}
                            onChange={(e) => setCurrentPassInput(e.target.value)}
                            placeholder="Current password"
                            required
                          />
                        )}
                        <input
                          type="password"
                          className="field-input text-xs"
                          value={newPassInput}
                          onChange={(e) => setNewPassInput(e.target.value)}
                          placeholder={`New password for ${m.displayName}`}
                          required
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={savingPass}
                          className="btn-primary text-xs py-1.5 px-3"
                        >
                          {savingPass ? "Saving..." : "Save password"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPassMemberId(null)}
                          className="btn-secondary text-xs py-1.5 px-3"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="lg:col-span-6 hairline-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Submission audit log ({tzLabel})
              </h2>
              <span
                className="text-xs font-mono-tabular px-2 py-0.5 rounded-full border"
                style={{
                  borderColor: "var(--border)",
                  background: "var(--bg)",
                  color: "var(--muted)",
                }}
              >
                {workspace.logs.length}
              </span>
            </div>

            {workspace.logs.length > 0 && (
              <div className="flex items-center gap-1.5 text-xs" style={{ color: "var(--muted)" }}>
                <span>Per page:</span>
                <select
                  aria-label="Audit logs per page"
                  value={logPageSize}
                  onChange={(e) => {
                    setLogPageSize(Number(e.target.value));
                    setLogPage(1);
                  }}
                  className="field-input text-xs py-1 px-2 w-auto font-mono-tabular"
                >
                  <option value={5}>5</option>
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                </select>
              </div>
            )}
          </div>

          {workspace.logs.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--muted)" }}>
              No uploads recorded yet.
            </p>
          ) : (
            (() => {
              const totalLogs = workspace.logs.length;
              const totalPages = Math.max(1, Math.ceil(totalLogs / logPageSize));
              const safePage = Math.min(logPage, totalPages);
              const startIdx = (safePage - 1) * logPageSize;
              const endIdx = Math.min(startIdx + logPageSize, totalLogs);
              const visibleLogs = workspace.logs.slice(startIdx, endIdx);

              return (
                <>
                  <ul className="divide-y text-xs" style={{ borderColor: "var(--border)" }}>
                    {visibleLogs.map((log) => {
                      const isDeleteAction = log.action.toLowerCase().includes("delet");
                      const isReplaceAction = log.action.toLowerCase().includes("replac");
                      return (
                        <li
                          key={log.id}
                          className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2"
                        >
                          <div className="break-words flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[var(--ink)]">{log.displayName}</span>
                            <span
                              className="text-[11px] font-semibold px-1.5 py-0.5 rounded border"
                              style={
                                isDeleteAction
                                  ? { color: "var(--warn)", background: "var(--warn-bg)", borderColor: "var(--warn-border)" }
                                  : isReplaceAction
                                  ? { color: "var(--amber)", background: "var(--amber-bg)", borderColor: "var(--amber-border)" }
                                  : { color: "var(--ok)", background: "var(--ok-bg)", borderColor: "var(--ok-border)" }
                              }
                            >
                              {log.action}
                            </span>
                            <span className="font-mono-tabular break-all text-[var(--ink)]">{log.fileName}</span>
                            <span style={{ color: "var(--muted)" }}>in</span>
                            <span className="font-semibold text-[var(--ink)]">{log.sprintTitle}</span>
                          </div>
                          <div
                            className="font-mono-tabular shrink-0"
                            style={{ color: "var(--muted)" }}
                          >
                            {log.loggedAtGmt6}
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <div
                    className="pt-3 flex flex-wrap items-center justify-between gap-2 text-xs border-t"
                    style={{ borderColor: "var(--border)", color: "var(--muted)" }}
                  >
                    <span className="font-mono-tabular">
                      Showing {startIdx + 1}–{endIdx} of {totalLogs}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setLogPage(safePage - 1)}
                        className="btn-secondary text-xs py-1 px-2.5"
                      >
                        Prev
                      </button>
                      <span className="font-mono-tabular px-1.5">
                        {safePage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setLogPage(safePage + 1)}
                        className="btn-secondary text-xs py-1 px-2.5"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              );
            })()
          )}
        </div>
      </section>

      {isManager && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <section className="studio-panel p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: isArchived ? "var(--ok)" : "var(--amber)" }}
                  aria-hidden="true"
                />
                <h2 className="text-base font-bold text-[var(--ink)]">
                  {isArchived ? "Unarchive project" : "Archive project"}
                </h2>
              </div>
              <p className="text-sm" style={{ color: "var(--muted)" }}>
                {isArchived
                  ? "Restore uploads, edits, and team management for this project."
                  : "Make this project read-only. Everyone can still sign in and watch, and only you (Project Manager) can unarchive it."}
              </p>
            </div>
            <div>
              <button
                type="button"
                disabled={togglingArchive}
                onClick={handleToggleArchive}
                className={isArchived ? "btn-primary text-sm px-4 py-2" : "btn-secondary text-sm px-4 py-2"}
              >
                {togglingArchive
                  ? "Updating..."
                  : isArchived
                  ? "Unarchive project"
                  : "Archive project"}
              </button>
            </div>
          </section>

          <section
            className="studio-panel p-5 sm:p-6 flex flex-col justify-between gap-4"
            style={{ borderColor: "var(--warn-border)", background: "var(--danger-card-bg)" }}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full" style={{ background: "var(--warn)" }} aria-hidden="true" />
                <h2 className="text-base font-bold text-[var(--ink)]">Delete project</h2>
              </div>
              <p className="text-sm" style={{ color: "var(--muted)" }}>
                Permanently remove this project, all sprints, member credentials, and uploaded videos.
              </p>
              {deleteErr && (
                <p className="text-xs font-medium" style={{ color: "var(--warn)" }}>
                  {deleteErr}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="btn-danger text-sm px-4 py-2"
                >
                  Delete project
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={deletingProject}
                    onClick={handleDeleteProject}
                    className="btn-primary text-sm px-4 py-2"
                    style={{ background: "var(--warn)", borderColor: "var(--warn)" }}
                  >
                    {deletingProject ? "Deleting..." : "Confirm delete"}
                  </button>
                  <button
                    type="button"
                    disabled={deletingProject}
                    onClick={() => setConfirmDelete(false)}
                    className="btn-secondary text-sm px-3.5 py-2"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
