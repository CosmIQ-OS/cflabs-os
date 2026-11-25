import { redirect } from "next/navigation";
import { resolveSession } from "@/modules/identity";
import { getAppPool, readSessionCookie } from "@/shared/http";

export default async function HomePage() {
  const token = await readSessionCookie();
  if (token) {
    try {
      await resolveSession(getAppPool(), token);
      redirect("/dashboard");
    } catch {
      // Invalid/expired session -> fall through to /login
    }
  }
  redirect("/login");
}
