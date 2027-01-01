import { useEffect, useState } from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";

export type PortalRole = "owner" | "manager" | "restocking_employee" | "billing_employee";
export const ROLE_LABEL: Record<PortalRole, string> = {
  owner: "CEO / Owner", manager: "Manager", restocking_employee: "Restocking Employee", billing_employee: "Billing Employee",
};
export const ROLE_HOME: Record<PortalRole, string> = {
  owner: "/dashboard", manager: "/portal", restocking_employee: "/portal", billing_employee: "/pos",
};
const DEMO_ROLE_KEY = "stockwise-demo-portal-role";

export function usePortalRole() {
  const [role, setRole] = useState<PortalRole>(isSupabaseConfigured ? "billing_employee" : "owner");
  const { ready, signedIn, session } = useAuth();
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [approvalStatus, setApprovalStatus] = useState<"pending_email" | "pending_approval" | "approved" | "rejected" | "suspended">(isSupabaseConfigured ? "pending_approval" : "approved");
  const [requestedRole, setRequestedRole] = useState<PortalRole | null>(null);
  useEffect(() => {
    let alive = true;
    if (!isSupabaseConfigured) {
      const sync = () => { const saved = localStorage.getItem(DEMO_ROLE_KEY) as PortalRole | null; if (saved && saved in ROLE_LABEL) setRole(saved); };
      sync(); setApprovalStatus("approved"); window.addEventListener("stockwise-portal-change", sync); setLoading(false);
      return () => window.removeEventListener("stockwise-portal-change", sync);
    }
    if (!ready) { setLoading(true); return () => { alive = false; }; }
    if (!signedIn || !session?.user.id) { setLoading(false); return () => { alive = false; }; }
    setLoading(true);
    (async () => {
      const { data, error } = await getSupabase().from("user_roles").select("role,approval_status,requested_role").eq("user_id", session.user.id).maybeSingle();
      if (alive) {
        if (!error && data?.role && data.role in ROLE_LABEL) {
          setRole(data.role as PortalRole);
          setApprovalStatus((data.approval_status as typeof approvalStatus) ?? "approved");
          setRequestedRole(data.requested_role && data.requested_role in ROLE_LABEL ? data.requested_role as PortalRole : data.role as PortalRole);
        } else {
          // Fail closed: a missing role or unapplied approval migration must never grant a default employee portal.
          setApprovalStatus("pending_approval");
          setRequestedRole(null);
        }
        setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [ready, signedIn, session?.user.id]);
  const switchDemoRole = (next: PortalRole) => {
    if (isSupabaseConfigured) return;
    localStorage.setItem(DEMO_ROLE_KEY, next);
    setRole(next);
    window.dispatchEvent(new Event("stockwise-portal-change"));
  };
  return { role, loading, approvalStatus, requestedRole, switchDemoRole, isDemo: !isSupabaseConfigured };
}

export function allowedPaths(role: PortalRole): string[] {
  if (role === "owner") return ["/dashboard", "/products", "/categories", "/suppliers", "/stock", "/operations", "/alerts", "/purchases", "/sales", "/reports", "/ai", "/settings", "/portal", "/pos"];
  if (role === "manager") return ["/portal", "/products", "/categories", "/suppliers", "/stock", "/operations", "/alerts", "/purchases", "/ai", "/pos"];
  if (role === "restocking_employee") return ["/portal", "/products", "/suppliers", "/stock", "/operations", "/alerts", "/purchases", "/ai"];
  return ["/portal", "/pos", "/sales", "/operations"];
}
