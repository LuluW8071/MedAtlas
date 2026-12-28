"use client";

import { Eye, EyeOff } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import mark from "@/app/icon.svg";
import { Axolotl } from "@/components/axolotl";
import { ThemeToggle } from "@/components/theme-toggle";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export default function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);
  const [field, setField] = useState<"email" | "password" | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("error")) setError("Google sign-in failed. Try again.");
    fetch(`${apiUrl}/auth/me`, { credentials: "include" })
      .then((response) => {
        if (response.ok) router.replace("/");
      })
      .catch(() => {});
  }, [router]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/auth/${mode}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not authenticate.");
      router.replace("/");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not authenticate.");
    } finally {
      setLoading(false);
    }
  }

  const input =
    "h-11 w-full rounded-lg border border-line bg-surface px-3 text-base outline-none transition-[border-color,box-shadow] hover:border-muted/50 focus:border-ink focus:ring-3 focus:ring-ink/10 sm:text-[15px]";
  const login = mode === "login";
  const mood = field === "password" ? (visible ? "peek" : "shy") : loading ? "thinking" : error ? "sad" : "idle";

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden">
      <div className="contours" aria-hidden="true" />
      <header className="flex h-14 shrink-0 items-center gap-2.5 pl-5 pr-3">
        <Image src={mark} alt="" width={22} height={22} />
        <span className="flex-1 text-[15px] font-semibold tracking-tight">MedAtlas</span>
        <ThemeToggle />
      </header>
      <main className="grid flex-1 place-items-center px-4 pb-[12vh] pt-6">
        <div className="w-full max-w-[24rem]">
          <div className="flex min-h-28 flex-col justify-end pb-6 pr-40">
            <h1 className="text-2xl font-semibold leading-tight tracking-[-0.02em]">{login ? "Welcome back" : "Create an account"}</h1>
            <p className="mt-1 text-sm leading-snug text-muted">{login ? "Sign in to see your chats." : "Your chats are saved to it."}</p>
          </div>
          <div className="relative rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-16px_rgb(0_0_0/0.16)]">
            <Axolotl className="right-5 w-32" mood={mood} gaze={field === "email" ? Math.min(email.length / 32, 1) : undefined} />
            <div className="p-5 sm:p-6">
              <form onSubmit={submit}>
                <label className="block text-sm font-medium" htmlFor="auth-email">Email</label>
                <input id="auth-email" className={`mt-1.5 ${input}`} type="email" autoComplete="email" required maxLength={254} value={email} onFocus={() => setField("email")} onBlur={() => setField(null)} onChange={(event) => setEmail(event.target.value)} />
                <label className="mt-4 block text-sm font-medium" htmlFor="auth-password">Password</label>
                <div className="relative mt-1.5">
                  <input id="auth-password" className={`${input} pr-12`} type={visible ? "text" : "password"} autoComplete={login ? "current-password" : "new-password"} required minLength={8} maxLength={128} aria-describedby={login ? undefined : "password-hint"} value={password} onFocus={() => setField("password")} onBlur={() => setField(null)} onChange={(event) => setPassword(event.target.value)} />
                  <button
                    type="button"
                    aria-pressed={visible}
                    aria-label="Show password"
                    title={visible ? "Hide password" : "Show password"}
                    // Keeps the caret in the field when clicked.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setVisible((value) => !value)}
                    className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg text-muted hover:text-ink"
                  >
                    {visible ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                {!login && <p id="password-hint" className="mt-1.5 text-[13px] text-muted">At least 8 characters</p>}
                {error && <p className="animate-rise mt-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
                <button className="mt-5 h-11 w-full rounded-lg bg-ink text-sm font-medium text-page transition-colors hover:bg-ink/85 disabled:opacity-60" type="submit" disabled={loading}>
                  {loading ? (login ? "Signing in…" : "Creating account…") : login ? "Sign in" : "Create account"}
                </button>
              </form>
              <div className="my-4 flex items-center gap-3 text-xs text-muted">
                <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
              </div>
              <a className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-line text-sm font-medium transition-colors hover:bg-sunken" href={`${apiUrl}/auth/google`}>
                <Image src="/google.svg" alt="" width={16} height={16} />
                Continue with Google
              </a>
            </div>
            <p className="rounded-b-xl border-t border-line bg-sunken/60 px-5 py-1.5 text-center text-sm text-muted">
              {login ? "New to MedAtlas?" : "Already have an account?"}
              <button className="rounded-md px-1.5 py-2 font-medium text-ink underline decoration-muted/50 underline-offset-4 hover:decoration-ink" type="button" onClick={() => { setMode(login ? "signup" : "login"); setError(""); }}>
                {login ? "Create an account" : "Sign in"}
              </button>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
