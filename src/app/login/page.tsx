import { redirect } from "next/navigation";

export default async function LoginRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  if (params?.next && params.next.startsWith("/")) {
    redirect(`/signin?next=${encodeURIComponent(params.next)}`);
  }
  redirect("/signin");
}
