import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import DeveloperWorkspace from "@/components/dashboard/DeveloperWorkspace";
import AdminWorkspace from "@/components/dashboard/AdminWorkspace";
import UserView from "@/components/dashboard/UserView";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user as { role?: string; isSecondaryAdmin?: boolean } | undefined;

  if (user?.role === "DEVELOPER") {
    return <DeveloperWorkspace />;
  }

  if (user?.role === "ADMIN" || user?.isSecondaryAdmin) {
    return <AdminWorkspace />;
  }

  return <UserView />;
}
