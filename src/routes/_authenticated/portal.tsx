import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity, BarChart3, Boxes, ClipboardList, Package, Receipt,
  ShieldCheck, ShoppingCart, Truck, Users, Wallet,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InventoryGate } from "@/components/app/InventoryGate";
import { KpiCard, PageHeader, Panel } from "@/components/app/ui-bits";
import { adminQuery } from "@/lib/api";
import { pageHead } from "@/lib/head";
import { ROLE_LABEL, usePortalRole, type PortalRole } from "@/lib/portals";
import type { InventoryData } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/portal")({
  head: () => pageHead("Portal Workspace", "Role-specific StockWise workspace."),
  component: Page,
});

const portalActions = {
  owner: [
    { to: "/dashboard", label: "Executive dashboard", detail: "Business-wide performance", icon: BarChart3 },
    { to: "/products", label: "Product catalogue", detail: "Products, pricing and stock", icon: Package },
    { to: "/purchases", label: "Purchasing", detail: "Supplier receipts and costs", icon: ShoppingCart },
    { to: "/sales", label: "Sales & bills", detail: "Transactions and bill history", icon: Receipt },
    { to: "/reports", label: "Business analytics", detail: "Trends and profitability", icon: Activity },
    { to: "/ai", label: "StockWise AI & OCR", detail: "Document reading and review", icon: ShieldCheck },
    { to: "/settings", label: "Business settings", detail: "Configuration and safeguards", icon: ClipboardList },
  ],
  manager: [
    { to: "/products", label: "Products & stock", detail: "Daily inventory operations", icon: Package },
    { to: "/categories", label: "Categories", detail: "Organise the catalogue", icon: ClipboardList },
    { to: "/suppliers", label: "Suppliers", detail: "Supplier directory", icon: Truck },
    { to: "/stock", label: "Stock control", detail: "Movements and adjustments", icon: Boxes },
    { to: "/alerts", label: "Low stock alerts", detail: "Items needing attention", icon: Activity },
    { to: "/purchases", label: "Purchases", detail: "Receive and verify stock", icon: ShoppingCart },
    { to: "/pos", label: "Bill Mate oversight", detail: "Open operational checkout", icon: Receipt },
    { to: "/ai", label: "StockWise AI & OCR", detail: "Review supplier documents", icon: ShieldCheck },
  ],
  restocking_employee: [
    { to: "/purchases", label: "Receive stock", detail: "Record verified deliveries", icon: ShoppingCart },
    { to: "/ai", label: "Invoice OCR intake", detail: "Read and review invoice images", icon: ShieldCheck },
    { to: "/products", label: "Product catalogue", detail: "Look up existing products", icon: Package },
    { to: "/suppliers", label: "Suppliers", detail: "Find supplier details", icon: Truck },
    { to: "/stock", label: "Stock control", detail: "Check quantities and movements", icon: ClipboardList },
  ],
  billing_employee: [
    { to: "/pos", label: "Launch Bill Mate", detail: "Scan items and create a bill", icon: Receipt },
    { to: "/sales", label: "Bill history", detail: "Review completed transactions", icon: ClipboardList },
  ],
} as const;

function Page() {
  const { role, isDemo, switchDemoRole } = usePortalRole();
  const { data: admin } = useQuery(adminQuery);
  const name = admin?.full_name || admin?.email?.split("@")[0] || "Team member";
  return (
    <InventoryGate>
      {(data, currency) => (
        <div className="grid gap-5">
          <PageHeader
            title={`${ROLE_LABEL[role]} Portal`}
            description={welcomeLine[role](name)}
            actions={isDemo ? (
              <select aria-label="Preview portal role" className="h-9 rounded-md border bg-background px-3 text-sm" value={role} onChange={(event) => switchDemoRole(event.target.value as typeof role)}>
                <option value="owner">Preview Owner Portal</option>
                <option value="manager">Preview Manager Portal</option>
                <option value="restocking_employee">Preview Restocking Portal</option>
                <option value="billing_employee">Preview Billing Portal</option>
              </select>
            ) : undefined}
          />
          {role === "owner" && <OwnerWorkspace data={data} currency={currency} />}
          {role === "manager" && <ManagerWorkspace data={data} />}
          {role === "restocking_employee" && <RestockingWorkspace data={data} />}
          {role === "billing_employee" && <BillingWorkspace data={data} currency={currency} />}
          {role === "owner" && <PortalAccessPanel isDemo={isDemo} />}
        </div>
      )}
    </InventoryGate>
  );
}

