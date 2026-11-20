"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { isSetupComplete } from "@/lib/config";
import { Loader2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";

export default function Home() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    // Hard gate: nothing inside the app runs until setup finished on this
    // computer. No skip, no "later".
    if (!isSetupComplete() || !supabase) {
      router.replace("/setup");
      return;
    }

    // Check active session
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        router.push("/login");
      } else {
        setUser(session.user);
      }
      setLoading(false);
    });

    // Listen for logout events
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) router.push("/login");
      else setUser(session.user);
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