import { formatMoney, grossProfit, inventoryValue, lastNDays, stockStatus, todayISO, topSelling } from "./inventory";
import type { InventoryData } from "./types";

/** Compact, factual snapshot of the inventory that the AI model reasons over. */
export function buildSnapshot(d: InventoryData) {
  const catName = new Map(d.categories.map((c) => [c.id, c.name]));
  const supName = new Map(d.suppliers.map((s) => [s.id, s.name]));
  const today = todayISO();
  const days = lastNDays(14);
  const todaySales = d.sales.filter((s) => s.sale_date === today);
  const last14 = d.sales.filter((s) => s.sale_date >= (days[0] ?? today));
  const unitsSold30 = new Map<string, number>();
  const since30 = lastNDays(30)[0] ?? today;
  for (const s of d.sales) if (s.sale_date >= since30) for (const i of s.sale_items)
    unitsSold30.set(i.sku, (unitsSold30.get(i.sku) ?? 0) + i.quantity);

  return {
    generated_on: today,
    totals: {
      products: d.products.length,
      stock_units: d.products.reduce((s, p) => s + p.quantity, 0),
      inventory_value_at_cost: inventoryValue(d.products),
      today_sales_revenue: todaySales.reduce((s, x) => s + x.total, 0),
      today_sales_count: todaySales.length,
      last_14_days: grossProfit(last14),
    },
    products: d.products.map((p) => ({
      name: p.name, sku: p.sku, category: catName.get(p.category_id ?? "") ?? "Uncategorised",
      supplier: supName.get(p.supplier_id ?? "") ?? "—", qty: p.quantity, min: p.min_stock,
      status: stockStatus(p.quantity, p.min_stock), cost: p.purchase_price, price: p.selling_price,
      units_sold_last_30_days: unitsSold30.get(p.sku) ?? 0,
    })),
    daily_sales_last_14_days: days.map((day) => ({
      date: day,
      revenue: d.sales.filter((s) => s.sale_date === day).reduce((a, s) => a + s.total, 0),
    })),
    top_sellers: topSelling(d.sales, 5),
    recent_movements: d.movements.slice(0, 15).map((m) => ({
      when: m.created_at.slice(0, 16), product: m.product_name, type: m.type, change: m.quantity_change, after: m.quantity_after,
    })),
    recent_purchases: d.purchases.slice(0, 5).map((p) => ({ ref: p.reference, supplier: p.supplier_name, date: p.purchase_date, total: p.total })),
  };
}

export type Snapshot = ReturnType<typeof buildSnapshot>;

