import { cachedQuery, invalidateCacheTags } from "./cache";
import { ensureSchema, getPool } from "./db";
import { MAX_OVERALL_STORAGE_BYTES } from "./quota";
import { getPlayableVideoUrl } from "./r2";
import {
  DEFAULT_TIMEZONE,
  formatInTimeZone,
  getTimeZoneShortOffset,
  getTimingStatus,
  isValidTimeZone,
} from "./time";
import { parseAllowedSources, type SubmissionSourceType } from "./video-links";

export interface MemberSummary {
  id: string;
  memberCode: string;
  displayName: string;
  role: "manager" | "member" | "faculty";
  createdAt: string;
}

export interface SubmissionItem {
  id: string;
  sprintId: string;
  memberId: string;
  memberCode: string;
  displayName: string;
  role: "manager" | "member" | "faculty";
  sourceType: SubmissionSourceType;
  externalUrl: string;
  externalId: string;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  durationSeconds: number | null;
  presentationOrder: number;
  note: string;
  submittedAt: string;
  submittedAtGmt6: string;
  timingStatus: { label: string; state: "missing" | "submitted" | "on_time" | "late" };
  videoUrl?: string;
}

export interface TransparencyRow {
  memberId: string;
  memberCode: string;
  displayName: string;
  role: "manager" | "member" | "faculty";
  submissionId: string | null;
  sourceType: SubmissionSourceType | null;
  presentationOrder: number | null;
  fileName: string | null;
  durationSeconds: number | null;
  submittedAt: string | null;
  submittedAtGmt6: string;
  timingStatus: { label: string; state: "missing" | "submitted" | "on_time" | "late" };
}

export interface SprintReviewItem {
  id: string;
  sprintId: string;
  memberId: string;
  memberCode: string;
  displayName: string;
  role: "manager" | "member" | "faculty";
  targetMemberId: string | null;
  targetMemberCode: string | null;
  targetDisplayName: string | null;
  submissionId: string | null;
  submissionFileName: string | null;
  comment: string;
  createdAt: string;
  createdAtFormatted: string;
}

export interface ReviewViewer {
  projectId: string;
  memberId: string;
  role: "manager" | "member" | "faculty";
}

export function filterReviewsForViewer(
  reviews: SprintReviewItem[],
  payloadProjectId: string,
  viewer?: ReviewViewer | null
): SprintReviewItem[] {
  if (!viewer || viewer.projectId !== payloadProjectId) {
    return [];
  }
  return reviews.filter((r) => {
    if (!r.targetMemberId) {
      return true;
    }
    return r.targetMemberId === viewer.memberId || viewer.role === "faculty";
  });
}

export interface SprintWorkspaceData {
  id: string;
  sprintNumber: number;
  title: string;
  deadlineAt: string | null;
  deadlineAtGmt6: string;
  watchId: string;
  isPublic: boolean;
  allowedSources: SubmissionSourceType[];
  lockAfterDeadline: boolean;
  submissions: SubmissionItem[];
  transparencyLedger: TransparencyRow[];
  reviews: SprintReviewItem[];
}

export interface SubmissionLogEntry {
  id: string;
  sprintId: string;
  sprintTitle: string;
  memberCode: string;
  displayName: string;
  action: "uploaded" | "replaced" | "deleted";
  fileName: string;
  loggedAt: string;
  loggedAtGmt6: string;
}

interface RawMemberRow {
  id: string;
  member_code: string;
  display_name: string;
  role: "manager" | "member" | "faculty";
  created_at: string;
}

interface RawSprintRow {
  id: string;
  sprint_number: number;
  title: string;
  deadline_at: string | null;
  watch_id: string;
  is_public: boolean;
  allowed_sources: string;
  lock_after_deadline: boolean;
}

interface RawSubmissionRow {
  id: string;
  sprint_id: string;
  member_id: string;
  member_code: string;
  display_name: string;
  role: "manager" | "member" | "faculty";
  source_type: SubmissionSourceType;
  external_url: string;
  external_id: string;
  r2_key: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number | string;
  duration_seconds: number | string | null;
  presentation_order: number;
  note: string;
  submitted_at: string;
}

interface RawReviewRow {
  id: string;
  sprint_id: string;
  member_id: string;
  member_code: string;
  display_name: string;
  role: "manager" | "member" | "faculty";
  target_member_id: string | null;
  target_member_code: string | null;
  target_display_name: string | null;
  submission_id: string | null;
  submission_file_name: string | null;
  comment: string;
  created_at: string;
}

