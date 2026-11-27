import { cache } from "react";
import { redirect } from "next/navigation";
import { resolveSession, type AuthenticatedContext } from "@/modules/identity";
import { getAppPool, readSessionCookie } from "@/shared/http";

/**
 * Request-deduplicated session resolver for Next.js Server Components.
 * Sharing this across `(app)/layout.tsx` and nested `page.tsx` files ensures
 * `resolveSession` runs at most once per navigation request.
 */
export const requireSessionContext = cache(
  async (): Promise<AuthenticatedContext> => {
    const token = await readSessionCookie();
    if (!token) redirect("/login");

    try {
      return await resolveSession(getAppPool(), token);
    } catch {
      redirect("/login");
    }
  },
);