/** Clearly-labelled local rule-based insights. Every figure comes from the snapshot. */
export function ruleBasedAnswer(question: string, s: Snapshot, currency = "INR"): string {
  const q = question.toLowerCase();
  const m = (v: number) => formatMoney(v, currency);
  const lines: string[] = [];
  const need = s.products.filter((p) => p.status !== "healthy").sort((a, b) => a.qty - b.qty);

  if (/^(hi|hello|hey|good morning|good afternoon|good evening)[!.\s]*$/.test(q)) {
    return "Hi! I'm StockWise AI. I can help with stock, sales trends, restocking, product performance and business questions. What would you like to look into?";
  }

  const restock = () => {
    if (!need.length) {
      lines.push("All products are above their minimum stock threshold.");
      return;
    }
    lines.push(`**${need.length} product(s) need restocking:**`);
    for (const p of need.slice(0, 10)) {
      const suggest = Math.max(p.min * 2 - p.qty, p.units_sold_last_30_days - p.qty, p.min);
      lines.push(`- ${p.name} (${p.sku}) — ${p.qty} left, min ${p.min} · ${p.status === "out" ? "OUT OF STOCK" : "low"} · suggest ordering ~${suggest} from ${p.supplier}`);
    }
  };

  const out = s.products.filter((p) => p.status === "out");
  if (/out of stock|sold out|zero stock|unavailable/.test(q)) {
    if (!out.length) lines.push("No products are out of stock right now.");
    else {
      lines.push(`**${out.length} product(s) are out of stock:**`);
      for (const p of out) lines.push(`- ${p.name} (${p.sku}) · min ${p.min} · ${p.units_sold_last_30_days} sold in last 30 days · supplier ${p.supplier}`);
    }
  } else if (/^(low|low stock|low-stock)|low.?stock (analysis|report|items|products)|which .*low/.test(q)) {
    const low = need.filter((p) => p.status === "low");
    if (!low.length) lines.push("No products are in the low-stock band (1 to minimum).");
    else {
      lines.push(`**${low.length} product(s) are low on stock:**`);
      for (const p of low) {
        const cover = p.units_sold_last_30_days ? Math.round((p.qty / p.units_sold_last_30_days) * 30) : null;
        lines.push(`- ${p.name} — ${p.qty} of min ${p.min}${cover !== null ? ` · about ${cover} day(s) of cover at the recent sales rate` : " · no sales in 30 days"}`);
      }
    }
  } else if (/inventory (summary|overview|value)|stock (summary|overview|value)|how much stock|worth/.test(q) && !/categor/.test(q)) {
    lines.push(`**Inventory summary:** ${s.totals.products} products, ${s.totals.stock_units} units, valued at ${m(s.totals.inventory_value_at_cost)} at cost.`);
    const retail = s.products.reduce((a, p) => a + p.qty * p.price, 0);
    lines.push(`Retail value of stock on hand: ${m(retail)} (potential margin ${m(retail - s.totals.inventory_value_at_cost)}).`);
    lines.push(`Status: ${s.products.filter((p) => p.status === "healthy").length} healthy · ${need.length - out.length} low · ${out.length} out of stock.`);
    const dead = s.products.filter((p) => p.qty > 0 && p.units_sold_last_30_days === 0);
    if (dead.length) lines.push(`${dead.length} product(s) with stock have not sold in 30 days: ${dead.slice(0, 5).map((p) => p.name).join(", ")}${dead.length > 5 ? "…" : ""}.`);
  } else if (/restock|running out|low|reorder|purchase next|should i (buy|purchase|order)/.test(q)) restock();
  else if (/today/.test(q)) {
    lines.push(`Today's sales: **${m(s.totals.today_sales_revenue)}** across ${s.totals.today_sales_count} transaction(s).`);
  } else if (/categor/.test(q)) {
    const byCat = new Map<string, { units: number; value: number }>();
    for (const p of s.products) {
      const c = byCat.get(p.category) ?? { units: 0, value: 0 };
      c.units += p.qty; c.value += p.qty * p.cost; byCat.set(p.category, c);
    }
    const byValue = /value|worth/.test(q);
    const sorted = [...byCat.entries()].sort((a, b) => (byValue ? b[1].value - a[1].value : b[1].units - a[1].units));
    const top = sorted[0];
    if (top && byValue) lines.push(`**${top[0]}** has the highest inventory value: ${m(top[1].value)} at cost (${top[1].units} units).`);
    else if (top) lines.push(`**${top[0]}** holds the most stock with ${top[1].units} units (${m(top[1].value)} at cost).`);
    for (const [name, c] of sorted) lines.push(`- ${name}: ${c.units} units · ${m(c.value)}`);
  } else if (/best|top|selling|perform/.test(q)) {
    if (!s.top_sellers.length) lines.push("No sales recorded yet.");
    else {
      lines.push("**Best-selling products (all recorded sales):**");
      s.top_sellers.forEach((t, i) => lines.push(`${i + 1}. ${t.name} — ${t.units} units · ${m(t.revenue)} revenue`));
    }
  } else if (/activity|recent|summar|movement/.test(q)) {
    lines.push(`Inventory: ${s.totals.products} products, ${s.totals.stock_units} units, worth ${m(s.totals.inventory_value_at_cost)} at cost.`);
    lines.push(`Last 14 days: revenue ${m(s.totals.last_14_days.revenue)}, cost of goods ${m(s.totals.last_14_days.cost)}, estimated gross profit ${m(s.totals.last_14_days.profit)}.`);
    lines.push("**Recent stock movements:**");
    for (const mv of s.recent_movements.slice(0, 8))
      lines.push(`- ${mv.when.replace("T", " ")} · ${mv.product} · ${mv.type} ${mv.change > 0 ? "+" : ""}${mv.change} → ${mv.after}`);
  } else if (/trend|week|sales|revenue|profit/.test(q)) {
    const half = s.daily_sales_last_14_days;
    const a = half.slice(0, 7).reduce((x, d) => x + d.revenue, 0);
    const b = half.slice(7).reduce((x, d) => x + d.revenue, 0);
    const pct = a ? Math.round(((b - a) / a) * 100) : 0;
    lines.push(`Revenue last 7 days: **${m(b)}** vs previous 7 days ${m(a)} (${a ? `${pct >= 0 ? "+" : ""}${pct}%` : "no earlier sales to compare"}).`);
    lines.push(`Last 14 days: revenue ${m(s.totals.last_14_days.revenue)}, cost ${m(s.totals.last_14_days.cost)}, estimated gross profit ${m(s.totals.last_14_days.profit)}.`);
    lines.push(`Today so far: ${m(s.totals.today_sales_revenue)} from ${s.totals.today_sales_count} sale(s).`);
  } else {
    lines.push(`Inventory overview: ${s.totals.products} products, ${s.totals.stock_units} units in stock, valued at ${m(s.totals.inventory_value_at_cost)}.`);
    lines.push(`${need.filter((p) => p.status === "low").length} low-stock and ${need.filter((p) => p.status === "out").length} out-of-stock products.`);
    lines.push("Try asking about restocking, out-of-stock items, low stock, best sellers, categories, sales trends or an inventory summary.");
  }
  return lines.join("\n");
}