interface RawLogRow {
  id: string;
  sprint_id: string;
  sprint_title: string;
  member_code: string;
  display_name: string;
  action: "uploaded" | "replaced" | "deleted";
  file_name: string;
  logged_at: string;
}

/**
 * Fetches full project workspace in a single SQL round-trip, backed by the two-tier cache.
 */
export async function getProjectWorkspace(
  projectCode: string,
  options?: { fresh?: boolean; viewer?: ReviewViewer | null }
) {
  const code = projectCode.toLowerCase();
  const base = await cachedQuery({
    key: `workspace:${code}`,
    tags: [`project:${code}`],
    memoryTtlMs: 15_000,
    bypass: Boolean(options?.fresh),
    fetcher: async () => {
      await ensureSchema();
      const pool = getPool();

      const res = await pool.query(
        `SELECT
           p.id, p.code, p.name, p.description, p.timezone, p.is_archived, p.created_at,
           COALESCE((SELECT SUM(file_size_bytes) FROM submissions), 0)::bigint AS total_storage_bytes,
           COALESCE(
             (SELECT json_agg(m ORDER BY CASE WHEN m.role = 'manager' THEN 0 ELSE 1 END, m.created_at ASC)
              FROM (SELECT id, member_code, display_name, role, created_at FROM members WHERE project_id = p.id) m),
             '[]'::json
           ) AS members,
           COALESCE(
             (SELECT json_agg(sp ORDER BY sp.sprint_number ASC)
              FROM (SELECT id, sprint_number, title, deadline_at, watch_id, is_public, allowed_sources, lock_after_deadline FROM sprints WHERE project_id = p.id) sp),
             '[]'::json
           ) AS sprints,
           COALESCE(
             (SELECT json_agg(sub ORDER BY sub.presentation_order ASC, sub.submitted_at ASC)
              FROM (
                SELECT s.id, s.sprint_id, s.member_id, m.member_code, m.display_name, m.role,
                       s.source_type, s.external_url, s.external_id,
                       s.r2_key, s.file_name, s.content_type, s.file_size_bytes, s.duration_seconds,
                       s.presentation_order, s.note, s.submitted_at
                FROM submissions s
                JOIN members m ON m.id = s.member_id
                JOIN sprints sp ON sp.id = s.sprint_id
                WHERE sp.project_id = p.id
              ) sub),
             '[]'::json
           ) AS submissions,
           COALESCE(
             (SELECT json_agg(lg ORDER BY lg.logged_at DESC)
              FROM (
                SELECT l.id, l.sprint_id, sp.title AS sprint_title, m.member_code, m.display_name,
                       l.action, l.file_name, l.logged_at
                FROM submission_logs l
                JOIN members m ON m.id = l.member_id
                JOIN sprints sp ON sp.id = l.sprint_id
                WHERE sp.project_id = p.id
                ORDER BY l.logged_at DESC
                LIMIT 200
              ) lg),
             '[]'::json
           ) AS logs,
           COALESCE(
             (SELECT json_agg(rv ORDER BY rv.created_at DESC)
              FROM (
                SELECT r.id, r.sprint_id, r.member_id, m.member_code, m.display_name, m.role,
                       r.target_member_id, tm.member_code AS target_member_code, tm.display_name AS target_display_name,
                       r.submission_id, ts.file_name AS submission_file_name,
                       r.comment, r.created_at
                FROM sprint_reviews r
                JOIN members m ON m.id = r.member_id
                LEFT JOIN members tm ON tm.id = r.target_member_id
                LEFT JOIN submissions ts ON ts.id = r.submission_id
                JOIN sprints sp ON sp.id = r.sprint_id
                WHERE sp.project_id = p.id
                ORDER BY r.created_at DESC
              ) rv),
             '[]'::json
           ) AS reviews
         FROM projects p
         WHERE p.code = $1`,
        [code]
      );

      if (res.rowCount === 0) return null;
      const row = res.rows[0];
      const projectTz = isValidTimeZone(row.timezone) ? (row.timezone as string) : DEFAULT_TIMEZONE;
      const timezoneOffset = getTimeZoneShortOffset(projectTz);

      const rawMembers = (row.members || []) as RawMemberRow[];
      const rawSprints = (row.sprints || []) as RawSprintRow[];
      const rawSubs = (row.submissions || []) as RawSubmissionRow[];
      const rawLogs = (row.logs || []) as RawLogRow[];
      const rawReviews = (row.reviews || []) as RawReviewRow[];

      const members: MemberSummary[] = rawMembers.map((m) => ({
        id: m.id,
        memberCode: m.member_code,
        displayName: m.display_name,
        role: m.role,
        createdAt: new Date(m.created_at).toISOString(),
      }));

      const sprints: SprintWorkspaceData[] = rawSprints.map((sp) => {
        const deadlineIso = sp.deadline_at ? new Date(sp.deadline_at).toISOString() : null;
        const sprintSubs: SubmissionItem[] = rawSubs
          .filter((sub) => sub.sprint_id === sp.id)
          .map((sub) => {
            const subIso = new Date(sub.submitted_at).toISOString();
            return {
              id: sub.id,
              sprintId: sub.sprint_id,
              memberId: sub.member_id,
              memberCode: sub.member_code,
              displayName: sub.display_name,
              role: sub.role,
              sourceType: sub.source_type || "r2",
              externalUrl: sub.external_url || "",
              externalId: sub.external_id || "",
              fileName: sub.file_name,
              contentType: sub.content_type,
              fileSizeBytes: Number(sub.file_size_bytes),
              durationSeconds:
                sub.duration_seconds !== null ? Number(sub.duration_seconds) : null,
              presentationOrder: Number(sub.presentation_order),
              note: sub.note || "",
              submittedAt: subIso,
              submittedAtGmt6: formatInTimeZone(subIso, projectTz),
              timingStatus: getTimingStatus(subIso, deadlineIso),
            };
          });

        const subByMember = new Map(sprintSubs.map((s) => [s.memberId, s]));
        const transparencyLedger: TransparencyRow[] = members
          .filter((m) => m.role !== "faculty" || subByMember.has(m.id))
          .map((m) => {
            const sub = subByMember.get(m.id);
            return {
              memberId: m.id,
              memberCode: m.memberCode,
              displayName: m.displayName,
              role: m.role,
              submissionId: sub?.id ?? null,
              sourceType: sub?.sourceType ?? null,
              presentationOrder: sub?.presentationOrder ?? null,
              fileName: sub?.fileName ?? null,
              durationSeconds: sub?.durationSeconds ?? null,
              submittedAt: sub?.submittedAt ?? null,
              submittedAtGmt6: sub ? sub.submittedAtGmt6 : "—",
              timingStatus: sub
                ? sub.timingStatus
                : { label: "Pending submission", state: "missing" },
            };
          });

        const sprintReviews: SprintReviewItem[] = rawReviews
          .filter((r) => r.sprint_id === sp.id)
          .map((r) => {
            const iso = new Date(r.created_at).toISOString();
            return {
              id: r.id,
              sprintId: r.sprint_id,
              memberId: r.member_id,
              memberCode: r.member_code,
              displayName: r.display_name,
              role: r.role,
              targetMemberId: r.target_member_id || null,
              targetMemberCode: r.target_member_code || null,
              targetDisplayName: r.target_display_name || null,
              submissionId: r.submission_id || null,
              submissionFileName: r.submission_file_name || null,
              comment: r.comment,
              createdAt: iso,
              createdAtFormatted: formatInTimeZone(iso, projectTz),
            };
          });

        return {
          id: sp.id,
          sprintNumber: Number(sp.sprint_number),
          title: sp.title,
          deadlineAt: deadlineIso,
          deadlineAtGmt6: formatInTimeZone(deadlineIso, projectTz),
          watchId: sp.watch_id,
          isPublic: Boolean(sp.is_public),
          allowedSources: parseAllowedSources(sp.allowed_sources),
          lockAfterDeadline: Boolean(sp.lock_after_deadline),
          submissions: sprintSubs,
          transparencyLedger,
          reviews: sprintReviews,
        };
      });

      const logs: SubmissionLogEntry[] = rawLogs.map((l) => {
        const iso = new Date(l.logged_at).toISOString();
        return {
          id: l.id,
          sprintId: l.sprint_id,
          sprintTitle: l.sprint_title,
          memberCode: l.member_code,
          displayName: l.display_name,
          action: l.action,
          fileName: l.file_name,
          loggedAt: iso,
          loggedAtGmt6: formatInTimeZone(iso, projectTz),
        };
      });

      return {
        project: {
          id: row.id as string,
          code: row.code as string,
          name: row.name as string,
          description: (row.description as string) || "",
          timezone: projectTz,
          timezoneOffset,
          isArchived: Boolean(row.is_archived),
          createdAt: new Date(row.created_at).toISOString(),
          createdAtGmt6: formatInTimeZone(row.created_at, projectTz),
        },
        members,
        sprints,
        logs,
        storage: {
          usedBytes: Number(row.total_storage_bytes) || 0,
          maxBytes: MAX_OVERALL_STORAGE_BYTES,
        },
      };
    },
  });

  if (!base) return null;
  return {
    ...base,
    sprints: base.sprints.map((sp) => ({
      ...sp,
      reviews: filterReviewsForViewer(sp.reviews, base.project.id, options?.viewer),
    })),
  };
}

