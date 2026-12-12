import { getSession } from "@/lib/auth";
import { getPublicProjectList } from "@/lib/project-queries";
import HomePortal from "@/components/HomePortal";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getSession();
  // Only expose the project list to signed-in members. Guests should not be
  // able to enumerate which projects exist on this instance.
  const projects = session
    ? await getPublicProjectList().catch(() => [])
    : [];
  return <HomePortal session={session} projects={projects} />;
}