const welcomeLine = {
  owner: (name: string) => `Welcome, ${name}. Monitor the whole shop, review performance and manage business controls.`,
  manager: (name: string) => `Welcome, ${name}. Coordinate stock, purchasing and the daily shop workflow.`,
  restocking_employee: (name: string) => `Welcome, ${name}. Your workspace is focused on accurate receiving and inventory updates.`,
  billing_employee: (name: string) => `Welcome, ${name}. Your checkout workspace is ready for customer billing.`,
};

function OwnerWorkspace({ data, currency }: { data: InventoryData; currency: string }) {
  const units = data.products.reduce((sum, product) => sum + product.quantity, 0);
  const inventoryValue = data.products.reduce((sum, product) => sum + product.quantity * product.purchase_price, 0);
  const lowStock = data.products.filter((product) => product.quantity <= product.min_stock).length;
  return <>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard label="Products tracked" value={String(data.products.length)} icon={Package} />
      <KpiCard label="Units on hand" value={units.toLocaleString("en-IN")} icon={Boxes} />
      <KpiCard label="Inventory cost value" value={formatCurrency(inventoryValue, currency)} icon={Wallet} />
      <KpiCard label="Low / out of stock" value={String(lowStock)} icon={Activity} tone={lowStock ? "warning" : "success"} />
    </div>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
      <ActionGrid role="owner" />
      <Panel title="Business snapshot" description="Current records across the shared inventory database.">
        <div className="grid grid-cols-2 gap-3">
          <Snapshot label="Sales recorded" value={data.sales.length} />
          <Snapshot label="Purchase records" value={data.purchases.length} />
          <Snapshot label="Suppliers" value={data.suppliers.length} />
          <Snapshot label="Stock movements" value={data.movements.length} />
        </div>
        <p className="mt-4 text-xs text-muted-foreground">Use Business Analytics for deeper sales, margin and inventory trend analysis.</p>
        <Button asChild className="mt-3" variant="outline"><Link to="/reports">Open analytics</Link></Button>
      </Panel>
    </div>
  </>;
}

function ManagerWorkspace({ data }: { data: InventoryData }) {
  const lowStock = data.products.filter((product) => product.quantity <= product.min_stock);
  const units = data.products.reduce((sum, product) => sum + product.quantity, 0);
  return <>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard label="Units to oversee" value={units.toLocaleString("en-IN")} icon={Boxes} />
      <KpiCard label="Items needing attention" value={String(lowStock.length)} icon={Activity} tone={lowStock.length ? "warning" : "success"} />
      <KpiCard label="Purchases logged" value={String(data.purchases.length)} icon={ShoppingCart} />
      <KpiCard label="Suppliers" value={String(data.suppliers.length)} icon={Truck} />
    </div>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
      <ActionGrid role="manager" />
      <Panel title="Operations attention" description="Stock items at or below their configured minimum.">
        {lowStock.length ? <div className="space-y-3">{lowStock.slice(0, 5).map((product) => <div key={product.id} className="flex items-center justify-between gap-3 text-sm"><div className="min-w-0"><p className="truncate font-medium">{product.name}</p><p className="text-xs text-muted-foreground">SKU {product.sku}</p></div><span className="shrink-0 rounded-md bg-warning/15 px-2 py-1 text-xs font-semibold">{product.quantity} left</span></div>)}<Button asChild size="sm" variant="outline"><Link to="/alerts">Review all alerts</Link></Button></div> : <p className="text-sm text-muted-foreground">No products are currently below their minimum stock level.</p>}
      </Panel>
    </div>
    <Panel title="Team oversight" description="Employee registrations and portal access are reviewed and controlled by the CEO.">
      <div className="flex items-start gap-3 text-sm"><Users className="mt-0.5 size-5 text-primary"/><p className="text-muted-foreground">Employee registrations and portal access are reviewed and controlled by the CEO. Contact the CEO if your team access needs to change.</p></div>
    </Panel>
  </>;
}

