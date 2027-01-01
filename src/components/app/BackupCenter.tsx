import { useEffect, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Archive, CheckCircle2, FileSpreadsheet, HardDrive, RotateCcw, ShieldCheck, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { settingsQuery, useInventory } from "@/lib/api";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { resetDemoStore } from "@/lib/demo-store";
import { buildBackup, downloadBackup, getLatestLocalBackup, saveLocalBackup, verifyBackup, type StockWiseBackup } from "@/lib/local-backup";
import { formatDateTime } from "@/lib/format";
import type { InventoryData, Settings } from "@/lib/types";

function csvCell(value: unknown): string {
  const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}
function downloadCsv(name: string, headers: string[], rows: unknown[][]) {
  const content = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function downloadOperationalCsvs(inventory: InventoryData) {
  const stamp = new Date().toISOString().slice(0, 10);
  downloadCsv(`StockWise-categories-${stamp}.csv`, ["id", "name", "description", "created_at"], inventory.categories.map((x) => [x.id, x.name, x.description, x.created_at]));
  downloadCsv(`StockWise-suppliers-${stamp}.csv`, ["id", "code", "name", "contact_person", "phone", "email", "address", "created_at"], inventory.suppliers.map((x) => [x.id, x.code, x.name, x.contact_person, x.phone, x.email, x.address, x.created_at]));
  downloadCsv(`StockWise-products-${stamp}.csv`, ["id", "name", "sku", "description", "category_id", "supplier_id", "purchase_price", "selling_price", "quantity", "min_stock", "image_url", "last_movement_at", "created_at", "updated_at"], inventory.products.map((x) => [x.id, x.name, x.sku, x.description, x.category_id, x.supplier_id, x.purchase_price, x.selling_price, x.quantity, x.min_stock, x.image_url, x.last_movement_at, x.created_at, x.updated_at]));
  downloadCsv(`StockWise-purchases-${stamp}.csv`, ["id", "reference", "supplier_id", "supplier_name", "purchase_date", "total", "notes", "created_at", "purchase_items"], inventory.purchases.map((x) => [x.id, x.reference, x.supplier_id, x.supplier_name, x.purchase_date, x.total, x.notes, x.created_at, x.purchase_items]));
  downloadCsv(`StockWise-sales-${stamp}.csv`, ["id", "reference", "sale_date", "total", "cost_total", "notes", "created_at", "sale_items"], inventory.sales.map((x) => [x.id, x.reference, x.sale_date, x.total, x.cost_total, x.notes, x.created_at, x.sale_items]));
  downloadCsv(`StockWise-purchase-items-${stamp}.csv`, ["id", "purchase_id", "product_id", "product_name", "sku", "quantity", "unit_cost", "line_total"], inventory.purchases.flatMap((x) => x.purchase_items ?? []).map((x) => [x.id, x.purchase_id, x.product_id, x.product_name, x.sku, x.quantity, x.unit_cost, x.line_total]));
  downloadCsv(`StockWise-sale-items-${stamp}.csv`, ["id", "sale_id", "product_id", "product_name", "sku", "quantity", "unit_price", "unit_cost", "line_total"], inventory.sales.flatMap((x) => x.sale_items ?? []).map((x) => [x.id, x.sale_id, x.product_id, x.product_name, x.sku, x.quantity, x.unit_price, x.unit_cost, x.line_total]));
  downloadCsv(`StockWise-stock-movements-${stamp}.csv`, ["id", "product_id", "product_name", "sku", "type", "quantity_change", "quantity_after", "reference", "created_at"], inventory.movements.map((x) => [x.id, x.product_id, x.product_name, x.sku, x.type, x.quantity_change, x.quantity_after, x.reference, x.created_at]));
  downloadCsv(`StockWise-activity-${stamp}.csv`, ["id", "action", "entity", "details", "created_at"], inventory.activity.map((x) => [x.id, x.action, x.entity, x.details, x.created_at]));
}

export function BackupCenter() {
  const { data: loadedInventory } = useInventory();
  const { data: loadedSettings } = useQuery(settingsQuery);
  const queryClient = useQueryClient();
  const [latest, setLatest] = useState<StockWiseBackup | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<StockWiseBackup | null>(null);
  const [importSummary, setImportSummary] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getLatestLocalBackup().then(async (backup) => {
      if (!backup) return;
      try { await verifyBackup(backup); if (active) setLatest(backup); }
      catch { if (active) setLatest(null); }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  async function readCompleteSnapshot(): Promise<{ inventory: InventoryData; settings: Settings }> {
    if (isSupabaseConfigured) {
      const { data, error } = await getSupabase().rpc("export_stockwise_operational_backup");
      if (error) throw new Error(`Database backup failed: ${error.message}. Run database/05_safe_backup_reset_restore.sql first.`);
      const result = data as { inventory?: InventoryData; settings?: Settings } | null;
      if (!result?.inventory || !result.settings) throw new Error("The database returned an incomplete backup. Nothing was changed.");
      return { inventory: result.inventory, settings: result.settings };
    }
    if (!loadedInventory || !loadedSettings) throw new Error("Shop data is still loading");
    const inventory: InventoryData = {
      ...loadedInventory,
      purchase_items: loadedInventory.purchases.flatMap((purchase) => purchase.purchase_items ?? []),
      sale_items: loadedInventory.sales.flatMap((sale) => sale.sale_items ?? []),
    };
    return { inventory, settings: loadedSettings };
  }

  async function createVerifiedBackup(downloadCsv = false): Promise<StockWiseBackup> {
    const snapshot = await readCompleteSnapshot();
    const backup = await buildBackup(snapshot.inventory, snapshot.settings);
    await verifyBackup(backup);
    await saveLocalBackup(backup);
    const saved = await getLatestLocalBackup();
    if (!saved || saved.createdAt !== backup.createdAt) throw new Error("Backup could not be read back from local storage. Destructive action cancelled.");
    await verifyBackup(saved);
    downloadBackup(backup);
    if (downloadCsv) downloadOperationalCsvs(snapshot.inventory);
    setLatest(backup);
    return backup;
  }

  // Keep the existing daily browser snapshot behaviour, now using the complete server export.
  useEffect(() => {
    if (!loadedInventory || !loadedSettings) return;
    const key = `stockwise-auto-backup-${new Date().toISOString().slice(0, 10)}`;
    try { if (localStorage.getItem(key)) return; } catch { return; }
    let cancelled = false;
    void (async () => {
      try {
        const snapshot = await readCompleteSnapshot();
        const backup = await buildBackup(snapshot.inventory, snapshot.settings);
        await verifyBackup(backup);
        await saveLocalBackup(backup);
        const saved = await getLatestLocalBackup();
        if (!saved || saved.createdAt !== backup.createdAt) throw new Error("Automatic backup read-back verification failed");
        await verifyBackup(saved);
        if (!cancelled) {
          try { localStorage.setItem(key, backup.createdAt); } catch { /* IndexedDB backup remains available. */ }
          setLatest(backup);
        }
      } catch {
        // Never mark an automatic backup complete unless verification succeeds.
      }
    })();
    return () => { cancelled = true; };
  }, [loadedInventory?.products, loadedInventory?.categories, loadedInventory?.suppliers, loadedInventory?.purchases, loadedInventory?.sales, loadedInventory?.movements, loadedInventory?.activity, loadedSettings]);

  async function createBackup() {
    setBusy(true);
    try {
      await createVerifiedBackup(true);
      toast.success("Complete backup verified in this browser and downloaded. CSV exports were generated too.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Backup failed");
    } finally { setBusy(false); }
  }

  async function inspectImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true); setPendingRestore(null); setImportSummary(null);
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const backup = await verifyBackup(parsed);
      const inv = backup.data.inventory;
      const count = inv.products.length + inv.categories.length + inv.suppliers.length + inv.purchases.length + inv.sales.length;
      if (backup.schemaVersion !== 2) throw new Error("This older backup can be verified but cannot be restored by the new recovery tool. Create a fresh StockWise 2.0 backup first.");
      setPendingRestore(backup);
      setImportSummary(`${formatDateTime(backup.createdAt)} · ${count} records across products, categories, suppliers, purchases and sales. SHA-256 verified; ready to restore.`);
      toast.success("Backup verified. No database data has been changed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read backup");
    } finally { setBusy(false); }
  }

  async function restoreBackup() {
    if (!pendingRestore) return;
    const answer = window.prompt("This replaces current inventory and transaction records. Admin login and shop settings are preserved. Type RESTORE STOCKWISE to continue.");
    if (answer !== "RESTORE STOCKWISE") return;
    setBusy(true);
    try {
      // A verified snapshot of the current database is mandatory before replacement.
      await createVerifiedBackup(true);
      if (!isSupabaseConfigured) throw new Error("Restore into sample-data mode is not supported. Connect Supabase and run the recovery migration.");
      const { error } = await getSupabase().rpc("restore_stockwise_operational_backup", { p_backup: pendingRestore });
      if (error) throw new Error(error.message);
      setPendingRestore(null); setImportSummary(null);
      await queryClient.invalidateQueries();
      toast.success("Backup restored. Your current admin login and shop settings were preserved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Restore failed");
    } finally { setBusy(false); }
  }

  async function resetOperationalData() {
    const answer = window.prompt("This permanently clears products, categories, suppliers, sales, purchases, stock movements and activity history. Admin login and shop settings stay. Type RESET STOCKWISE to continue.");
    if (answer !== "RESET STOCKWISE") return;
    setBusy(true);
    try {
      // Fail closed: no reset unless a full backup is created, saved, read back and checksum-verified.
      await createVerifiedBackup(true);
      if (!isSupabaseConfigured) {
        resetDemoStore();
        await queryClient.invalidateQueries();
        toast.success("Sample data has been reset to its original demo state. A verified backup was saved first.");
        return;
      }
      const { error } = await getSupabase().rpc("reset_stockwise_operational_data");
      if (error) throw new Error(`${error.message}. Confirm database/05_safe_backup_reset_restore.sql has been installed. No reset was completed unless the database confirms success.`);
      await queryClient.invalidateQueries();
      toast.success("Operational data reset. Admin login and shop settings were preserved; the verified backup is available locally.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Reset cancelled because the backup or reset failed");
    } finally { setBusy(false); }
  }

  return (
    <section className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2"><HardDrive className="size-4 text-primary" /><h3 className="font-semibold">Backup, restore & safe reset</h3></div>
      <p className="mb-4 text-sm text-muted-foreground">Full operational snapshots include all products, categories, suppliers, purchases and line items, sales and line items, stock movements and activity history. The admin account and shop settings are kept separate.</p>
      <div className="mb-4 rounded-lg bg-muted/50 p-3">
        <div className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="size-4 text-success" />{latest ? "Latest verified local backup" : "No verified local backup found"}</div>
        <p className="mt-1 text-xs text-muted-foreground">{latest ? `${formatDateTime(latest.createdAt)} · SHA-256 verified · version ${latest.schemaVersion}` : "Create a backup before attempting a reset or restore."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void createBackup()} disabled={busy} size="sm"><Archive className="mr-2 size-4" />Create full backup + CSVs</Button>
        <label className={`inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted ${busy ? "pointer-events-none opacity-50" : ""}`}>
          <Upload className="mr-2 size-4" />Verify backup file
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void inspectImport(e)} disabled={busy} />
        </label>
        {isSupabaseConfigured && <Button onClick={() => void resetOperationalData()} disabled={busy} variant="destructive" size="sm"><Trash2 className="mr-2 size-4" />Complete reset</Button>}
        {!isSupabaseConfigured && <Button onClick={() => void resetOperationalData()} disabled={busy} variant="destructive" size="sm"><Trash2 className="mr-2 size-4" />Reset sample data</Button>}
      </div>
      {importSummary && <div className="mt-3 rounded-lg border border-success/30 bg-success/5 p-3"><p className="flex items-start gap-2 text-xs text-success"><CheckCircle2 className="size-4 shrink-0" />{importSummary}</p>{pendingRestore && <Button className="mt-3" size="sm" onClick={() => void restoreBackup()} disabled={busy || !isSupabaseConfigured}><RotateCcw className="mr-2 size-4" />Restore verified backup</Button>}</div>}
      <div className="mt-4 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-muted-foreground"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" /><p>Before a destructive action, StockWise creates a complete JSON backup, verifies its SHA-256 checksum, saves it to this browser's IndexedDB and reads it back. It also generates CSV exports. The browser cannot confirm that a downloaded file reached a physical folder, so keep a downloaded copy on another drive. Restore replaces operational records only; the current admin login and shop settings remain unchanged.</p></div>
      {!isSupabaseConfigured && <p className="mt-3 text-xs text-muted-foreground">Sample-data mode only: reset reloads the original demo dataset. Connect Supabase and install the recovery migration to use database reset and restore.</p>}
    </section>
  );
}
