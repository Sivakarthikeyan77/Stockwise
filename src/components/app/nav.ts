import {
  LayoutDashboard, Package, Tags, Truck, Warehouse, BellRing, ShoppingCart, Receipt, BarChart3, Sparkles, Settings, PanelsTopLeft, ScanBarcode, ClipboardCheck,
} from "lucide-react";

export const NAV = [
  { to: "/portal", label: "My Portal", icon: PanelsTopLeft },
  { to: "/pos", label: "Bill Mate POS", icon: ScanBarcode },
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/products", label: "Products", icon: Package },
  { to: "/categories", label: "Categories", icon: Tags },
  { to: "/suppliers", label: "Suppliers", icon: Truck },
  { to: "/stock", label: "Stock Control", icon: Warehouse },
  { to: "/operations", label: "Operations Centre", icon: ClipboardCheck },
  { to: "/alerts", label: "Low Stock Alerts", icon: BellRing },
  { to: "/purchases", label: "Purchases", icon: ShoppingCart },
  { to: "/sales", label: "Sales", icon: Receipt },
  { to: "/reports", label: "Reports", icon: BarChart3 },
  { to: "/ai", label: "StockWise AI", icon: Sparkles },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export type NavPath = (typeof NAV)[number]["to"];

/** Search params used by quick-add links: ?new=1 opens the create form, product=<id> preselects. */
export function quickSearch(s: Record<string, unknown>): { new?: number; product?: string } {
  const out: { new?: number; product?: string } = {};
  if (s["new"] === 1 || s["new"] === "1") out.new = 1;
  if (typeof s["product"] === "string") out.product = s["product"];
  return out;
}

export interface ListSearch { q?: string | undefined; new?: number | undefined; product?: string | undefined }

/** Shared search params for list pages: q filters, new=1 opens the create form, product preselects. */
export function listSearch(s: Record<string, unknown>): ListSearch {
  const out: ListSearch = {};
  const q = s["q"];
  if (typeof q === "string" && q) out.q = q;
  else if (typeof q === "number") out.q = String(q);
  if (s["new"] === 1 || s["new"] === "1") out.new = 1;
  if (typeof s["product"] === "string") out.product = s["product"];
  return out;
}