async function getCachedWatchPayload(watchId: string, fresh = false) {
  return cachedQuery({
    key: `watch:${watchId}`,
    tags: [`watch:${watchId}`],
    memoryTtlMs: 15_000,
    bypass: fresh,
    fetcher: async () => {
      await ensureSchema();
      const pool = getPool();

      const res = await pool.query(
        `SELECT
           sp.id AS sprint_id, sp.project_id, sp.sprint_number, sp.title,
           sp.deadline_at, sp.watch_id, sp.is_public,
           p.code AS project_code, p.name AS project_name, p.description AS project_description, p.timezone AS project_timezone, p.is_archived AS project_archived,
           COALESCE(
             (SELECT json_agg(m ORDER BY CASE WHEN m.role = 'manager' THEN 0 ELSE 1 END, m.created_at ASC)
              FROM (SELECT id, member_code, display_name, role, created_at FROM members WHERE project_id = sp.project_id) m),
             '[]'::json
           ) AS members,
           COALESCE(
             (SELECT json_agg(sub ORDER BY sub.presentation_order ASC, sub.submitted_at ASC)
              FROM (
                SELECT s.id, s.sprint_id, s.member_id, m.member_code, m.display_name, m.role,
                       s.source_type, s.external_url, s.external_id,
                       s.r2_key, s.file_name, s.content_type, s.file_size_bytes, s.duration_seconds,
                       s.presentation_order, s.note, s.submitted_at
                FROM submissions s
                JOIN members m ON m.id = s.member_id
                WHERE s.sprint_id = sp.id
              ) sub),
             '[]'::json
           ) AS submissions,
           COALESCE(
             (SELECT json_agg(rv ORDER BY rv.created_at DESC)
              FROM (
                SELECT r.id, r.sprint_id, r.member_id, m.member_code, m.display_name, m.role,
                       r.target_member_id, tm.member_code AS target_member_code, tm.display_name AS target_display_name,
                       r.submission_id, ts.file_name AS submission_file_name,
                       r.comment, r.created_at
                FROM sprint_reviews r
                JOIN members m ON m.id = r.member_id
                LEFT JOIN members tm ON tm.id = r.target_member_id
                LEFT JOIN submissions ts ON ts.id = r.submission_id
                WHERE r.sprint_id = sp.id
                ORDER BY r.created_at DESC
              ) rv),
             '[]'::json
           ) AS reviews
         FROM sprints sp
         JOIN projects p ON p.id = sp.project_id
         WHERE sp.watch_id = $1`,
        [watchId]
      );

      if (res.rowCount === 0) return null;
      const sp = res.rows[0];
      const projectTz = isValidTimeZone(sp.project_timezone)
        ? (sp.project_timezone as string)
        : DEFAULT_TIMEZONE;
      const timezoneOffset = getTimeZoneShortOffset(projectTz);
      const deadlineIso = sp.deadline_at ? new Date(sp.deadline_at).toISOString() : null;
      const rawMembers = (sp.members || []) as RawMemberRow[];
      const rawSubs = (sp.submissions || []) as RawSubmissionRow[];
      const rawReviews = (sp.reviews || []) as RawReviewRow[];

      const r2KeyMap: Record<string, string> = {};
      const isPublic = Boolean(sp.is_public);
      const clips: SubmissionItem[] = await Promise.all(
        rawSubs.map(async (sub) => {
          const subIso = new Date(sub.submitted_at).toISOString();
          const sourceType = sub.source_type || "r2";
          if (sourceType === "r2" && sub.r2_key) {
            r2KeyMap[sub.id] = sub.r2_key;
          }
          const videoUrl =
            sourceType === "r2" && sub.r2_key
              ? await getPlayableVideoUrl(sub.r2_key, isPublic)
              : sub.external_url || "";
          return {
            id: sub.id,
            sprintId: sub.sprint_id,
            memberId: sub.member_id,
            memberCode: sub.member_code,
            displayName: sub.display_name,
            role: sub.role,
            sourceType,
            externalUrl: sub.external_url || "",
            externalId: sub.external_id || "",
            fileName: sub.file_name,
            contentType: sub.content_type,
            fileSizeBytes: Number(sub.file_size_bytes),
            durationSeconds:
              sub.duration_seconds !== null ? Number(sub.duration_seconds) : null,
            presentationOrder: Number(sub.presentation_order),
            note: sub.note || "",
            submittedAt: subIso,
            submittedAtGmt6: formatInTimeZone(subIso, projectTz),
            timingStatus: getTimingStatus(subIso, deadlineIso),
            videoUrl,
          };
        })
      );

      const clipByMember = new Map(clips.map((c) => [c.memberId, c]));
      const transparencyLedger: TransparencyRow[] = rawMembers
        .filter((m) => m.role !== "faculty" || clipByMember.has(m.id))
        .map((m) => {
          const clip = clipByMember.get(m.id);
          return {
            memberId: m.id,
            memberCode: m.member_code,
            displayName: m.display_name,
            role: m.role,
            submissionId: clip?.id ?? null,
            sourceType: clip?.sourceType ?? null,
            presentationOrder: clip?.presentationOrder ?? null,
            fileName: clip?.fileName ?? null,
            durationSeconds: clip?.durationSeconds ?? null,
            submittedAt: clip?.submittedAt ?? null,
            submittedAtGmt6: clip ? clip.submittedAtGmt6 : "—",
            timingStatus: clip
              ? clip.timingStatus
              : { label: "Pending submission", state: "missing" },
          };
        });

      const reviews: SprintReviewItem[] = rawReviews.map((r) => {
        const iso = new Date(r.created_at).toISOString();
        return {
          id: r.id,
          sprintId: r.sprint_id,
          memberId: r.member_id,
          memberCode: r.member_code,
          displayName: r.display_name,
          role: r.role,
          targetMemberId: r.target_member_id || null,
          targetMemberCode: r.target_member_code || null,
          targetDisplayName: r.target_display_name || null,
          submissionId: r.submission_id || null,
          submissionFileName: r.submission_file_name || null,
          comment: r.comment,
          createdAt: iso,
          createdAtFormatted: formatInTimeZone(iso, projectTz),
        };
      });

      return {
        watchId: sp.watch_id as string,
        isPublic: Boolean(sp.is_public),
        isArchived: Boolean(sp.project_archived),
        projectId: sp.project_id as string,
        projectCode: sp.project_code as string,
        projectName: sp.project_name as string,
        projectDescription: (sp.project_description as string) || "",
        timezone: projectTz,
        timezoneOffset,
        sprintId: sp.sprint_id as string,
        sprintNumber: Number(sp.sprint_number),
        sprintTitle: sp.title as string,
        deadlineAt: deadlineIso,
        deadlineAtGmt6: formatInTimeZone(deadlineIso, projectTz),
        clips,
        transparencyLedger,
        reviews,
        r2KeyMap,
      };
    },
  });
}

