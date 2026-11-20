"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { isSetupComplete, isSetupVerified, readStoredConfig } from "@/lib/config";
import { Loader2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";

export default function Home() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    const config = readStoredConfig();

    // Hard gate, in order: a backend, a finished setup, a session, and the
    // one-time voice/upload check. Nothing inside the app runs before all four.
    if (!config || !isSetupComplete() || !supabase) {
      router.replace("/setup");
      return;
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        router.replace("/login");
        return;
      }
      if (!isSetupVerified()) {
        router.replace("/setup/check");
        return;
      }
      setUser(session.user);
      setLoading(false);
    });

    // Listen for logout events
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        router.replace("/login");
      } else if (!isSetupVerified()) {
        router.replace("/setup/check");
      } else {
        setUser(session.user);
      }
    });

    return () => subscription.unsubscribe();
  }, [router]);

  if (loading) {
    return (
      <div className="flex h-screen w-full bg-app items-center justify-center">
        <Loader2 className="w-10 h-10 text-accent animate-spin" />
      </div>
    );
  }

  if (!user) return null; // Will redirect in useEffect

  return <AppShell user={user} />;
}