import { notFound } from "next/navigation";
import { getSession, shouldBypassReadCache } from "@/lib/auth";
import { getProjectWorkspace } from "@/lib/project-queries";
import MemberLoginCard from "@/components/MemberLoginCard";
import ProjectWorkspace from "@/components/ProjectWorkspace";

export const dynamic = "force-dynamic";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const session = await getSession();
  const fresh = await shouldBypassReadCache();
  const workspace = await getProjectWorkspace(code.toLowerCase(), {
    fresh,
    viewer: session,
  });
  if (!workspace) {
    notFound();
  }

  if (!session || session.projectId !== workspace.project.id) {
    return (
      <div className="max-w-[480px] mx-auto px-4 py-14 space-y-4">
        <MemberLoginCard
          defaultProjectCode={workspace.project.code}
          redirectTo={`/project/${workspace.project.code}`}
          heading={`Sign in to ${workspace.project.name}`}
          subtitle={`Enter your assigned member ID and password to upload videos and view ${workspace.project.timezoneOffset} timing transparency.`}
        />
      </div>
    );
  }

  return <ProjectWorkspace initialWorkspace={workspace} currentUser={session} />;
}
