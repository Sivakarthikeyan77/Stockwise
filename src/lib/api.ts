import { queryOptions, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { demoDb, demoRead } from "./demo-store";
import { getSupabase, isSupabaseConfigured } from "./supabase";
import { usePortalRole } from "@/lib/portals";
import type {
  ActivityLog, Admin, Category, InventoryData, Product, Purchase, Sale, Settings, StockMovement, Supplier,
} from "./types";

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendlyError(res.error.message));
  return res.data as T;
}

export function friendlyError(message: string): string {
  if (message.includes("products_sku_key")) return "A product with this SKU already exists";
  if (message.includes("categories_name_key")) return "A category with this name already exists";
  if (message.includes("purchases_reference_key") || message.includes("sales_reference_key"))
    return "This reference is already used — please use another";
  if (message.includes("products_category_id_fkey"))
    return "This category still has products. Reassign them first.";
  if (message.includes("products_supplier_id_fkey"))
    return "This supplier still supplies products. Reassign them first.";
  if (message.includes("products_quantity_check")) return "Stock cannot go negative";
  return message;
}

const num = <T extends object>(rows: T[], keys: (keyof T)[]) =>
  rows.map((r) => {
    const o = { ...r };
    for (const k of keys) (o as Record<string, unknown>)[k as string] = Number(o[k]);
    return o;
  });

export const keys = {
  products: ["products"] as const,
  categories: ["categories"] as const,
  suppliers: ["suppliers"] as const,
  purchases: ["purchases"] as const,
  sales: ["sales"] as const,
  movements: ["movements"] as const,
  activity: ["activity"] as const,
  settings: ["settings"] as const,
  admin: ["admin"] as const,
};

export const productsQuery = queryOptions({
  queryKey: keys.products,
  queryFn: async () => {
    if (!isSupabaseConfigured) return demoRead.products();
    const sb = getSupabase();
    const { data: { user } } = await sb.auth.getUser();
    const { data: roleRow } = user ? await sb.from("user_roles").select("role").eq("user_id", user.id).maybeSingle() : { data: null };
    const cashier = !["owner", "manager", "restocking_employee"].includes(roleRow?.role ?? "");
    const columns = cashier ? "id,name,sku,barcode,description,category_id,supplier_id,selling_price,quantity,min_stock,gst_rate,expiry_required,base_unit,image_url,last_movement_at,created_at,updated_at" : "*";
    const rows = unwrap<Product[]>(await sb.from("products").select(columns).order("name"));
    return cashier
      ? rows.map((p) => ({ ...p, purchase_price: 0, selling_price: Number(p.selling_price), gst_rate: Number(p.gst_rate ?? 0) }))
      : num(rows, ["purchase_price", "selling_price", "gst_rate"]);
  },
});
export const categoriesQuery = queryOptions({
  queryKey: keys.categories,
  queryFn: async () => !isSupabaseConfigured ? demoRead.categories() : unwrap<Category[]>(await getSupabase().from("categories").select("*").order("name")),
});
export const suppliersQuery = queryOptions({
  queryKey: keys.suppliers,
  queryFn: async () => !isSupabaseConfigured ? demoRead.suppliers() : unwrap<Supplier[]>(await getSupabase().from("suppliers").select("*").order("code")),
});
export const purchasesQuery = queryOptions({
  queryKey: keys.purchases,
  queryFn: async () => !isSupabaseConfigured ? demoRead.purchases() :
    unwrap<Purchase[]>(
      await getSupabase().from("purchases").select("*, purchase_items(*)")
        .order("purchase_date", { ascending: false }).order("created_at", { ascending: false }),
    ).map((p) => ({ ...p, total: Number(p.total), purchase_items: num(p.purchase_items, ["unit_cost", "line_total"]) })),
});
export const salesQuery = queryOptions({
  queryKey: keys.sales,
  queryFn: async () => {
    if (!isSupabaseConfigured) return demoRead.sales();
    const sb = getSupabase();
    const { data: { user } } = await sb.auth.getUser();
    const { data: roleRow } = user ? await sb.from("user_roles").select("role").eq("user_id", user.id).maybeSingle() : { data: null };
    const manager = roleRow?.role === "manager";
    const cashier = !["owner", "manager"].includes(roleRow?.role ?? "");
    const fields = manager ? "id,reference,sale_date,created_at" : cashier ? "id,reference,sale_date,total,notes,created_at,sale_items(id,sale_id,product_id,product_name,sku,quantity,unit_price,line_total)" : "*, sale_items(*)";
    return unwrap<Sale[]>(await sb.from("sales").select(fields).order("sale_date", { ascending: false }).order("created_at", { ascending: false })).map((s) => manager
      ? ({ ...s, total: 0, cost_total: 0, notes: null, sale_items: [] })
      : ({ ...s, total: Number(s.total), cost_total: Number(s.cost_total ?? 0), sale_items: num(s.sale_items, cashier ? ["unit_price", "line_total"] : ["unit_price", "unit_cost", "line_total"]) }));
  },
});
export const movementsQuery = queryOptions({
  queryKey: keys.movements,
  queryFn: async () => !isSupabaseConfigured ? demoRead.movements() :
    unwrap<StockMovement[]>(
      await getSupabase().from("stock_movements").select("*").order("created_at", { ascending: false }).limit(300),
    ),
});
export const activityQuery = queryOptions({
  queryKey: keys.activity,
  queryFn: async () => !isSupabaseConfigured ? demoRead.activity() :
    unwrap<ActivityLog[]>(
      await getSupabase().from("activity_logs").select("*").order("created_at", { ascending: false }).limit(500),
    ),
});
export const settingsQuery = queryOptions({
  queryKey: keys.settings,
  queryFn: async () => !isSupabaseConfigured ? demoRead.settings() : unwrap<Settings>(await getSupabase().from("settings").select("*").eq("id", 1).single()),
});
export const adminQuery = queryOptions({
  queryKey: keys.admin,
  queryFn: async () => {
    if (!isSupabaseConfigured) return demoRead.admin();
    const { data } = await getSupabase().auth.getUser();
    if (!data.user) return null;
    const res = await getSupabase().from("admins").select("*").eq("id", data.user.id).maybeSingle();
    return (res.data as Admin | null) ?? { id: data.user.id, email: data.user.email ?? null, full_name: null };
  },
});

