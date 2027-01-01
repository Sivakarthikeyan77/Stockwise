import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Download, IndianRupee, Package, Printer, Receipt, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InventoryGate } from "@/components/app/InventoryGate";
import { SeriesChart, shortDay } from "@/components/app/charts";
import { SelectBox } from "@/components/app/forms";
import { EmptyState, KpiCard, Mono, PageHeader, Panel } from "@/components/app/ui-bits";
import { pageHead } from "@/lib/head";
import { downloadCSV, formatMoney, grossProfit, inventoryValue, lastNDays, STATUS_LABEL, stockStatus, topSelling } from "@/lib/inventory";
import type { InventoryData } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => pageHead("Reports", "Sales, purchases, profit and stock valuation reports."),
  component: Page,
});

function Page() {
  const [range, setRange] = useState("30");
  return (
    <>
      <PageHeader title="Reports" description="Sales, purchases, profit and stock valuation for the period you choose."
        actions={<>
          <SelectBox label="Period" value={range} onChange={setRange} className="w-36"
            options={[{ value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }]} />
          <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="size-4" /> Print</Button>
        </>} />
      <InventoryGate>{(d, currency) => <Body d={d} currency={currency} days={Number(range)} />}</InventoryGate>
    </>
  );
}

function Body({ d, currency, days }: { d: InventoryData; currency: string; days: number }) {
  const range = lastNDays(days);
  const since = range[0] ?? "";
  const sales = d.sales.filter((s) => s.sale_date >= since);
  const purchases = d.purchases.filter((p) => p.purchase_date >= since);
  const gp = grossProfit(sales);
  const spent = purchases.reduce((s, p) => s + p.total, 0);
  const step = days > 30 ? 7 : 1;
  const chart: Record<string, string | number>[] = [];
  for (let i = 0; i < range.length; i += step) {
    const bucket = range.slice(i, i + step);
    const inB = (x: string) => x >= (bucket[0] ?? "") && x <= (bucket[bucket.length - 1] ?? "");
    const bs = sales.filter((s) => inB(s.sale_date));
    chart.push({ label: shortDay(bucket[0] ?? ""), Revenue: bs.reduce((a, s) => a + s.total, 0), Profit: bs.reduce((a, s) => a + s.total - s.cost_total, 0) });
  }
  const top = topSelling(sales, 10);
  const catName = new Map(d.categories.map((c) => [c.id, c.name]));
  const byCat = new Map<string, { units: number; cost: number; retail: number; products: number }>();
  for (const p of d.products) {
    const k = catName.get(p.category_id ?? "") ?? "Uncategorised";
    const c = byCat.get(k) ?? { units: 0, cost: 0, retail: 0, products: 0 };
    c.units += p.quantity; c.cost += p.quantity * p.purchase_price; c.retail += p.quantity * p.selling_price; c.products += 1;
    byCat.set(k, c);
  }
  const cats = [...byCat.entries()].sort((a, b) => b[1].cost - a[1].cost);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Revenue" value={formatMoney(gp.revenue, currency)} icon={Receipt} hint={`${sales.length} sale(s)`} />
        <KpiCard label="Gross profit" value={formatMoney(gp.profit, currency)} icon={TrendingUp} tone="success"
          hint={gp.revenue ? `${((gp.profit / gp.revenue) * 100).toFixed(1)}% margin` : "No sales"} />
        <KpiCard label="Purchases" value={formatMoney(spent, currency)} icon={Package} tone="warning" hint={`${purchases.length} purchase(s)`} />
        <KpiCard label="Stock value (cost)" value={formatMoney(inventoryValue(d.products), currency)} icon={IndianRupee} hint="Right now" />
      </div>
      <Panel title={`Revenue and profit · ${days > 30 ? "weekly" : "daily"}`}><SeriesChart data={chart} series={["Revenue", "Profit"]} currency={currency} /></Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Top products by units sold" bodyClassName="p-0" action={
          <Button variant="ghost" size="sm" disabled={!top.length} onClick={() => downloadCSV("top-products.csv", [["Product", "SKU", "Units", "Revenue"], ...top.map((t) => [t.name, t.sku, t.units, t.revenue])])}><Download className="size-4" /> CSV</Button>}>
          {top.length === 0 ? <EmptyState title="No sales in this period" /> : (
            <table className="w-full text-sm"><tbody className="divide-y">{top.map((t, i) => (
              <tr key={t.sku}><td className="tabular w-8 px-4 py-2 text-muted-foreground">{i + 1}</td>
                <td className="py-2"><p>{t.name}</p><Mono>{t.sku}</Mono></td>
                <td className="tabular px-3 py-2 text-right">{t.units}</td><td className="tabular px-4 py-2 text-right">{formatMoney(t.revenue, currency)}</td></tr>))}
            </tbody></table>
          )}
        </Panel>
        <Panel title="Stock valuation by category" bodyClassName="p-0" action={
          <Button variant="ghost" size="sm" onClick={() => downloadCSV("stock-valuation.csv", [["Product", "SKU", "Category", "Quantity", "Cost value", "Retail value", "Status"],
            ...d.products.map((p) => [p.name, p.sku, catName.get(p.category_id ?? "") ?? "Uncategorised", p.quantity, p.quantity * p.purchase_price, p.quantity * p.selling_price, STATUS_LABEL[stockStatus(p.quantity, p.min_stock)]])])}><Download className="size-4" /> CSV</Button>}>
          {cats.length === 0 ? <EmptyState title="No products yet" /> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground"><tr>
                <th className="px-4 py-2 font-medium">Category</th><th className="px-3 py-2 text-right font-medium">Units</th>
                <th className="px-3 py-2 text-right font-medium">Cost</th><th className="px-4 py-2 text-right font-medium">Retail</th></tr></thead>
              <tbody className="divide-y">{cats.map(([n, c]) => (
                <tr key={n}><td className="px-4 py-2">{n} <span className="text-xs text-muted-foreground">· {c.products}</span></td>
                  <td className="tabular px-3 py-2 text-right">{c.units}</td><td className="tabular px-3 py-2 text-right">{formatMoney(c.cost, currency)}</td>
                  <td className="tabular px-4 py-2 text-right">{formatMoney(c.retail, currency)}</td></tr>))}
              </tbody></table>
          )}
        </Panel>
      </div>
    </div>
  );
}
