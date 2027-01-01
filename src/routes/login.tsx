import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { BarChart3, Eye, EyeOff, Loader2, Moon, PackageCheck, ScanLine, ShieldCheck, Sun } from "lucide-react";
import { Field } from "@/components/app/forms";
import { BrandMark } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { pageHead } from "@/lib/head";
import { getPasswordChecks, isStrongPassword } from "@/lib/password-security";

export const Route = createFileRoute("/login")({
  head: () => pageHead("StockWise sign in", "Sign in to StockWise to manage products, stock, purchases and sales."),
  component: LoginPage,
});

function LoginPage() {
  const { ready, signedIn, demo, signIn, signUp, enterDemo } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [requestedRole, setRequestedRole] = useState<"manager" | "restocking_employee" | "billing_employee">("billing_employee");
  const [confirmationMessage, setConfirmationMessage] = useState("");
  const passwordChecks = getPasswordChecks(password);
  const strongPassword = isStrongPassword(password);

  useEffect(() => {
    if (ready && signedIn && mode === "login") void navigate({ to: "/dashboard", replace: true });
  }, [ready, signedIn, mode, navigate]);

  useEffect(() => {
    const elements = document.querySelectorAll<HTMLElement>(".sw-reveal");
    if (!("IntersectionObserver" in window)) {
      elements.forEach((element) => element.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.14, rootMargin: "0px 0px -40px 0px" });
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [mode]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!email.trim()) next.email = "Enter your email address";
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) next.email = "Enter a valid email address";
    if (mode === "register" && !fullName.trim()) next.form = "Enter your full name";
    if (!password) next.password = "Enter your password";
    if (mode === "register" && password && !strongPassword) next.password = "Choose a password that meets every security requirement";
    setErrors(next);
    if (next.email || next.password || next.form) return;
    setBusy(true);
    try {
      if (mode === "register") {
        await signUp(fullName, email.trim(), password, requestedRole);
        setConfirmationMessage("Your registration request has been submitted. The CEO will review it. You can access StockWise after approval.");
      } else {
        await signIn(email.trim(), password);
      }
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : mode === "register" ? "Could not create account" : "Could not sign in" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stockwise-auth relative flex min-h-screen flex-col overflow-hidden bg-background">
      <div className="stockwise-auth-orb stockwise-auth-orb-one" aria-hidden="true" />
      <div className="stockwise-auth-orb stockwise-auth-orb-two" aria-hidden="true" />
      <div className="sw-office-backdrop" aria-hidden="true" />
      <div className="sw-product-stream sw-product-stream-one" aria-hidden="true"><div className="sw-product-track">
        <img src="/images/product-notebook.svg" alt=""/><img src="/images/product-pen.svg" alt=""/><img src="/images/product-calculator.svg" alt=""/><img src="/images/product-paper.svg" alt=""/><img src="/images/product-pencil.svg" alt=""/><img src="/images/product-backpack.svg" alt=""/>
        <img src="/images/product-notebook.svg" alt=""/><img src="/images/product-pen.svg" alt=""/><img src="/images/product-calculator.svg" alt=""/><img src="/images/product-paper.svg" alt=""/><img src="/images/product-pencil.svg" alt=""/><img src="/images/product-backpack.svg" alt=""/>
      </div></div>
      <div className="sw-product-stream sw-product-stream-two" aria-hidden="true"><div className="sw-product-track">
        <img src="/images/product-paper.svg" alt=""/><img src="/images/product-pencil.svg" alt=""/><img src="/images/product-notebook.svg" alt=""/><img src="/images/product-backpack.svg" alt=""/><img src="/images/product-pen.svg" alt=""/><img src="/images/product-calculator.svg" alt=""/>
        <img src="/images/product-paper.svg" alt=""/><img src="/images/product-pencil.svg" alt=""/><img src="/images/product-notebook.svg" alt=""/><img src="/images/product-backpack.svg" alt=""/><img src="/images/product-pen.svg" alt=""/><img src="/images/product-calculator.svg" alt=""/>
      </div></div>
      <header className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-6 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25"><BrandMark className="size-7" /></div>
          <div className="leading-tight"><p className="text-sm font-black tracking-[0.22em]">STOCKWISE</p><p className="mt-1 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">Inventory intelligence</p></div>
        </div>
        
        <Button variant="outline" size="icon" className="rounded-full bg-card/80" onClick={toggle} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>{theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}</Button>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col items-center px-5 pb-12 pt-5 sm:px-8 sm:pt-8">
        <section className="sw-hero sw-reveal w-full text-center">
          
          <h1 className="mx-auto max-w-4xl text-balance text-5xl font-black leading-[.98] tracking-[-.055em] sm:text-7xl lg:text-[5.6rem]">Know your stock.<br /><span className="stockwise-gradient-text">Own every decision.</span></h1>
          <p className="mx-auto mt-6 max-w-2xl text-sm leading-7 text-muted-foreground sm:text-lg">One intelligent workspace for inventory, invoices, billing and business insights. Less busywork. More control.</p>
          <a href="#stockwise-access" className="sw-hero-cta mt-8 inline-flex items-center gap-3 rounded-full bg-primary px-6 py-3.5 text-sm font-bold text-primary-foreground shadow-xl shadow-primary/20">Explore your workspace <span aria-hidden="true">↘</span></a>
        </section>

        <section className="sw-showcase sw-reveal relative mt-16 w-full max-w-5xl" aria-label="StockWise live dashboard preview">
          <div className="sw-showcase-glow" aria-hidden="true" />
          <div className="sw-dashboard-window">
            <div className="sw-window-top"><div className="flex items-center gap-2"><span className="sw-window-dot"/><span className="sw-window-dot"/><span className="sw-window-dot"/></div><span className="text-[10px] font-bold tracking-[.2em] text-muted-foreground">STOCKWISE / OVERVIEW</span><span className="sw-window-live">LIVE SYSTEM</span></div>
            <div className="grid gap-4 p-4 sm:grid-cols-[1.1fr_2fr] sm:p-7">
              <div className="sw-preview-sidebar"><div className="mb-8 flex items-center gap-2"><span className="grid size-8 place-items-center rounded-xl bg-primary text-primary-foreground"><BrandMark className="size-5"/></span><span className="text-xs font-black tracking-[.16em]">STOCKWISE</span></div><div className="sw-preview-nav active">◫　 Overview</div><div className="sw-preview-nav">▦　 Inventory</div><div className="sw-preview-nav">▤　 Bill Mate</div><div className="sw-preview-nav">⌁　 Insights</div><div className="mt-8 rounded-xl border border-primary/20 bg-primary/5 p-3"><p className="text-[9px] font-bold uppercase tracking-widest text-primary">System status</p><p className="mt-2 text-xs font-semibold">Everything in sync</p><div className="sw-sync-line mt-3"><span/></div></div></div>
              <div className="min-w-0"><div className="mb-5 flex items-end justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-muted-foreground">Your business at a glance</p><h2 className="mt-1 text-xl font-black tracking-tight sm:text-2xl">Good morning, Owner.</h2></div><span className="rounded-full border px-3 py-1 text-[9px] font-semibold text-muted-foreground">TODAY ↗</span></div>
                <div className="grid grid-cols-3 gap-2 sm:gap-3"><div className="sw-metric-card"><p>INVENTORY VALUE</p><strong>₹ 2.48L</strong><span>↑ 8.2% this month</span></div><div className="sw-metric-card"><p>PRODUCTS</p><strong>1,284</strong><span>Across categories</span></div><div className="sw-metric-card"><p>LOW STOCK</p><strong>08</strong><span className="text-amber-500">Needs attention</span></div></div>
                <div className="mt-4 grid gap-3 sm:grid-cols-[1.5fr_1fr]"><div className="sw-chart-card"><div className="mb-4 flex items-center justify-between"><p className="text-xs font-bold">Stock movement</p><span className="text-[9px] text-muted-foreground">LAST 7 DAYS</span></div><div className="sw-chart-bars"><i/><i/><i/><i/><i/><i/><i/></div><div className="mt-2 flex justify-between text-[8px] text-muted-foreground"><span>MON</span><span>TUE</span><span>WED</span><span>THU</span><span>FRI</span><span>SAT</span><span>SUN</span></div></div><div className="sw-activity-card"><p className="mb-3 text-xs font-bold">Recent activity</p><div className="sw-activity-row"><span className="bg-emerald-500"/><div><b>Purchase added</b><small>Invoice processed</small></div></div><div className="sw-activity-row"><span className="bg-primary"/><div><b>Sale completed</b><small>Bill Mate POS</small></div></div><div className="sw-activity-row"><span className="bg-amber-500"/><div><b>Stock alert</b><small>Reorder suggested</small></div></div></div></div>
              </div>
            </div>
          </div>
          <div className="sw-float-chip sw-float-chip-one"><span>✦</span> OCR invoice captured</div><div className="sw-float-chip sw-float-chip-two"><span>↗</span> Stock updated</div>
        </section>

        <section className="sw-feature-story sw-reveal mt-24 w-full max-w-5xl"><div className="mb-8 text-center"><p className="text-[10px] font-black uppercase tracking-[.24em] text-primary">One connected system</p><h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Every moving part.<br/><span className="text-muted-foreground">Working together.</span></h2></div><div className="grid gap-3 md:grid-cols-3"><article className="sw-story-card"><span className="sw-story-icon"><ScanLine/></span><p className="mt-6 text-[10px] font-black tracking-[.18em] text-primary">01 / CAPTURE</p><h3>Paperwork, understood.</h3><p>Turn invoices and documents into structured entries with OCR-assisted review.</p><div className="sw-scan-demo"><span/><span/><span/><i>SCAN COMPLETE</i></div></article><article className="sw-story-card"><span className="sw-story-icon"><PackageCheck/></span><p className="mt-6 text-[10px] font-black tracking-[.18em] text-primary">02 / CONTROL</p><h3>Stock, in sync.</h3><p>Keep purchases, sales and available quantities connected in one place.</p><div className="sw-stack-demo"><i/><i/><i/><i/><i/></div></article><article className="sw-story-card"><span className="sw-story-icon"><BarChart3/></span><p className="mt-6 text-[10px] font-black tracking-[.18em] text-primary">03 / DECIDE</p><h3>Clarity that moves you.</h3><p>See trends, spot low stock and make decisions with useful business insights.</p><div className="sw-mini-chart"><i/><i/><i/><i/><i/><i/></div></article></div></section>

        <section id="stockwise-access" className="sw-access-section sw-reveal mt-24 w-full max-w-md scroll-mt-10">
          <div className="mb-6 text-center"><p className="text-[10px] font-black uppercase tracking-[.22em] text-primary">Your workspace awaits</p><h2 className="mt-2 text-3xl font-black tracking-tight">Make it yours.</h2><p className="mt-2 text-sm text-muted-foreground">Sign in or request access to StockWise.</p></div>
          <div className="stockwise-auth-card w-full rounded-[1.7rem] border bg-card/95 p-6 shadow-2xl shadow-black/10 backdrop-blur-xl sm:p-8">
          <div className="mb-5 flex items-start justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary">{mode === "login" ? "Welcome back" : "Join the workspace"}</p><h2 className="mt-1 text-2xl font-bold tracking-tight">{mode === "login" ? "Sign in to StockWise" : "Create your account"}</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">{mode === "login" ? "Your shop's command centre is one step away." : "Request a role. Your access begins after approval."}</p></div><div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><ShieldCheck className="size-5" /></div></div>
          <div className="grid grid-cols-2 rounded-xl bg-muted/70 p-1 text-sm">
            <button type="button" onClick={() => { setMode("login"); setErrors({}); setConfirmationMessage(""); }} className={`rounded-lg px-3 py-2.5 font-semibold transition-all ${mode === "login" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>Sign in</button>
            <button type="button" onClick={() => { setMode("register"); setErrors({}); setConfirmationMessage(""); }} className={`rounded-lg px-3 py-2.5 font-semibold transition-all ${mode === "register" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>Register</button>
          </div>
          {confirmationMessage && <div role="status" className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm leading-5">{confirmationMessage}</div>}
          {demo && <div className="mt-5 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm"><p className="font-semibold">Database not connected yet</p><p className="mt-1 text-muted-foreground">Explore the interface with sample data while the live database is being connected.</p><Button className="mt-3 w-full" onClick={enterDemo}>Explore demo workspace</Button></div>}
          <form onSubmit={onSubmit} noValidate className="mt-5 grid gap-4">
            {mode === "register" && <>
              <Field label="Full name" htmlFor="full-name"><Input id="full-name" autoComplete="name" placeholder="Your full name" value={fullName} onChange={(e) => setFullName(e.target.value)} /></Field>
              <Field label="Requested portal" htmlFor="requested-role"><select id="requested-role" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={requestedRole} onChange={(e) => setRequestedRole(e.target.value as typeof requestedRole)}><option value="billing_employee">Billing Employee</option><option value="restocking_employee">Restocking Employee</option><option value="manager">Manager (CEO approval required)</option></select></Field>
            </>}
            <Field label="Email address" htmlFor="email" error={errors.email}><Input id="email" type="email" autoComplete="email" placeholder="you@yourshop.com" value={email} disabled={demo} onChange={(e) => setEmail(e.target.value)} aria-invalid={Boolean(errors.email)} /></Field>
            <Field label="Password" htmlFor="password" error={errors.password}><div className="relative"><Input id="password" type={show ? "text" : "password"} autoComplete={mode === "register" ? "new-password" : "current-password"} value={password} disabled={demo} onChange={(e) => setPassword(e.target.value)} className="pr-10" aria-invalid={Boolean(errors.password)} /><button type="button" onClick={() => setShow((v) => !v)} className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground" aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div></Field>
            {mode === "register" && <div className="rounded-xl border bg-muted/30 p-3"><p className="mb-2 text-xs font-bold">Password security</p><div className="grid gap-1">{passwordChecks.map((item) => <p key={item.id} className={`text-xs ${item.ok ? "text-emerald-600" : "text-muted-foreground"}`}>{item.ok ? "✓" : "○"} {item.label}</p>)}</div><p className="mt-2 text-xs text-muted-foreground">Use a unique password. CEO approval is required before portal access.</p></div>}
            {errors.form && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{errors.form}</p>}
            <Button type="submit" disabled={busy || demo || (mode === "register" && !strongPassword)} className="mt-1 h-11 w-full rounded-xl text-sm font-bold shadow-lg shadow-primary/20">{busy && <Loader2 className="size-4 animate-spin" />}{busy ? (mode === "register" ? "Creating account…" : "Signing in…") : (mode === "register" ? "Create account & request approval" : "Enter StockWise workspace")}</Button>
          </form>
          <p className="mt-5 flex items-center justify-center gap-2 text-[10px] text-muted-foreground"><ShieldCheck className="size-3.5" /> Secure access · Role-based permissions · Audit-ready records</p>
          </div>
        </section>
        <div className="stockwise-feature-ticker mt-16 w-full max-w-3xl"><div className="stockwise-feature-track"><span>SMART INVOICE OCR　·　BILL MATE POS　·　LIVE INVENTORY　·　LOW-STOCK ALERTS　·　PURCHASE TRACKING　·　BUSINESS ANALYTICS　·　</span><span aria-hidden="true">SMART INVOICE OCR　·　BILL MATE POS　·　LIVE INVENTORY　·　LOW-STOCK ALERTS　·　PURCHASE TRACKING　·　BUSINESS ANALYTICS　·　</span></div></div>
      </main>
      <footer className="relative z-10 pb-5 text-center text-[10px] font-medium tracking-wide text-muted-foreground">STOCKWISE · ACCURATE INVENTORY. CONFIDENT DECISIONS.</footer>
    </div>
  );
}
