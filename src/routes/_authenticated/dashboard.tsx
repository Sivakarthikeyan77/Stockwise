import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, BrainCircuit, Check, IndianRupee, Loader2, Package, PackageX, Receipt, RefreshCw, ShoppingCart, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InventoryGate } from "@/components/app/InventoryGate";
import { SeriesChart, shortDay } from "@/components/app/charts";
import { EmptyState, KpiCard, Mono, PageHeader, Panel, StatusBadge } from "@/components/app/ui-bits";
import { formatDateTime } from "@/lib/format";
import { pageHead } from "@/lib/head";
import {
  formatMoney, formatNumber, grossProfit, inventoryValue, lastNDays, stockStatus, todayISO, topSelling,
} from "@/lib/inventory";
import type { InventoryData } from "@/lib/types";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { ROLE_LABEL, type PortalRole, usePortalRole } from "@/lib/portals";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => pageHead("Dashboard", "Stock, sales and alerts at a glance."),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Dashboard" description="Your stock, sales and alerts at a glance."
        actions={<>
          <Button asChild variant="outline" size="sm"><Link to="/purchases" search={{ new: 1 }}><ShoppingCart className="size-4" /> Record purchase</Link></Button>
          <Button asChild size="sm"><Link to="/sales" search={{ new: 1 }}><Receipt className="size-4" /> Record sale</Link></Button>
        </>} />
      <PendingRegistrationRequests />
      <InventoryGate>{(d, currency) => <Body d={d} currency={currency} />}</InventoryGate>
    </>
  );
}

type PendingRegistration = { userId: string; name: string; email: string; requestedRole: PortalRole; registeredAt: string };