function RestockingWorkspace({ data }: { data: InventoryData }) {
  const lowStock = data.products.filter((product) => product.quantity <= product.min_stock).length;
  return <>
    <div className="grid gap-3 sm:grid-cols-3">
      <KpiCard label="Products to receive against" value={String(data.products.length)} icon={Package} />
      <KpiCard label="Low-stock products" value={String(lowStock)} icon={Activity} tone={lowStock ? "warning" : "success"} />
      <KpiCard label="Suppliers available" value={String(data.suppliers.length)} icon={Truck} />
    </div>
    <Panel title="Receiving workflow" description="Follow the receiving sequence to keep stock records accurate.">
      <div className="grid gap-3 md:grid-cols-3">
        <WorkflowStep number="01" title="Read the invoice" description="Upload supplier invoice images and correct OCR text where needed." />
        <WorkflowStep number="02" title="Verify every row" description="Match products and check quantities, unit costs and supplier details." />
        <WorkflowStep number="03" title="Post the receipt" description="Stock increases only after the reviewed purchase is approved." />
      </div>
      <Button asChild className="mt-4"><Link to="/ai">Open invoice OCR intake</Link></Button>
      <Button asChild className="ml-2 mt-4" variant="outline"><Link to="/purchases">Open receiving records</Link></Button>
    </Panel>
    <ActionGrid role="restocking_employee" />
  </>;
}

function BillingWorkspace({ data, currency }: { data: InventoryData; currency: string }) {
  const today = localISODate();
  const todayBills = data.sales.filter((sale) => sale.sale_date?.slice(0, 10) === today);
  const todayTotal = todayBills.reduce((sum, sale) => sum + sale.total, 0);
  return <>
    <div className="grid gap-3 sm:grid-cols-3">
      <KpiCard label="Bills today" value={String(todayBills.length)} icon={Receipt} />
      <KpiCard label="Sales value today" value={formatCurrency(todayTotal, currency)} icon={Wallet} />
      <KpiCard label="Bills in history" value={String(data.sales.length)} icon={ClipboardList} />
    </div>
    <Panel title="Bill Mate checkout" description="A focused billing desk for fast product lookup, barcode scanning and transaction completion.">
      <div className="flex flex-col gap-4 rounded-lg border bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3"><span className="grid size-11 place-items-center rounded-lg bg-primary/10 text-primary"><Receipt className="size-5"/></span><div><p className="font-semibold">Ready for the next bill</p><p className="mt-1 text-sm text-muted-foreground">Scan a barcode or search the catalogue. Customer details remain optional.</p></div></div>
        <Button asChild size="lg"><Link to="/pos">Launch Bill Mate <span aria-hidden>→</span></Link></Button>
      </div>
    </Panel>
    <Panel title="Billing tasks" description="Only checkout and bill-history tools are available in this portal.">
      <ActionGrid role="billing_employee" />
    </Panel>
  </>;
}