/** Everything at once, for dashboard, reports and the AI assistant. */
export function useInventory() {
  const { role } = usePortalRole();
  const needSuppliers = role !== "billing_employee";
  const needPurchases = role === "owner" || role === "manager" || role === "restocking_employee";
  const needSales = role !== "restocking_employee";
  const p = useQuery(productsQuery);
  const c = useQuery(categoriesQuery);
  const s = useQuery({ ...suppliersQuery, enabled: needSuppliers });
  const pu = useQuery({ ...purchasesQuery, enabled: needPurchases });
  const sa = useQuery({ ...salesQuery, enabled: needSales });
  const m = useQuery(movementsQuery);
  const a = useQuery(activityQuery);
  const all = [p, c, m, a, ...(needSuppliers ? [s] : []), ...(needPurchases ? [pu] : []), ...(needSales ? [sa] : [])];
  const data: InventoryData | null = p.data && c.data && m.data && a.data &&
    (!needSuppliers || s.data) && (!needPurchases || pu.data) && (!needSales || sa.data)
      ? { products: p.data, categories: c.data, suppliers: s.data ?? [], purchases: pu.data ?? [], sales: sa.data ?? [], movements: m.data, activity: a.data }
      : null;
  return { data, isLoading: all.some((q) => q.isLoading), error: all.find((q) => q.error)?.error ?? null };
}

export function useSettings() {
  const q = useQuery(settingsQuery);
  return { settings: q.data, currency: q.data?.currency ?? "INR" };
}

const ALL_KEYS = Object.values(keys);

/** Mutation helper: runs fn and refreshes every inventory query (stock, alerts, reports). */
export function useDbMutation<V>(fn: (vars: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(ALL_KEYS.map((k) => qc.invalidateQueries({ queryKey: k }))),
  });
}

export async function logActivity(action: string, entity: string, details: string) {
  if (!isSupabaseConfigured) { await demoDb.logActivity(action, entity, details); return; }
  await getSupabase().from("activity_logs").insert({ action, entity, details });
}

