import { getSession } from "@/lib/auth";
import { getManagerProjectList } from "@/lib/project-queries";
import HomePortal from "@/components/HomePortal";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getSession();
  // Only signed-in project managers can view the projects directory (scoped to
  // projects they created/manage and their associated members). Members,
  // faculty, and guests receive no directory data.
  const projects =
    session && session.role === "manager"
      ? await getManagerProjectList({
          managerMemberCode: session.memberCode,
          currentProjectId: session.projectId,
        }).catch(() => [])
      : [];
  return <HomePortal session={session} projects={projects} />;
}