function PendingRegistrationRequests() {
  const { role, loading: roleLoading } = usePortalRole();
  const [requests, setRequests] = useState<PendingRegistration[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [refreshing, setRefreshing] = useState(false);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadRequests = useCallback(async (quiet = false) => {
    if (!isSupabaseConfigured || roleLoading || role !== "owner") { setRequests([]); setLoading(false); return; }
    if (quiet) setRefreshing(true); else setLoading(true);
    setError(null);
    try {
      const supabase = getSupabase();
      const { data: roleRows, error: roleError } = await supabase
        .from("user_roles")
        .select("user_id,requested_role,approval_status,assigned_at")
        .eq("approval_status", "pending_approval")
        .order("assigned_at", { ascending: true });
      if (roleError) throw roleError;
      const rows = roleRows ?? [];
      if (!rows.length) { setRequests([]); return; }
      const ids = rows.map((row) => row.user_id);
      const { data: profiles, error: profileError } = await supabase
        .from("admins")
        .select("id,full_name,email")
        .in("id", ids);
      if (profileError) throw profileError;
      const profileMap = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      setRequests(rows.map((row) => {
        const profile = profileMap.get(row.user_id);
        const requested = (row.requested_role || "billing_employee") as PortalRole;
        const safeRequested = Object.prototype.hasOwnProperty.call(ROLE_LABEL, requested) && requested !== "owner" ? requested : "billing_employee";
        return {
          userId: row.user_id,
          name: profile?.full_name || profile?.email || "New employee",
          email: profile?.email || "",
          requestedRole: safeRequested,
          registeredAt: row.assigned_at,
        };
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load registration requests.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [role, roleLoading]);

  useEffect(() => {
    if (roleLoading || role !== "owner" || !isSupabaseConfigured) return;
    void loadRequests();
    const timer = window.setInterval(() => { void loadRequests(true); }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadRequests, role, roleLoading]);

  const decide = async (request: PendingRegistration, decision: "approve" | "reject") => {
    if (decision === "reject" && !window.confirm(`Reject the registration request from ${request.name}?`)) return;
    setBusyUser(request.userId);
    try {
      const { error: actionError } = decision === "approve"
        ? await getSupabase().rpc("stockwise_approve_registration", { p_user_id: request.userId })
        : await getSupabase().rpc("stockwise_reject_registration", { p_user_id: request.userId, p_reason: "Not approved by CEO" });
      if (actionError) throw actionError;
      toast.success(decision === "approve" ? `${request.name} approved as ${ROLE_LABEL[request.requestedRole]}.` : `${request.name}'s request was rejected.`);
      await loadRequests(true);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : `Could not ${decision} this request.`);
    } finally {
      setBusyUser(null);
    }
  };

  if (!isSupabaseConfigured || roleLoading || role !== "owner") return null;
  return (
    <Panel title={<span className="flex items-center gap-2"><UserRound className="size-4 text-primary" /> Employee registration requests <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{requests.length}</span></span>}
      action={<Button size="sm" variant="outline" disabled={refreshing || loading} onClick={() => void loadRequests(true)}><RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh</Button>}>
      {loading ? <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Checking pending requests…</div>
        : error ? <div className="py-2"><p className="text-sm text-destructive">Could not load requests: {error}</p><Button className="mt-2" size="sm" variant="outline" onClick={() => void loadRequests()}>Try again</Button></div>
        : requests.length === 0 ? <p className="py-2 text-sm text-muted-foreground">No pending employee registrations. New requests will appear here automatically.</p>
        : <div className="divide-y">{requests.map((request) => <div key={request.userId} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{request.name}</p><p className="truncate text-xs text-muted-foreground">{request.email}</p><p className="mt-1 text-xs text-muted-foreground">Requested: <span className="font-medium text-foreground">{ROLE_LABEL[request.requestedRole]}</span> · {new Date(request.registeredAt).toLocaleString("en-IN")}</p></div>
          <div className="flex shrink-0 gap-2"><Button size="sm" variant="outline" disabled={busyUser === request.userId} onClick={() => void decide(request, "reject")}><X className="size-3.5" /> Reject</Button><Button size="sm" disabled={busyUser === request.userId} onClick={() => void decide(request, "approve")}>{busyUser === request.userId ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} Approve</Button></div>
        </div>)}</div>}
      <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">Only the CEO can approve or reject employee registrations. This list refreshes automatically every 30 seconds.</p>
    </Panel>
  );
}

function Body({ d, currency }: { d: InventoryData; currency: string }) {
  const today = todayISO();
  const todaySales = d.sales.filter((s) => s.sale_date === today);
  const low = d.products.filter((p) => stockStatus(p.quantity, p.min_stock) === "low");
  const out = d.products.filter((p) => stockStatus(p.quantity, p.min_stock) === "out");
  const days = lastNDays(14);
  const chart = days.map((day) => ({
    label: shortDay(day),
    Sales: d.sales.filter((s) => s.sale_date === day).reduce((a, s) => a + s.total, 0),
    Purchases: d.purchases.filter((p) => p.purchase_date === day).reduce((a, p) => a + p.total, 0),
  }));
  const last30 = d.sales.filter((s) => s.sale_date >= (lastNDays(30)[0] ?? today));
  const gp = grossProfit(last30);
  const top = topSelling(last30, 5);
  const attention = [...out, ...low].slice(0, 6);
  const yesterday = new Date(`${today}T00:00:00`);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayISO = yesterday.toISOString().slice(0, 10);
  const yesterdaySales = d.sales.filter((sale) => sale.sale_date === yesterdayISO);
  const yesterdayRevenue = yesterdaySales.reduce((sum, sale) => sum + sale.total, 0);
  const recentPurchases = d.purchases.filter((purchase) => purchase.purchase_date >= (lastNDays(7)[0] ?? today)).length;
  const morningTasks = [
    ...(out.length ? [`${out.length} product(s) are out of stock and need immediate review.`] : []),
    ...(low.length ? [`${low.length} product(s) are at or below their reorder threshold.`] : []),
    ...(recentPurchases ? [`Review ${recentPurchases} purchase record(s) from the last 7 days.`] : []),
  ];

  return (
    <div className="grid gap-4">
      <Panel title="StockWise AI · Morning briefing" action={<span className="text-xs text-muted-foreground">Based on current records</span>}>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><BrainCircuit className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Here is what needs attention today.</p>
            <p className="mt-1 text-sm text-muted-foreground">Yesterday's recorded sales: <strong className="text-foreground">{formatMoney(yesterdayRevenue, currency)}</strong> across {yesterdaySales.length} sale(s).</p>
            {morningTasks.length ? <ul className="mt-3 grid gap-2 text-sm">{morningTasks.map((task) => <li key={task} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />{task}</li>)}</ul> : <p className="mt-3 text-sm text-success">No urgent stock alerts from the current inventory data.</p>}
            <Link to="/ai" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">Ask StockWise AI <ArrowRight className="size-3.5" /></Link>
          </div>
        </div>
      </Panel>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Products" value={formatNumber(d.products.length)} icon={Package}
          hint={`${formatNumber(d.products.reduce((s, p) => s + p.quantity, 0))} units in stock`} />
        <KpiCard label="Stock value" value={formatMoney(inventoryValue(d.products), currency)} icon={IndianRupee} tone="success" hint="At purchase cost" />
        <KpiCard label="Low / out of stock" value={`${low.length} / ${out.length}`} icon={out.length ? PackageX : AlertTriangle}
          tone={out.length ? "destructive" : low.length ? "warning" : "success"} hint="Products needing restock" />
        <KpiCard label="Today's sales" value={formatMoney(todaySales.reduce((a, s) => a + s.total, 0), currency)} icon={Receipt}
          hint={`${todaySales.length} transaction(s)`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Sales vs purchases · last 14 days" className="lg:col-span-2">
          <SeriesChart data={chart} series={["Sales", "Purchases"]} currency={currency} />
        </Panel>
        <Panel title="Last 30 days">
          <dl className="grid gap-3 text-sm">
            <Row k="Revenue" v={formatMoney(gp.revenue, currency)} />
            <Row k="Cost of goods sold" v={formatMoney(gp.cost, currency)} />
            <Row k="Estimated gross profit" v={formatMoney(gp.profit, currency)} strong />
            <Row k="Margin" v={gp.revenue ? `${((gp.profit / gp.revenue) * 100).toFixed(1)}%` : "—"} />
            <Row k="Sales recorded" v={formatNumber(last30.length)} />
          </dl>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Needs attention" action={<Link to="/alerts" className="text-xs font-medium text-primary">View all</Link>} bodyClassName="p-0">
          {attention.length === 0 ? <EmptyState title="All stock is healthy" description="No products are at or below their minimum." /> : (
            <ul className="divide-y">
              {attention.map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2.5">
                  <div className="min-w-0"><p className="truncate text-sm font-medium">{p.name}</p><Mono>{p.sku} · {p.quantity} left / min {p.min_stock}</Mono></div>
                  <StatusBadge status={stockStatus(p.quantity, p.min_stock)} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Top sellers · 30 days" bodyClassName="p-0">
          {top.length === 0 ? <EmptyState title="No sales yet" description="Recorded sales will rank here." /> : (
            <ol className="divide-y">
              {top.map((t, i) => (
                <li key={t.sku} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="tabular w-4 text-muted-foreground">{i + 1}</span>
                  <div className="min-w-0"><p className="truncate font-medium">{t.name}</p><Mono>{t.units} units</Mono></div>
                  <span className="tabular">{formatMoney(t.revenue, currency)}</span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
        <Panel title="Recent activity" bodyClassName="p-0">
          {d.movements.length === 0 ? <EmptyState title="No stock movements yet" /> : (
            <ul className="divide-y">
              {d.movements.slice(0, 7).map((m) => (
                <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 px-4 py-2.5 text-sm">
                  <div className="min-w-0"><p className="truncate">{m.product_name}</p><Mono>{m.type} · {formatDateTime(m.created_at)}</Mono></div>
                  <span className={`tabular font-medium ${m.quantity_change >= 0 ? "text-success" : "text-destructive"}`}>
                    {m.quantity_change > 0 ? "+" : ""}{m.quantity_change}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={`tabular ${strong ? "font-semibold text-success" : ""}`}>{v}</dd>
    </div>
  );
}
