import { redirect } from "next/navigation";
import { getCurrentSessionUser } from "@/lib/auth";
import { roleHomePath } from "@/lib/api-client";

export const dynamic = "force-dynamic";

/**
 * Login-first root route:
 * - Signed-out visitors are redirected server-side straight to /signin.
 * - Signed-in users are redirected server-side straight to their role dashboard.
 */
export default async function RootEntryPage() {
  const user = await getCurrentSessionUser();
  if (!user) {
    redirect("/signin");
  }
  redirect(roleHomePath(user.role, user.aiSegregationAccess));
}
