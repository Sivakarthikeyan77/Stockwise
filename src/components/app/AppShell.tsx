import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Activity, AlertTriangle, Bell, CheckCheck, ChevronsLeft, ChevronsRight, LogOut, Menu, Moon, Plus, Search, Sun, User, Package, Receipt, ShoppingCart, Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { useTheme } from "@/hooks/use-theme";
import { activityQuery, adminQuery, productsQuery, suppliersQuery } from "@/lib/api";
import { stockStatus, todayISO } from "@/lib/inventory";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { NAV } from "./nav";
import { allowedPaths, ROLE_LABEL, usePortalRole, type PortalRole } from "@/lib/portals";
import { BrandMark, StatusBadge } from "./ui-bits";

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { role } = usePortalRole();
  const visibleNav = NAV.filter((item) => allowedPaths(role).includes(item.to));
  const logout = async () => {
    await signOut();
    navigate({ to: "/login" });
  };
  return (
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-3" aria-label="Main">
      {visibleNav.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          title={collapsed ? item.label : undefined}
          className={cn(
            "flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            collapsed && "justify-center px-0",
          )}
          activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium" }}
        >
          <item.icon className="size-4 shrink-0" />
          {!collapsed && <span className="truncate">{item.label}</span>}
        </Link>
      ))}
      <button
        onClick={logout}
        title={collapsed ? "Logout" : undefined}
        className={cn(
          "mt-auto flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/80 transition-colors hover:bg-destructive/10 hover:text-destructive",
          collapsed && "justify-center px-0",
        )}
      >
        <LogOut className="size-4 shrink-0" />
        {!collapsed && <span>Logout</span>}
      </button>
    </nav>
  );
}

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={cn("flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4", collapsed && "justify-center px-0")}>
      <BrandMark />
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <p className="text-sm font-bold tracking-[0.18em] text-sidebar-foreground">STOCKWISE</p>
          <p className="truncate text-[10px] text-muted-foreground">Inventory Intelligence</p>
        </div>
      )}
    </div>
  );
}