export async function getWatchPresentation(
  watchId: string,
  viewer?: ReviewViewer | null,
  options?: { fresh?: boolean }
) {
  const payload = await getCachedWatchPayload(watchId, Boolean(options?.fresh));
  if (!payload) return null;

  const canView = payload.isPublic || (viewer && viewer.projectId === payload.projectId);
  if (!canView) {
    return {
      authorized: false as const,
      watchId: payload.watchId,
      isPublic: false,
      projectCode: payload.projectCode,
      projectName: payload.projectName,
      sprintTitle: payload.sprintTitle,
    };
  }

  const { r2KeyMap: _omit, reviews, ...publicPayload } = payload;
  return {
    authorized: true as const,
    ...publicPayload,
    reviews: filterReviewsForViewer(reviews, payload.projectId, viewer),
  };
}

export async function getWatchStreamClip(
  watchId: string,
  submissionId: string,
  viewerProjectId?: string | null
) {
  const payload = await getCachedWatchPayload(watchId);
  if (!payload) return null;

  const canView = payload.isPublic || (viewerProjectId && viewerProjectId === payload.projectId);
  if (!canView) {
    return { authorized: false as const };
  }

  const clip = payload.clips.find((c) => c.id === submissionId);
  const r2Key = payload.r2KeyMap[submissionId];
  if (!clip || !r2Key) return null;

  return {
    authorized: true as const,
    isPublic: payload.isPublic,
    r2Key,
    contentType: clip.contentType || "video/mp4",
    fileSizeBytes: clip.fileSizeBytes,
  };
}

