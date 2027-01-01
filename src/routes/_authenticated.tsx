import { Outlet, createFileRoute, useNavigate, useLocation } from "@tanstack/react-router";
import { useEffect } from "react";
import { AppShell } from "@/components/app/AppShell";
import { LoadingBlock } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { allowedPaths, ROLE_HOME, usePortalRole } from "@/lib/portals";

export const Route = createFileRoute("/_authenticated")({ component: AuthenticatedLayout });
function AuthenticatedLayout() {
  const { ready, signedIn, signOut } = useAuth();
  const { role, loading: roleLoading, approvalStatus, requestedRole } = usePortalRole();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (ready && !signedIn) void navigate({ to: "/login", replace: true });
    else if (ready && signedIn && !roleLoading && !allowedPaths(role).includes(pathname)) void navigate({ to: ROLE_HOME[role] as never, replace: true });
  }, [ready, signedIn, role, roleLoading, pathname, navigate]);
  if (!ready || !signedIn || roleLoading) return <div className="grid min-h-screen place-items-center bg-background"><LoadingBlock label="Checking your session and portal permissions…" /></div>;
  if (approvalStatus !== "approved") return <div className="grid min-h-screen place-items-center bg-background p-6"><div className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-sm"><p className="text-xs font-semibold uppercase tracking-wider text-primary">StockWise account review</p><h1 className="mt-2 text-2xl font-semibold">{approvalStatus === "pending_email" ? "Awaiting CEO approval" : approvalStatus === "rejected" ? "Registration not approved" : approvalStatus === "suspended" ? "Account suspended" : "Awaiting approval"}</h1><p className="mt-3 text-sm text-muted-foreground">{approvalStatus === "pending_email" ? "Your registration is waiting for CEO review. Email verification is not required for this workflow." : approvalStatus === "rejected" ? "Your portal request was not approved. Contact the shop CEO for more information." : approvalStatus === "suspended" ? "Your access is currently suspended. Contact the shop CEO." : `Your ${requestedRole ? requestedRole.replaceAll("_", " ") : "requested"} portal is locked until the CEO reviews and approves your registration request.`}</p><Button className="mt-5" variant="outline" onClick={() => { void signOut().then(() => navigate({ to: "/login", replace: true })); }}>Sign out</Button></div></div>;
  if (!allowedPaths(role).includes(pathname)) return <div className="grid min-h-screen place-items-center bg-background"><LoadingBlock label="Opening your assigned portal…" /></div>;
  return <AppShell><Outlet /></AppShell>;
}