function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const { role } = usePortalRole();
  const visibleNav = NAV.filter((n) => allowedPaths(role).includes(n.to));
  const navigate = useNavigate();
  const { data: products = [] } = useQuery(productsQuery);
  const { data: suppliers = [] } = useQuery({ ...suppliersQuery, enabled: role !== "billing_employee" });
  const go = (fn: () => void) => { setOpen(false); fn(); };
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setOpen(value => !value); } }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, []);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex h-9 w-full max-w-sm items-center gap-2 rounded-md border bg-background px-3 text-sm text-muted-foreground transition-colors hover:border-primary/50"
      >
        <Search className="size-4 shrink-0" />
        <span className="truncate">Search products, suppliers, pages…</span><kbd className="ml-auto hidden rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">Ctrl+K</kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Type to search…" />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          {allowedPaths(role).includes("/products") && <CommandGroup heading="Products">
            {products.slice(0, 50).map((p) => (
              <CommandItem key={p.id} value={`${p.name} ${p.sku}`} onSelect={() => go(() => navigate({ to: "/products", search: { q: p.sku } }))}>
                <Package className="size-4" /> <span className="truncate">{p.name}</span>
                <span className="ml-auto font-mono text-xs text-muted-foreground">{p.sku}</span>
              </CommandItem>
            ))}
          </CommandGroup>}
          {allowedPaths(role).includes("/suppliers") && <CommandGroup heading="Suppliers">
            {suppliers.map((s) => (
              <CommandItem key={s.id} value={`${s.name} ${s.code}`} onSelect={() => go(() => navigate({ to: "/suppliers", search: { q: s.name } }))}>
                <Truck className="size-4" /> {s.name}
              </CommandItem>
            ))}
          </CommandGroup>}
          <CommandGroup heading="Pages">
            {visibleNav.map((n) => (
              <CommandItem key={n.to} value={n.label} onSelect={() => go(() => navigate({ to: n.to }))}>
                <n.icon className="size-4" /> {n.label}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}

function Notifications() {
  const { role } = usePortalRole();
  const { data: products = [] } = useQuery({ ...productsQuery, refetchInterval: 30_000 });
  const { data: activity = [] } = useQuery({ ...activityQuery, refetchInterval: 30_000 });
  const { data: batches = [] } = useQuery({ queryKey: ["product-batches"], enabled: role !== "billing_employee", refetchInterval: 30_000, queryFn: async () => { if(isSupabaseConfigured){const {data,error}=await getSupabase().from("product_batches").select("id,product_id,batch_code,quantity,expiry_date");if(error)throw error;return data??[];}try{return (JSON.parse(localStorage.getItem("stockwise-operations-v1")??"{}").batches??[]) as {id:string;product_id:string;batch_code:string;quantity:number;expiry_date:string|null}[];}catch{return [];} } });
  const [readIds, setReadIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try { return JSON.parse(localStorage.getItem("stockwise-read-notifications") ?? "[]") as string[]; }
    catch { return []; }
  });
  const notifications = useMemo(() => {
    const stock = products.filter((p) => stockStatus(p.quantity, p.min_stock) !== "healthy")
      .sort((a, b) => a.quantity - b.quantity)
      .map((p) => ({ id: `stock-${p.id}`, title: p.quantity === 0 ? "Product out of stock" : "Low-stock warning", detail: `${p.name} · ${p.quantity} left / minimum ${p.min_stock}`, time: "Inventory", icon: Package, critical: p.quantity === 0 }));
    const today = todayISO();
    const expiry = batches.filter((b) => b.expiry_date && b.quantity > 0).map((b) => { const days=Math.ceil((new Date(`${b.expiry_date}T00:00:00`).getTime()-new Date(`${today}T00:00:00`).getTime())/86400000); return { id:`expiry-${b.id}`, title:days<0?"Expired batch alert":days<=30?"Batch expiring soon":"Batch expiry reminder", detail:`${b.batch_code} · ${b.quantity} units · ${days<0?`${Math.abs(days)} day(s) past expiry`:`expires in ${days} day(s)`}`, time:b.expiry_date!, icon:AlertTriangle, critical:days<0 }; }).filter((b) => b.title!=="Batch expiry reminder");
    const recent = activity.slice(0, 8).map((item) => ({ id: `activity-${item.id}`, title: `${item.action} · ${item.entity}`, detail: item.details ?? "Business activity recorded", time: new Date(item.created_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }), icon: Activity, critical: false }));
    return [...stock, ...expiry, ...recent].slice(0, 20);
  }, [products, activity, batches]);
  const unread = notifications.filter((item) => !readIds.includes(item.id));
  const markRead = (id: string) => {
    setReadIds((old) => {
      const next = [...new Set([...old, id])].slice(-300);
      localStorage.setItem("stockwise-read-notifications", JSON.stringify(next));
      return next;
    });
  };
  const markAllRead = () => {
    const next = [...new Set([...readIds, ...notifications.map((item) => item.id)])].slice(-300);
    localStorage.setItem("stockwise-read-notifications", JSON.stringify(next));
    setReadIds(next);
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${unread.length} unread`}>
          <Bell className="size-4" />
          {unread.length > 0 && <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">{unread.length > 99 ? "99+" : unread.length}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div><p className="text-sm font-semibold">Notifications</p><p className="text-xs text-muted-foreground">{unread.length} unread · refreshes every 30 seconds</p></div>
          <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={markAllRead}><CheckCheck className="size-3.5" /> Mark all read</Button>
        </div>
        <div className="max-h-[min(65vh,420px)] overflow-y-auto">
          {notifications.length === 0 ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">You're all caught up.</p> : notifications.map((item) => {
            const Icon = item.icon;
            const isRead = readIds.includes(item.id);
            return <button key={item.id} onClick={() => markRead(item.id)} className={`flex w-full items-start gap-3 border-b px-4 py-3 text-left last:border-0 hover:bg-muted/60 ${isRead ? "opacity-60" : "bg-primary/[0.035]"}`}>
              <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-md ${item.critical ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"}`}><Icon className="size-4" /></span>
              <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="truncate text-sm font-medium">{item.title}</span>{!isRead && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}</span><span className="mt-0.5 block text-xs text-muted-foreground">{item.detail}</span><span className="mt-1 block text-[10px] text-muted-foreground">{item.time}</span></span>
            </button>;
          })}
        </div>
        {role !== "billing_employee" && <Link to="/alerts" className="block border-t px-4 py-2.5 text-center text-sm font-medium text-primary hover:bg-muted">View inventory alerts</Link>}
      </PopoverContent>
    </Popover>
  );
}

