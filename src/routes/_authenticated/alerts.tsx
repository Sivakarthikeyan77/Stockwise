import { createFileRoute, Link } from "@tanstack/react-router";
import { BellRing, CheckCircle2, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InventoryGate } from "@/components/app/InventoryGate";
import { EmptyState, KpiCard, Mono, PageHeader, Panel, StatusBadge } from "@/components/app/ui-bits";
import { pageHead } from "@/lib/head";
import { formatMoney, lastNDays, stockStatus } from "@/lib/inventory";
import type { InventoryData } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/alerts")({
  head: () => pageHead("Low Stock Alerts", "Products at or below their minimum stock."),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Low Stock Alerts" description="Updated automatically after every purchase, sale and adjustment." />
      <InventoryGate>{(d, currency) => <Body d={d} currency={currency} />}</InventoryGate>
    </>
  );
}

function Body({ d, currency }: { d: InventoryData; currency: string }) {
  const sup = new Map(d.suppliers.map((s) => [s.id, s.name]));
  const since = lastNDays(30)[0] ?? "";
  const sold = new Map<string, number>();
  for (const s of d.sales) if (s.sale_date >= since) for (const i of s.sale_items) if (i.product_id) sold.set(i.product_id, (sold.get(i.product_id) ?? 0) + i.quantity);
  const rows = d.products
    .map((p) => {
      const status = stockStatus(p.quantity, p.min_stock);
      const sold30 = sold.get(p.id) ?? 0;
      const suggest = Math.max(p.min_stock * 2 - p.quantity, sold30 - p.quantity, p.min_stock - p.quantity + 1, 1);
      return { p, status, sold30, suggest };
    })
    .filter((r) => r.status !== "healthy")
    .sort((a, b) => (a.status === b.status ? a.p.quantity / Math.max(a.p.min_stock, 1) - b.p.quantity / Math.max(b.p.min_stock, 1) : a.status === "out" ? -1 : 1));
  const out = rows.filter((r) => r.status === "out").length;
  const cost = rows.reduce((s, r) => s + r.suggest * r.p.purchase_price, 0);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard label="Out of stock" value={String(out)} icon={BellRing} tone="destructive" />
        <KpiCard label="Low stock" value={String(rows.length - out)} icon={BellRing} tone="warning" />
        <KpiCard label="Suggested reorder cost" value={formatMoney(cost, currency)} icon={ShoppingCart} hint="At current purchase prices" />
      </div>
      <Panel bodyClassName="p-0">
        {rows.length === 0 ? <EmptyState icon={CheckCircle2} title="No alerts" description="Every product is above its minimum stock level." /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr>
              <th className="px-4 py-2.5 font-medium">Product</th><th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 text-right font-medium">On hand / min</th><th className="px-3 py-2.5 text-right font-medium">Sold (30d)</th>
              <th className="px-3 py-2.5 text-right font-medium">Suggested order</th><th className="px-3 py-2.5 font-medium">Supplier</th><th className="px-3 py-2.5" />
            </tr></thead>
            <tbody className="divide-y">{rows.map(({ p, status, sold30, suggest }) => (
              <tr key={p.id} className="hover:bg-muted/30">
                <td className="px-4 py-2.5"><p className="font-medium">{p.name}</p><Mono>{p.sku}</Mono></td>
                <td className="px-3 py-2.5"><StatusBadge status={status} /></td>
                <td className="tabular px-3 py-2.5 text-right">{p.quantity} / {p.min_stock}</td>
                <td className="tabular px-3 py-2.5 text-right">{sold30}</td>
                <td className="tabular px-3 py-2.5 text-right font-medium">{suggest}</td>
                <td className="px-3 py-2.5 text-muted-foreground">{sup.get(p.supplier_id ?? "") ?? "—"}</td>
                <td className="px-3 py-2.5 text-right">
                  <Button asChild size="sm" variant="outline"><Link to="/purchases" search={{ new: 1, product: p.id }}><ShoppingCart className="size-3.5" /> Reorder</Link></Button>
                </td>
              </tr>))}
            </tbody></table></div>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">Suggested order = enough to reach twice the minimum, or to cover the last 30 days of sales, whichever is larger.</p>
    </div>
  );
}
