import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Database, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectBox, SubmitButton, submit } from "@/components/app/forms";
import { ErrorBlock, LoadingBlock, PageHeader, Panel } from "@/components/app/ui-bits";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { adminQuery, db, settingsQuery, useDbMutation } from "@/lib/api";
import { BackupCenter } from "@/components/app/BackupCenter";
import { resetDemoStore } from "@/lib/demo-store";
import { pageHead } from "@/lib/head";
import { isSupabaseConfigured } from "@/lib/supabase";
import type { Admin, Settings } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => pageHead("Settings", "Shop details, profile and appearance."),
  component: Page,
});

function Page() {
  const s = useQuery(settingsQuery);
  const a = useQuery(adminQuery);
  return (
    <>
      <PageHeader title="Settings" description="Shop details, your profile, appearance and data connection." />
      <div className="grid gap-4 lg:grid-cols-2">
        {s.error ? <ErrorBlock error={s.error} /> : !s.data ? <LoadingBlock /> : <ShopForm settings={s.data} />}
        <div className="grid content-start gap-4">
          {a.data && <Profile admin={a.data} />}
          <Appearance />
          <BackupCenter />
          <Connection />
        </div>
      </div>
    </>
  );
}

function ShopForm({ settings }: { settings: Settings }) {
  const save = useDbMutation(db.saveSettings);
  const convert = useDbMutation(db.changeBaseCurrency);
  const [fxRate, setFxRate] = useState(1);
  const [fxLoading, setFxLoading] = useState(false);
  const [fxError, setFxError] = useState<string | null>(null);
  const [fxFetchedAt, setFxFetchedAt] = useState<string | null>(null);
  const [f, setF] = useState({
    shop_name: settings.shop_name, contact_email: settings.contact_email ?? "", contact_phone: settings.contact_phone ?? "",
    address: settings.address ?? "", currency: settings.currency, default_min_stock: String(settings.default_min_stock),
  });
  const [er, setEr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    if (f.currency === settings.currency) { setFxRate(1); setFxError(null); setFxFetchedAt(null); return; }
    const controller = new AbortController();
    setFxLoading(true); setFxError(null);
    void fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(settings.currency)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Exchange-rate provider is unavailable");
        return await response.json() as { result?: string; rates?: Record<string, number>; time_last_update_utc?: string };
      })
      .then((payload) => {
        const rate = payload.rates?.[f.currency];
        if (payload.result !== "success" || !rate || !Number.isFinite(rate)) throw new Error("No valid market rate was returned");
        setFxRate(rate);
        setFxFetchedAt(payload.time_last_update_utc ?? new Date().toISOString());
      })
      .catch((error: unknown) => { if (!controller.signal.aborted) setFxError(error instanceof Error ? error.message : "Could not fetch exchange rate"); })
      .finally(() => { if (!controller.signal.aborted) setFxLoading(false); });
    return () => controller.abort();
  }, [f.currency, settings.currency]);
  async function handle(e: FormEvent) {
    e.preventDefault();
    const x: Record<string, string> = {};
    const min = Number(f.default_min_stock);
    if (!f.shop_name.trim()) x["shop_name"] = "Shop name is required";
    if (f.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contact_email)) x["contact_email"] = "Enter a valid email";
    if (!Number.isInteger(min) || min < 0) x["default_min_stock"] = "Whole number, 0 or more";
    if (f.currency !== settings.currency && (fxLoading || fxError || !Number.isFinite(fxRate) || fxRate <= 0)) {
      x["currency"] = "A verified live exchange rate is required before changing the shop currency";
    }
    setEr(x);
    if (Object.keys(x).length) return;
    try {
      if (f.currency !== settings.currency) {
        const confirmed = window.confirm(`Convert all stored product prices and purchase/sales ledger amounts from ${settings.currency} to ${f.currency} using 1 ${settings.currency} = ${fxRate.toFixed(6)} ${f.currency}? Create a backup first. This changes the shop's base currency.`);
        if (!confirmed) return;
        await convert.mutateAsync({ newCurrency: f.currency, rate: fxRate });
      }
      await save.mutateAsync({ shop_name: f.shop_name.trim(), contact_email: f.contact_email.trim() || null, contact_phone: f.contact_phone.trim() || null,
        address: f.address.trim() || null, currency: f.currency, default_min_stock: min });
      toast.success(f.currency !== settings.currency
        ? "Settings saved. Existing product and transaction values were converted using the fetched rate."
        : "Settings saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save settings");
    }
  }
  return (
    <Panel title="Shop details">
      <form onSubmit={handle} noValidate className="grid gap-3 sm:grid-cols-2">
        <Field label="Shop name" htmlFor="st-name" error={er["shop_name"]} className="sm:col-span-2"><Input id="st-name" value={f.shop_name} onChange={(e) => set("shop_name")(e.target.value)} /></Field>
        <Field label="Contact email" htmlFor="st-email" error={er["contact_email"]}><Input id="st-email" type="email" value={f.contact_email} onChange={(e) => set("contact_email")(e.target.value)} /></Field>
        <Field label="Contact phone" htmlFor="st-phone"><Input id="st-phone" value={f.contact_phone} onChange={(e) => set("contact_phone")(e.target.value)} /></Field>
        <Field label="Address" htmlFor="st-addr" className="sm:col-span-2"><Textarea id="st-addr" rows={2} value={f.address} onChange={(e) => set("address")(e.target.value)} /></Field>
        <Field label="Currency" htmlFor="st-cur">
          <SelectBox id="st-cur" label="Currency" value={f.currency} onChange={set("currency")}
            options={[{ value: "INR", label: "Indian Rupee (₹)" }, { value: "USD", label: "US Dollar ($)" }, { value: "EUR", label: "Euro (€)" }, { value: "GBP", label: "Pound (£)" }, { value: "AED", label: "UAE Dirham (د.إ)" }, { value: "CAD", label: "Canadian Dollar (C$)" }, { value: "AUD", label: "Australian Dollar (A$)" }, { value: "JPY", label: "Japanese Yen (¥)" }]} />
          {f.currency !== settings.currency && <div className="mt-2 rounded-md bg-muted/50 p-2 text-xs">
            <p className="flex items-center gap-1 font-medium"><ArrowLeftRight className="size-3.5" /> Live market conversion</p>
            {fxLoading ? <p className="mt-1 text-muted-foreground">Fetching the latest rate…</p> : fxError ? <p className="mt-1 text-destructive">{fxError}</p> : <p className="mt-1 text-muted-foreground">1 {settings.currency} = {fxRate.toLocaleString("en-IN", { maximumFractionDigits: 6 })} {f.currency}. Existing product prices and transaction values will be converted.</p>}
            <p className="mt-1 text-muted-foreground">Source: open.er-api.com · {fxFetchedAt ? `Provider update: ${fxFetchedAt}` : "Rate is fetched when you change this setting."}</p>
          </div>}
          {er["currency"] && <p className="mt-1 text-xs text-destructive">{er["currency"]}</p>}
        </Field>
        <Field label="Default minimum stock" htmlFor="st-min" error={er["default_min_stock"]} hint="Used for new products">
          <Input id="st-min" type="number" min={0} step={1} value={f.default_min_stock} onChange={(e) => set("default_min_stock")(e.target.value)} />
        </Field>
        <div className="flex justify-end sm:col-span-2"><SubmitButton pending={save.isPending || convert.isPending || fxLoading}>Save settings</SubmitButton></div>
      </form>
    </Panel>
  );
}

