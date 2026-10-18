"use client";

import { useState } from "react";
import { Hash } from "lucide-react";

export default function Login() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // We will add Supabase logic here next
    console.log("Submit", { isLogin, email, password, username });
  };

  return (
    <div className="flex h-screen w-full bg-app items-center justify-center font-sans">
      
      {/* Login Card */}
      <div className="w-[440px] bg-sidebar p-10 rounded-2xl border border-subtle shadow-2xl">
        
        {/* Header */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-16 h-16 bg-accent rounded-2xl flex items-center justify-center mb-6 shadow-lg shadow-accent/20">
            <Hash className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-main">
            {isLogin ? "Welcome back!" : "Create an account"}
          </h1>
          <p className="text-muted mt-2 text-base">
            {isLogin ? "We're so excited to see you again" : "Join the Citadel"}
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-5">
          
          {/* Username (Only for Register) */}
          {!isLogin && (
            <div>
              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">
                Username
              </label>
              <input 
                type="text" 
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent transition-colors"
                placeholder="Your username"
                required={!isLogin}
              />
            </div>
          )}

          {/* Email */}
          <div>
            <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">
              Email
            </label>
            <input 
              type="email" 
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent transition-colors"
              placeholder="you@example.com"
              required
            />
          </div>

          {/* Password */}
          <div>
            <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">
              Password
            </label>
            <input 
              type="password" 
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent transition-colors"
              placeholder="••••••••"
              required
            />
          </div>

          {/* Submit Button */}
          <button 
            type="submit" 
            className="w-full bg-accent hover:bg-blue-500 text-white font-semibold py-3 rounded-lg transition-colors mt-2"
          >
            {isLogin ? "Log In" : "Sign Up"}
          </button>
        </form>

        {/* Toggle */}
        <div className="mt-6 text-sm text-muted">
          {isLogin ? "Need an account? " : "Already have an account? "}
          <button 
            onClick={() => setIsLogin(!isLogin)} 
            className="text-accent hover:underline font-medium"
          >
            {isLogin ? "Register" : "Log In"}
          </button>
        </div>

      </div>
    </div>
  );
}