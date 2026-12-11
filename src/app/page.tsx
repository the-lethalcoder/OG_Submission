import { getSession } from "@/lib/auth";
import { getPublicProjectList } from "@/lib/project-queries";
import HomePortal from "@/components/HomePortal";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [session, projects] = await Promise.all([
    getSession(),
    getPublicProjectList().catch(() => []),
  ]);
  return <HomePortal session={session} projects={projects} />;
}