function Profile({ admin }: { admin: Admin }) {
  const { demo, changePassword } = useAuth();
  const save = useDbMutation((n: string) => db.saveAdminName(admin.id, n));
  const [name, setName] = useState(admin.full_name ?? "");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Panel title="Your profile">
      <div className="grid gap-3">
        <p className="text-sm text-muted-foreground">Signed in as <span className="text-foreground">{admin.email ?? "admin"}</span></p>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) submit(save, name.trim(), "Name saved"); }}>
          <Field label="Display name" htmlFor="pf-name" className="flex-1"><Input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <SubmitButton pending={save.isPending}>Save</SubmitButton>
        </form>
        {!demo && (
          <form className="flex items-end gap-2" onSubmit={async (e) => {
            e.preventDefault();
            if (pw.length < 8) return void toast.error("Password must be at least 8 characters");
            setBusy(true);
            try { await changePassword(pw); toast.success("Password changed"); setPw(""); } catch (err) { toast.error(err instanceof Error ? err.message : "Could not change password"); }
            setBusy(false);
          }}>
            <Field label="New password" htmlFor="pf-pw" className="flex-1"><Input id="pf-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
            <SubmitButton pending={busy}>Change</SubmitButton>
          </form>
        )}
      </div>
    </Panel>
  );
}

function Appearance() {
  const { theme, setTheme } = useTheme();
  return (
    <Panel title="Appearance">
      <div className="grid grid-cols-2 gap-2">
        {(["dark", "light"] as const).map((t) => (
          <Button key={t} variant={theme === t ? "default" : "outline"} onClick={() => setTheme(t)} aria-pressed={theme === t}>
            {t === "dark" ? <Moon className="size-4" /> : <Sun className="size-4" />} {t === "dark" ? "Dark" : "Light"}
          </Button>
        ))}
      </div>
    </Panel>
  );
}

function Connection() {
  const qc = useQueryClient();
  return (
    <Panel title="Data connection">
      <div className="flex gap-3 text-sm">
        <Database className={`mt-0.5 size-4 shrink-0 ${isSupabaseConfigured ? "text-success" : "text-warning"}`} />
        {isSupabaseConfigured ? (
          <p>Connected to your database. Purchases, sales and adjustments run as single database operations, so stock can never go negative.</p>
        ) : (
          <div className="grid gap-3">
            <p>Running on <strong>sample data</strong> stored in this browser tab. Changes are lost on reload. Add <code className="font-mono text-xs">VITE_SUPABASE_URL</code> and <code className="font-mono text-xs">VITE_SUPABASE_PUBLISHABLE_KEY</code> and run the scripts in <code className="font-mono text-xs">database/</code> to save real data.</p>
            <Button variant="outline" size="sm" className="justify-self-start" onClick={() => { resetDemoStore(); void qc.invalidateQueries(); toast.success("Sample data reset"); }}>Reset sample data</Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
