"use client";

import { useEffect } from "react";
import { SessionProvider, signOut, useSession } from "next-auth/react";
import { usePathname } from "next/navigation";

function SessionExpiryWatcher() {
  const { data: session, status } = useSession();
  const pathname = usePathname();

  useEffect(() => {
    if (status !== "authenticated") return;
    const expired = (session as unknown as { expired?: boolean })?.expired;
    const sessionExpiresAt = (
      session?.user as unknown as { sessionExpiresAt?: number } | undefined
    )?.sessionExpiresAt;

    if (expired || !session?.user) {
      if (pathname !== "/login") {
        signOut({ callbackUrl: "/login?expired=1" });
      }
      return;
    }

    if (sessionExpiresAt) {
      const remaining = sessionExpiresAt - Date.now();
      if (remaining <= 0) {
        signOut({ callbackUrl: "/login?expired=1" });
        return;
      }
      const timer = setTimeout(() => {
        signOut({ callbackUrl: "/login?expired=1" });
      }, Math.min(remaining, 2_147_000_000));
      return () => clearTimeout(timer);
    }
  }, [session, status, pathname]);

  return null;
}

export const NextAuthProvider = ({ children }: { children: React.ReactNode }) => {
  return (
    <SessionProvider refetchInterval={5 * 60} refetchOnWindowFocus={true}>
      <SessionExpiryWatcher />
      {children}
    </SessionProvider>
  );
};
