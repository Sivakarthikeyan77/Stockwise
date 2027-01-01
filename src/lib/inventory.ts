import type { Product, Sale, StockStatus } from "./types";

/** Healthy: above threshold. Low: 1..threshold. Out: exactly zero. */
export function stockStatus(quantity: number, minStock: number): StockStatus {
  if (quantity <= 0) return "out";
  if (quantity <= minStock) return "low";
  return "healthy";
}

export const STATUS_LABEL: Record<StockStatus, string> = {
  healthy: "Healthy",
  low: "Low stock",
  out: "Out of stock",
};

/** Returns an error message when a sale line cannot be fulfilled, else null. */
export function validateSaleQuantity(requested: number, available: number): string | null {
  if (!Number.isInteger(requested) || requested <= 0) return "Quantity must be a whole number above zero";
  if (requested > available) return `Only ${available} in stock`;
  return null;
}

const CURRENCY_LOCALE: Record<string, string> = { INR: "en-IN", USD: "en-US", EUR: "de-DE", GBP: "en-GB" };

export function formatMoney(value: number, currency = "INR"): string {
  return new Intl.NumberFormat(CURRENCY_LOCALE[currency] ?? "en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

export function todayISO(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function makeReference(prefix: "PUR" | "SAL"): string {
  const date = todayISO().replace(/-/g, "");
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${date}-${rand}`;
}

export function inventoryValue(products: Product[]): number {
  return products.reduce((sum, p) => sum + p.quantity * Number(p.purchase_price), 0);
}

export function grossProfit(sales: Sale[]): { revenue: number; cost: number; profit: number } {
  const revenue = sales.reduce((s, x) => s + Number(x.total), 0);
  const cost = sales.reduce((s, x) => s + Number(x.cost_total), 0);
  return { revenue, cost, profit: revenue - cost };
}

export function topSelling(sales: Sale[], limit = 5) {
  const map = new Map<string, { name: string; sku: string; units: number; revenue: number }>();
  for (const s of sales)
    for (const i of s.sale_items) {
      const cur = map.get(i.sku) ?? { name: i.product_name, sku: i.sku, units: 0, revenue: 0 };
      cur.units += i.quantity;
      cur.revenue += Number(i.line_total);
      map.set(i.sku, cur);
    }
  return [...map.values()].sort((a, b) => b.units - a.units).slice(0, limit);
}

export function lastNDays(n: number): string[] {
  const out: string[] = [];
  const base = new Date(todayISO());
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export function downloadCSV(filename: string, rows: (string | number)[][]) {
  const csv = rows
    .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
