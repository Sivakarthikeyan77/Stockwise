import type { InventoryData, Settings } from "./types";

export interface StockWiseBackupPayload {
  app: "StockWise";
  schemaVersion: 1 | 2;
  createdAt: string;
  data: { inventory: InventoryData; settings: Settings };
}
export interface StockWiseBackup extends StockWiseBackupPayload { checksum: string }

const DB_NAME = "stockwise-local-backups";
const STORE = "snapshots";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "createdAt" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local backup storage"));
  });
}

async function checksum(payload: StockWiseBackupPayload): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("Secure checksum support is unavailable in this browser");
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function buildBackup(inventory: InventoryData, settings: Settings): Promise<StockWiseBackup> {
  const payload: StockWiseBackupPayload = {
    app: "StockWise", schemaVersion: 2, createdAt: new Date().toISOString(),
    data: { inventory, settings },
  };
  return { ...payload, checksum: await checksum(payload) };
}

export async function verifyBackup(value: unknown): Promise<StockWiseBackup> {
  if (!value || typeof value !== "object") throw new Error("This is not a StockWise backup file");
  const candidate = value as StockWiseBackup;
  if (candidate.app !== "StockWise" || (candidate.schemaVersion !== 1 && candidate.schemaVersion !== 2) || !candidate.createdAt || !candidate.data?.inventory || !candidate.data?.settings) {
    throw new Error("Unsupported or incomplete backup format");
  }
  if (candidate.schemaVersion === 2) {
    const inv = candidate.data.inventory as unknown as Record<string, unknown>;
    const required = ["categories", "suppliers", "products", "purchases", "sales", "movements", "activity"];
    if (required.some((key) => !Array.isArray(inv[key]))) throw new Error("Backup is incomplete: one or more operational tables are missing");
    if (!Array.isArray(inv["purchase_items"]) || !Array.isArray(inv["sale_items"])) throw new Error("Backup is incomplete: transaction line items are missing");
  }
  const { checksum: supplied, ...payload } = candidate;
  const actual = await checksum(payload);
  if (!supplied || supplied !== actual) throw new Error("Backup verification failed. The file may be damaged or modified.");
  return candidate;
}

export async function saveLocalBackup(backup: StockWiseBackup): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(backup);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not save local backup"));
    tx.onabort = () => reject(tx.error ?? new Error("Local backup was cancelled"));
  });
  db.close();
}

export async function getLatestLocalBackup(): Promise<StockWiseBackup | null> {
  const db = await openDb();
  const result = await new Promise<StockWiseBackup | null>((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    request.onsuccess = () => {
      const rows = request.result as StockWiseBackup[];
      resolve(rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not read local backups"));
  });
  db.close();
  return result;
}

export function downloadBackup(backup: StockWiseBackup): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `StockWise-backup-${backup.createdAt.replace(/[:.]/g, "-")}.json`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