export function invalidateProjectAndWatchCache(params: {
  projectCode?: string;
  watchId?: string;
  projectsList?: boolean;
}) {
  const tags: string[] = [];
  if (params.projectCode) tags.push(`project:${params.projectCode.toLowerCase()}`);
  if (params.watchId) tags.push(`watch:${params.watchId}`);
  if (params.projectsList) tags.push("projects:list");
  if (tags.length > 0) invalidateCacheTags(tags);
}

export interface ProjectDirectoryMember {
  id: string;
  memberCode: string;
  displayName: string;
  role: "manager" | "member" | "faculty";
}

export interface ProjectListItem {
  code: string;
  name: string;
  memberCount: number;
  sprintCount: number;
  submissionCount: number;
  isArchived: boolean;
  createdAt: string;
  members: ProjectDirectoryMember[];
}

/**
 * Returns only the projects managed by the signed-in manager along with the
 * associated members (excluding password hashes) for each of those projects.
 */
export async function getManagerProjectList(params: {
  managerMemberCode: string;
  currentProjectId: string;
  fresh?: boolean;
}): Promise<ProjectListItem[]> {
  const normalizedCode = params.managerMemberCode.trim().toLowerCase();
  const currentProjectId = params.currentProjectId;

  return cachedQuery({
    key: `projects:manager:${normalizedCode}:${currentProjectId}`,
    tags: ["projects:list"],
    memoryTtlMs: 15_000,
    bypass: Boolean(params.fresh),
    fetcher: async () => {
      await ensureSchema();
      const pool = getPool();
      const res = await pool.query(
        `SELECT p.id,
                p.code,
                p.name,
                p.is_archived,
                p.created_at,
                COUNT(DISTINCT sp.id)::int AS sprint_count,
                COUNT(DISTINCT sub.id)::int AS submission_count
         FROM projects p
         LEFT JOIN sprints sp ON sp.project_id = p.id
         LEFT JOIN submissions sub ON sub.sprint_id = sp.id
         WHERE p.id = $1
            OR EXISTS (
              SELECT 1
              FROM members mgr
              WHERE mgr.project_id = p.id
                AND mgr.role = 'manager'
                AND LOWER(mgr.member_code) = LOWER($2)
            )
         GROUP BY p.id
         ORDER BY p.created_at DESC
         LIMIT 500`,
        [currentProjectId, normalizedCode]
      );

      if (res.rows.length === 0) {
        return [];
      }

      const projectIds = res.rows.map((r) => r.id as string);
      const membersRes = await pool.query(
        `SELECT project_id, id, member_code, display_name, role
         FROM members
         WHERE project_id = ANY($1::uuid[])
         ORDER BY
           CASE role
             WHEN 'manager' THEN 0
             WHEN 'faculty' THEN 1
             ELSE 2
           END,
           created_at ASC`,
        [projectIds]
      );

      const membersByProject = new Map<string, ProjectDirectoryMember[]>();
      for (const row of membersRes.rows) {
        const pid = row.project_id as string;
        const list = membersByProject.get(pid) ?? [];
        list.push({
          id: row.id as string,
          memberCode: row.member_code as string,
          displayName: row.display_name as string,
          role: row.role as "manager" | "member" | "faculty",
        });
        membersByProject.set(pid, list);
      }

      return res.rows.map((r) => {
        const pid = r.id as string;
        const members = membersByProject.get(pid) ?? [];
        return {
          code: r.code as string,
          name: r.name as string,
          memberCount: members.length,
          sprintCount: Number(r.sprint_count),
          submissionCount: Number(r.submission_count),
          isArchived: Boolean(r.is_archived),
          createdAt: new Date(r.created_at as string).toISOString(),
          members,
        };
      });
    },
  });
}