function ActionGrid({ role }: { role: keyof typeof portalActions }) {
  return <Panel title={role === "owner" ? "Business control centre" : role === "manager" ? "Operations workspace" : role === "restocking_employee" ? "Inventory tools" : "Billing tools"}>
    <div className="grid gap-3 sm:grid-cols-2">{portalActions[role].map((item) => { const Icon = item.icon; return <Link key={item.to} to={item.to as never} className="group flex min-w-0 items-center gap-3 rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon className="size-5"/></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.label}</span><span className="mt-0.5 block text-xs text-muted-foreground">{item.detail}</span></span><span className="text-muted-foreground transition-transform group-hover:translate-x-1" aria-hidden>→</span></Link>; })}</div>
  </Panel>;
}

function Snapshot({ label, value }: { label: string; value: number }) {
  return <div className="rounded-md bg-muted/40 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value.toLocaleString("en-IN")}</p></div>;
}

function WorkflowStep({ number, title, description }: { number: string; title: string; description: string }) {
  return <div className="rounded-lg border p-3"><span className="text-xs font-bold tracking-widest text-primary">STEP {number}</span><p className="mt-2 text-sm font-semibold">{title}</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p></div>;
}

function formatCurrency(value: number, currency: string) {
  try { return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
  catch { return `${currency} ${Math.round(value).toLocaleString("en-IN")}`; }
}

function localISODate() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function PortalAccessPanel({ isDemo }: { isDemo: boolean }) {
  const [nextRole, setNextRole] = useState<"manager" | "restocking_employee" | "billing_employee">("billing_employee");
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const queryClient = useQueryClient();
  const roster = useQuery({
    queryKey: ["portal-users"],
    enabled: !isDemo && isSupabaseConfigured,
    queryFn: async () => {
      const supabase = getSupabase();
      const [rolesResult, profilesResult] = await Promise.all([
        supabase.from("user_roles").select("user_id,role,requested_role,approval_status,assigned_at"),
        supabase.from("admins").select("id,full_name,email"),
      ]);
      if (rolesResult.error) throw new Error(rolesResult.error.message);
      if (profilesResult.error) throw new Error(profilesResult.error.message);
      const profiles = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
      return (rolesResult.data ?? []).map((record) => {
        const profile = profiles.get(record.user_id);
        return {
          userId: record.user_id,
          role: record.role as PortalRole,
          name: profile?.full_name || profile?.email || "Invited team member",
          email: profile?.email || "",
          assignedAt: record.assigned_at,
          requestedRole: (record.requested_role || record.role) as PortalRole,
          approvalStatus: (record.approval_status || "approved") as string,
        };
      }).sort((a, b) => a.name.localeCompare(b.name));
    },
  });
  const inviteEmployee = async () => {
    if (!inviteName.trim() || !/^\S+@\S+\.\S+$/.test(inviteEmail.trim())) { toast.error("Enter the employee's full name and a valid email address."); return; }
    setInviting(true);
    try {
      const { data, error } = await getSupabase().functions.invoke("invite-employee", { body: { full_name: inviteName.trim(), email: inviteEmail.trim(), requested_role: nextRole } });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Invitation failed");
      toast.success("Invitation sent. CEO approval is still required before portal access.");
      setInviteName(""); setInviteEmail("");
      await queryClient.invalidateQueries({ queryKey: ["portal-users"] });
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not send invitation. Deploy the invite-employee Edge Function first."); }
    finally { setInviting(false); }
  };

  return <Panel title="Team portal access">
    <p className="mb-3 text-sm text-muted-foreground">Review employee registration requests and control access to the appropriate workspaces.</p>
    {isDemo || !isSupabaseConfigured ? <p className="text-sm text-muted-foreground">Demo mode: use the portal preview selector to inspect all four role workspaces. Live employee access requires CEO approval after registration.</p> : <>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pending registrations</p><span className="text-xs text-muted-foreground">{roster.data?.filter((employee) => employee.approvalStatus === "pending_approval").length ?? 0} awaiting review</span></div>
        {roster.data?.filter((employee) => employee.approvalStatus === "pending_approval").map((employee) => <PendingRegistrationRow key={employee.userId} employee={employee} onUpdated={() => void queryClient.invalidateQueries({ queryKey: ["portal-users"] })} />)}
        <div className="flex items-center justify-between gap-2 border-t pt-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Employee accounts</p><span className="text-xs text-muted-foreground">{roster.data?.filter((employee) => ["approved", "suspended"].includes(employee.approvalStatus)).length ?? 0} accounts</span></div>
        {roster.isLoading ? <p className="py-3 text-sm text-muted-foreground">Loading team roster…</p> : roster.error ? <p className="py-3 text-sm text-destructive">Could not load team roster: {roster.error.message}</p> : roster.data?.filter((employee) => ["approved", "suspended"].includes(employee.approvalStatus)).length ? <div className="divide-y rounded-lg border">{roster.data.filter((employee) => ["approved", "suspended"].includes(employee.approvalStatus)).map((employee) => <EmployeeAccessRow key={employee.userId} employee={employee} actorRole="owner" />)}</div> : <p className="py-3 text-sm text-muted-foreground">No approved employee accounts found yet.</p>}
      </div>
      <div className="mt-4 grid gap-2 border-t pt-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Invite a new employee</p><div className="grid gap-2 sm:grid-cols-2"><Input value={inviteName} onChange={(event) => setInviteName(event.target.value)} placeholder="Employee full name"/><Input type="email" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="Employee email address"/></div><div className="flex flex-wrap gap-2"><select aria-label="Role to invite" className="h-10 rounded-md border bg-background px-3 text-sm" value={nextRole} onChange={(event) => setNextRole(event.target.value as typeof nextRole)}><option value="billing_employee">Billing Employee</option><option value="restocking_employee">Restocking Employee</option><option value="manager">Manager</option></select><Button disabled={inviting} onClick={() => void inviteEmployee()}>{inviting ? "Sending invitation…" : "Send secure invitation"}</Button></div></div>
    </>}
    <p className="mt-2 text-xs text-muted-foreground">Only the CEO/Owner can review, approve or reject registration requests and manage employee portal access. Permanent Auth-user deletion is intentionally replaced by access suspension so transaction history and audit records are preserved.</p>
  </Panel>;
}


function PendingRegistrationRow({ employee, onUpdated }: {
  employee: { userId: string; name: string; email: string; requestedRole: PortalRole; approvalStatus: string };
  onUpdated: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const approve = async () => {
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("stockwise_approve_registration", { p_user_id: employee.userId });
      if (error) toast.error(error.message);
      else { toast.success(`${employee.name} approved as ${ROLE_LABEL[employee.requestedRole]}.`); onUpdated(); }
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Approval failed."); }
    finally { setBusy(false); }
  };
  const reject = async () => {
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("stockwise_reject_registration", { p_user_id: employee.userId, p_reason: "Not approved by CEO" });
      if (error) toast.error(error.message);
      else { toast.success("Registration rejected."); onUpdated(); }
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not reject registration."); }
    finally { setBusy(false); }
  };
  return <div className="flex flex-col gap-3 rounded-lg border border-primary/25 bg-primary/5 p-3 sm:flex-row sm:items-center"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{employee.name}</p><p className="truncate text-xs text-muted-foreground">{employee.email || employee.userId}</p><p className="mt-1 text-xs">Requested: <span className="font-medium">{ROLE_LABEL[employee.requestedRole]}</span> · Awaiting CEO approval</p></div><div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => void reject()}>Reject</Button><Button size="sm" disabled={busy} onClick={() => void approve()}>{busy ? "Processing…" : "Approve"}</Button></div></div>;
}


function EmployeeAccessRow({ employee, actorRole }: {
  employee: { userId: string; role: PortalRole; name: string; email: string; assignedAt: string; approvalStatus: string };
  actorRole: "owner" | "manager";
}) {
  const [nextRole, setNextRole] = useState<PortalRole>(employee.role);
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();
  const protectedAccount = employee.role === "owner" || (actorRole === "manager" && employee.role === "manager");
  const setActive = async () => {
    setSaving(true);
    try {
      const { error } = await getSupabase().rpc("stockwise_set_employee_active", { p_user_id: employee.userId, p_active: employee.approvalStatus !== "approved" });
      if (error) toast.error(error.message);
      else { toast.success(employee.approvalStatus === "approved" ? `Access removed for ${employee.name}.` : `Access restored for ${employee.name}.`); await queryClient.invalidateQueries({ queryKey: ["portal-users"] }); }
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not update employee access."); }
    finally { setSaving(false); }
  };
  const save = async () => {
    if (nextRole === employee.role) return;
    setSaving(true);
    try {
      const { error } = await getSupabase().rpc("assign_stockwise_role", { p_user_id: employee.userId, p_role: nextRole });
      if (error) toast.error(error.message);
      else {
        toast.success(`Portal updated for ${employee.name}.`);
        await queryClient.invalidateQueries({ queryKey: ["portal-users"] });
      }
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not update employee role."); }
    finally { setSaving(false); }
  };
  return <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{employee.name} {employee.approvalStatus === "suspended" && <span className="text-xs text-destructive">· Suspended</span>}</p><p className="truncate text-xs text-muted-foreground">{employee.email || employee.userId}</p></div>
    <div className="flex items-center gap-2"><select aria-label={`Portal role for ${employee.name}`} disabled={protectedAccount || saving} className="h-9 min-w-44 rounded-md border bg-background px-2 text-xs" value={nextRole} onChange={(event) => setNextRole(event.target.value as PortalRole)}>
      {actorRole === "owner" ? <>{employee.role === "owner" && <option value="owner" disabled>Owner / Admin</option>}<option value="manager">Manager</option><option value="restocking_employee">Restocking Employee</option><option value="billing_employee">Billing Employee</option></> : <><option value="restocking_employee">Restocking Employee</option><option value="billing_employee">Billing Employee</option>{employee.role === "owner" && <option value="owner" disabled>Owner / Admin</option>}{employee.role === "manager" && <option value="manager" disabled>Manager</option>}</>}
    </select><Button size="sm" variant="outline" disabled={protectedAccount || saving || nextRole === employee.role} onClick={() => void save()}>{saving ? "Saving…" : "Save role"}</Button><Button size="sm" variant={employee.approvalStatus === "approved" ? "destructive" : "outline"} disabled={protectedAccount || saving} onClick={() => void setActive()}>{employee.approvalStatus === "approved" ? "Remove access" : "Restore access"}</Button></div>
  </div>;
}