function QuickAdd() {
  const { role } = usePortalRole();
  const navigate = useNavigate();
  // Keep shortcuts inside the same permission boundaries as the route guard.
  if (role === "billing_employee") {
    return <Button size="sm" className="gap-1.5" onClick={() => navigate({ to: "/pos" })}><Receipt className="size-4" /><span className="hidden sm:inline">New bill</span></Button>;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="gap-1.5"><Plus className="size-4" /><span className="hidden sm:inline">Quick add</span></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {(role === "owner" || role === "manager") && <DropdownMenuItem onClick={() => navigate({ to: "/products", search: { new: 1 } })}><Package className="size-4" /> New product</DropdownMenuItem>}
        {role === "owner" && <DropdownMenuItem onClick={() => navigate({ to: "/sales", search: { new: 1 } })}><Receipt className="size-4" /> Record sale</DropdownMenuItem>}
        {role === "manager" && <DropdownMenuItem onClick={() => navigate({ to: "/pos" })}><Receipt className="size-4" /> Open Bill Mate</DropdownMenuItem>}
        <DropdownMenuItem onClick={() => navigate({ to: "/purchases", search: { new: 1 } })}><ShoppingCart className="size-4" /> Record purchase</DropdownMenuItem>
        {(role === "owner" || role === "manager") && <DropdownMenuItem onClick={() => navigate({ to: "/suppliers", search: { new: 1 } })}><Truck className="size-4" /> New supplier</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ProfileMenu() {
  const navigate = useNavigate();
  const { data: admin } = useQuery(adminQuery);
  const { signOut } = useAuth();
  const { role, isDemo, switchDemoRole } = usePortalRole();
  const name = admin?.full_name || admin?.email?.split("@")[0] || "Admin";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-2 rounded-md p-1 hover:bg-muted" aria-label="Profile menu">
          <span className="grid size-8 place-items-center rounded-full bg-primary/15 text-xs font-semibold uppercase text-primary">
            {name.slice(0, 2)}
          </span>
          <span className="hidden max-w-28 truncate text-sm font-medium lg:block">{name}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="truncate text-xs text-muted-foreground">{admin?.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">{ROLE_LABEL[role]}</DropdownMenuLabel>
        {isDemo && <><DropdownMenuSeparator /><DropdownMenuLabel className="text-xs">Preview portal</DropdownMenuLabel>{(Object.keys(ROLE_LABEL) as PortalRole[]).map((r) => <DropdownMenuItem key={r} onClick={() => switchDemoRole(r)}>{ROLE_LABEL[r]}</DropdownMenuItem>)}</>}
        {role === "owner" && <DropdownMenuItem onClick={() => navigate({ to: "/settings" })}><User className="size-4" /> Profile & settings</DropdownMenuItem>}
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onClick={async () => { await signOut(); navigate({ to: "/login" }); }}
        >
          <LogOut className="size-4" /> Logout
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme, toggle } = useTheme();
  const { demo } = useAuth();
  const { role } = usePortalRole();
  const { pathname } = useLocation();
  const current = NAV.find((n) => pathname.startsWith(n.to) && allowedPaths(role).includes(n.to));

  return (
    <div data-portal-role={role} className="flex min-h-screen bg-background">
      <aside
        className={cn(
          "no-print fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-sidebar-border bg-sidebar transition-[width] md:flex",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <Brand collapsed={collapsed} />
        <SidebarNav collapsed={collapsed} />
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="flex h-10 items-center justify-center border-t border-sidebar-border text-muted-foreground hover:text-foreground"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
        </button>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="flex w-64 flex-col gap-0 bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Brand collapsed={false} />
          <SidebarNav collapsed={false} onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className={cn("flex min-w-0 flex-1 flex-col transition-[padding] print-full", collapsed ? "md:pl-16" : "md:pl-60")}>
        <header className={cn("no-print sticky top-0 z-20 flex h-14 items-center gap-2 border-b-2 bg-background/90 px-3 backdrop-blur sm:gap-3 sm:px-5", role === "owner" ? "border-b-primary" : role === "manager" ? "border-b-blue-500" : role === "restocking_employee" ? "border-b-amber-500" : "border-b-emerald-500")}>
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </Button>
          <div className="hidden min-w-0 shrink-0 lg:block">
            <p className="text-[11px] text-muted-foreground">StockWise / {ROLE_LABEL[role]} / {current?.label ?? "Home"}</p>
            <p className="truncate text-sm font-semibold leading-tight">{current?.label ?? "StockWise"}</p>
          </div>
          <div className="flex min-w-0 flex-1 justify-center px-1 lg:px-6"><GlobalSearch /></div>
          <div className="flex shrink-0 items-center gap-1">
            <Notifications />
            <Button variant="ghost" size="icon" onClick={toggle} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
            <QuickAdd />
            <ProfileMenu />
          </div>
        </header>
        {demo && (
          <div className="no-print border-b border-warning/40 bg-warning/15 px-4 py-1.5 text-center text-xs">
            Sample data mode (example shop) — the database is not connected yet. Changes reset when the page reloads.
          </div>
        )}
        <main className="min-w-0 flex-1 p-3 sm:p-5 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
