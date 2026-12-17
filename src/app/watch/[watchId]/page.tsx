import { notFound } from "next/navigation";
import { getSession, shouldBypassReadCache } from "@/lib/auth";
import { getWatchPresentation } from "@/lib/project-queries";
import MemberLoginCard from "@/components/MemberLoginCard";
import UnifiedSprintPlayer from "@/components/UnifiedSprintPlayer";

export const dynamic = "force-dynamic";

export default async function WatchPage({
  params,
}: {
  params: Promise<{ watchId: string }>;
}) {
  const { watchId } = await params;
  const session = await getSession();
  const fresh = await shouldBypassReadCache();
  const data = await getWatchPresentation(watchId, session, { fresh });

  if (!data) {
    notFound();
  }

  if (!data.authorized) {
    return (
      <div className="max-w-[500px] mx-auto px-4 py-12 space-y-5">
        <div className="win-window">
          <div className="win-titlebar">
            <span>Access Notice</span>
          </div>
          <div className="p-4 space-y-1.5">
            <h1 className="text-base font-bold text-[var(--text)]">Private sprint presentation</h1>
            <p className="text-sm" style={{ color: "var(--muted)" }}>
              <strong>{data.projectName}</strong> ({data.sprintTitle}) has been set to private by the
              project manager. Sign in as a project member to watch.
            </p>
          </div>
        </div>

        <MemberLoginCard
          defaultProjectCode={data.projectCode}
          redirectTo={`/watch/${watchId}`}
          heading="Sign in to watch"
          subtitle="Enter your project member ID and password."
        />
      </div>
    );
  }

  const isSameProject = Boolean(session && session.projectId === data.projectId);

  return (
    <UnifiedSprintPlayer
      watchId={data.watchId}
      sprintId={data.sprintId}
      isPublic={data.isPublic}
      isArchived={data.isArchived}
      projectCode={data.projectCode}
      projectName={data.projectName}
      projectDescription={data.projectDescription}
      timezone={data.timezone}
      timezoneOffset={data.timezoneOffset}
      sprintTitle={data.sprintTitle}
      deadlineAtGmt6={data.deadlineAtGmt6}
      clips={data.clips}
      transparencyLedger={data.transparencyLedger}
      reviews={data.reviews}
      isMemberViewer={isSameProject}
      viewerRole={isSameProject ? session?.role ?? null : null}
      viewerMemberId={isSameProject ? session?.memberId ?? null : null}
    />
  );
}
