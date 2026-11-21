"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase"; 
import { readStoredConfig } from "@/lib/config";

export default function Login() {
  const router = useRouter();
  const [isLogin, setIsLogin] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  
  // States for UI feedback
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    // A backend is required; a finished setup is not. This screen is part of
    // the setup flow now.
    if (!readStoredConfig() || !supabase) {
      router.replace("/setup");
      return;
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.replace("/");
    });
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg("");

    // The Supabase trick: Convert username to a fake email
    const fakeEmail = `${username.toLowerCase().replace(/\s+/g, '')}@example.com`;

    try {
      if (isLogin) {
        // LOG IN
        const { error } = await supabase.auth.signInWithPassword({
          email: fakeEmail,
          password,
        });
        if (error) throw error;
      } else {
        // SIGN UP
        const { data, error } = await supabase.auth.signUp({
          email: fakeEmail,
          password,
          options: {
            data: {
              username: username, // Save the real username in metadata
            },
          },
        });
        if (error) throw error;

        // With "Confirm email" still on, signUp returns no session and this
        // page would bounce back with no explanation.
        if (!data.session) {
          setErrorMsg(
            "Account created, but this citadel still requires email confirmation. Ask its owner to turn it off."
          );
          return;
        }
      }

      // If successful, go to the main chat UI
      router.replace("/");
      
    } catch (error: any) {
      // Show the error message (e.g., "Invalid login credentials")
      setErrorMsg(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div 
      className="flex h-screen w-full bg-app font-sans overflow-hidden"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* LEFT SIDE: The Form */}
      <div className="flex-1 flex flex-col items-center justify-center p-8 relative">
        <div 
          className="absolute top-0 left-0 right-0 h-12" 
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties} 
        />

        <div 
          className="w-full max-w-md"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <div className="mb-10 text-left">
            <h2 className="text-3xl font-bold text-main mb-2">
              {isLogin ? "Welcome back." : "Create an account."}
            </h2>
            <p className="text-muted">
              {isLogin ? "Enter your credentials to access citadel." : "Join your friends in the citadel."}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            
            {/* Error Message Display */}
            {errorMsg && (
              <div className="bg-red-500/10 border border-red-500/50 text-red-400 px-4 py-3 rounded-lg text-sm">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">
                Username
              </label>
              <input 
                type="text" 
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-input text-main px-4 py-3.5 rounded-lg border border-subtle focus:outline-none focus:border-accent transition-colors"
                placeholder="Your username"
                required
                disabled={isLoading}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">
                Password
              </label>
              <input 
                type="password" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-input text-main px-4 py-3.5 rounded-lg border border-subtle focus:outline-none focus:border-accent transition-colors"
                placeholder="••••••••"
                required
                disabled={isLoading}
              />
            </div>

            <button 
              type="submit" 
              disabled={isLoading}
              className="w-full bg-accent hover:opacity-90 disabled:opacity-50 text-white font-semibold py-3.5 rounded-lg transition-all duration-75 mt-2 flex items-center justify-center"
            >
              {isLoading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                isLogin ? "Log In" : "Sign Up"
              )}
            </button>
          </form>

          <div className="mt-8 text-sm text-muted">
            {isLogin ? "Need an account? " : "Already have an account? "}
            <button 
              onClick={() => {
                setIsLogin(!isLogin);
                setErrorMsg("");
              }} 
              className="text-accent hover:underline font-medium"
              disabled={isLoading}
            >
              {isLogin ? "Register" : "Log In"}
            </button>
          </div>
        </div>
      </div>

      {/* RIGHT SIDE: Branding */}
      <div className="hidden md:flex w-1/2 bg-sidebar flex-col items-center justify-center relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-accent/5 rounded-full blur-3xl" />
        
        <div className="relative z-10 flex flex-col items-center">
          <img 
            src="/images/logo.png" 
            alt="citadel Logo" 
            className="w-40 h-40 object-contain mb-6" 
          />
          <h1 className="text-5xl font-brand font-bold text-main tracking-[0.2em]">citadel</h1>
        </div>
      </div>
    </div>
  );
}