const liveDb = {
  async saveProduct(p: Partial<Product> & { id?: string }) {
    const { id, ...rest } = p;
    if (id) {
      const { quantity: _q, ...noQty } = rest; // stock changes only through movements
      const updated = unwrap<Product>(await getSupabase().from("products").update(noQty).eq("id", id).select().single());
      await logActivity("updated", "product", `${rest.name} (${rest.sku})`);
      return updated;
    } else {
      const created = unwrap<Product>(await getSupabase().from("products").insert(rest).select().single());
      await logActivity("created", "product", `${created.name} (${created.sku})`);
      return created;
    }
  },
  async deleteProduct(p: Product) {
    unwrap(await getSupabase().from("products").delete().eq("id", p.id));
    await logActivity("deleted", "product", `${p.name} (${p.sku})`);
  },
  async saveCategory(c: { id?: string; name: string; description: string | null }) {
    const { id, ...rest } = c;
    if (id) unwrap(await getSupabase().from("categories").update(rest).eq("id", id));
    else unwrap(await getSupabase().from("categories").insert(rest));
    await logActivity(id ? "updated" : "created", "category", rest.name);
  },
  async deleteCategory(c: Category, reassignTo: string | null) {
    if (reassignTo) unwrap(await getSupabase().from("products").update({ category_id: reassignTo }).eq("category_id", c.id));
    unwrap(await getSupabase().from("categories").delete().eq("id", c.id));
    await logActivity("deleted", "category", c.name);
  },
  async saveSupplier(s: Partial<Supplier> & { name: string }) {
    const { id, code: _c, created_at: _d, ...rest } = s;
    if (id) unwrap(await getSupabase().from("suppliers").update(rest).eq("id", id));
    else unwrap(await getSupabase().from("suppliers").insert(rest));
    await logActivity(id ? "updated" : "created", "supplier", rest.name);
  },
  async deleteSupplier(s: Supplier) {
    unwrap(await getSupabase().from("suppliers").delete().eq("id", s.id));
    await logActivity("deleted", "supplier", s.name);
  },
  async recordPurchase(v: { reference: string; supplier_id: string; date: string; notes: string; items: { product_id: string; quantity: number; unit_price: number; batch_code?: string; expiry_date?: string }[] }) {
    unwrap(await getSupabase().rpc("stockwise_record_purchase_batches", {
      p_reference: v.reference, p_supplier_id: v.supplier_id, p_date: v.date, p_notes: v.notes || null, p_items: v.items,
    }));
  },
  async recordSale(v: { reference: string; date: string; notes: string; items: { product_id: string; quantity: number; unit_price: number }[]; discountAmount?: number; customerName?: string; customerPhone?: string }) {
    unwrap(await getSupabase().rpc("stockwise_record_sale_discount", {
      p_reference: v.reference, p_date: v.date, p_notes: v.notes || null, p_items: v.items,
      p_discount_amount: v.discountAmount ?? 0, p_customer_name: v.customerName ?? null, p_customer_phone: v.customerPhone ?? null,
    }));
  },
  async adjustStock(v: { product_id: string; quantity: number; reason: string }) {
    unwrap(await getSupabase().rpc("adjust_stock", { p_product_id: v.product_id, p_new_quantity: v.quantity, p_reason: v.reason }));
  },
  async changeBaseCurrency(v: { newCurrency: string; rate: number }) {
    unwrap(await getSupabase().rpc("change_base_currency", { p_new_currency: v.newCurrency, p_rate: v.rate }));
  },
  async saveSettings(s: Partial<Settings>) {
    unwrap(await getSupabase().from("settings").update({ ...s, updated_at: new Date().toISOString() }).eq("id", 1));
    await logActivity("updated", "settings", "Shop settings changed");
  },
  async saveAdminName(id: string, full_name: string) {
    unwrap(await getSupabase().from("admins").update({ full_name }).eq("id", id));
  },
};

/** Uses the real database when it is connected, otherwise the clearly-labelled in-browser sample data. */
export const db: typeof liveDb = isSupabaseConfigured ? liveDb : demoDb;
