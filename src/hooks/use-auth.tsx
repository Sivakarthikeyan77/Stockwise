import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

interface AuthState {
  session: Session | null;
  ready: boolean;
  signedIn: boolean;
  /** True when no database is connected and the app runs on in-browser sample data. */
  demo: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (fullName: string, email: string, password: string, requestedRole: "manager" | "restocking_employee" | "billing_employee") => Promise<{ needsEmailConfirmation: boolean }>;
  enterDemo: () => void;
  signOut: () => Promise<void>;
  changePassword: (password: string) => Promise<void>;
}

const DEMO_KEY = "stockwise-demo";
const noop = async () => {};
const Ctx = createContext<AuthState>({
  session: null, ready: false, signedIn: false, demo: !isSupabaseConfigured,
  signIn: noop, signUp: async () => ({ needsEmailConfirmation: true }), enterDemo: () => {}, signOut: noop, changePassword: noop,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [demoIn, setDemoIn] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setDemoIn(sessionStorage.getItem(DEMO_KEY) === "1");
      setReady(true);
      return;
    }
    const sb = getSupabase();
    const { data } = sb.auth.onAuthStateChange((_e, s) => { setSession(s); setReady(true); });
    sb.auth.getSession().then(({ data: d }) => { setSession(d.session); setReady(true); });
    return () => data.subscription.unsubscribe();
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await getSupabase().auth.signInWithPassword({ email, password });
    if (error) {
      throw new Error(/invalid login/i.test(error.message) ? "Incorrect email or password" : error.message);
    }
  }, []);

  const signUp = useCallback(async (fullName: string, email: string, password: string, requestedRole: "manager" | "restocking_employee" | "billing_employee") => {
    if (!isSupabaseConfigured) throw new Error("Connect Supabase before creating employee accounts");
    const { data, error } = await getSupabase().auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName.trim(), requested_role: requestedRole } },
    });
    if (error) throw new Error(error.message);
    if (data.session) setSession(data.session);
    return { needsEmailConfirmation: !data.session };
  }, []);

  const enterDemo = useCallback(() => {
    if (isSupabaseConfigured) return;
    sessionStorage.setItem(DEMO_KEY, "1");
    setDemoIn(true);
  }, []);

  const signOut = useCallback(async () => {
    if (isSupabaseConfigured) await getSupabase().auth.signOut();
    else {
      sessionStorage.removeItem(DEMO_KEY);
      setDemoIn(false);
    }
    qc.clear();
  }, [qc]);

  const changePassword = useCallback(async (password: string) => {
    if (!isSupabaseConfigured) throw new Error("Connect the database to manage passwords");
    const { error } = await getSupabase().auth.updateUser({ password });
    if (error) throw new Error(error.message);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session, ready, demo: !isSupabaseConfigured,
      signedIn: isSupabaseConfigured ? session !== null : demoIn,
      signIn, signUp, enterDemo, signOut, changePassword,
    }),
    [session, ready, demoIn, signIn, signUp, enterDemo, signOut, changePassword],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
