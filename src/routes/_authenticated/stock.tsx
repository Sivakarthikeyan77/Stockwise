import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InventoryGate } from "@/components/app/InventoryGate";
import { Field, SearchInput, SubmitButton, submit } from "@/components/app/forms";
import { listSearch } from "@/components/app/nav";
import { EmptyState, Mono, PageHeader, Panel, StatusBadge } from "@/components/app/ui-bits";
import { db, useDbMutation } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { formatMoney, stockStatus } from "@/lib/inventory";
import type { InventoryData, Product } from "@/lib/types";
import { usePortalRole } from "@/lib/portals";

export const Route = createFileRoute("/_authenticated/stock")({
  validateSearch: listSearch,
  head: () => pageHead("Stock Control", "Live stock levels and movement history."),
  component: Page,
});

function Page() {
  const { role } = usePortalRole();
  const canAdjust = role === "owner" || role === "manager";
  const search = Route.useSearch();
  return (
    <>
      <PageHeader title="Stock Control" description="Live quantities, manual adjustments and a full movement history." />
      <InventoryGate>{(d, currency) => <Body d={d} currency={currency} initial={search.product} canAdjust={canAdjust} />}</InventoryGate>
    </>
  );
}

const TYPE_STYLE: Record<string, string> = {
  purchase: "text-success", sale: "text-primary", adjustment: "text-warning", initial: "text-muted-foreground",
};

function Body({ d, currency, initial, canAdjust }: { d: InventoryData; currency: string; initial?: string | undefined; canAdjust: boolean }) {
  const [q, setQ] = useState("");
  const [adjusting, setAdjusting] = useState<Product | null>(() => d.products.find((p) => p.id === initial) ?? null);
  const rows = useMemo(() => {
    const t = q.toLowerCase();
    return d.products.filter((p) => !t || p.name.toLowerCase().includes(t) || p.sku.toLowerCase().includes(t));
  }, [d.products, q]);
  return (
    <Tabs defaultValue="levels">
      <TabsList><TabsTrigger value="levels">Stock levels</TabsTrigger><TabsTrigger value="history">Movement history</TabsTrigger></TabsList>
      <TabsContent value="levels">
        <Panel bodyClassName="p-0">
          <div className="border-b p-3"><SearchInput value={q} onChange={setQ} placeholder="Search name or SKU" className="sm:w-72" /></div>
          {rows.length === 0 ? <EmptyState title="No products found" /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr>
                <th className="px-4 py-2.5 font-medium">Product</th><th className="px-3 py-2.5 text-right font-medium">On hand</th>
                <th className="px-3 py-2.5 text-right font-medium">Minimum</th>{canAdjust && <th className="px-3 py-2.5 text-right font-medium">Value at cost</th>}
                <th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5 font-medium">Last movement</th>{canAdjust && <th className="px-3 py-2.5" />}
              </tr></thead>
              <tbody className="divide-y">{rows.map((p) => (
                <tr key={p.id} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5"><p className="font-medium">{p.name}</p><Mono>{p.sku}</Mono></td>
                  <td className="tabular px-3 py-2.5 text-right font-semibold">{p.quantity}</td>
                  <td className="tabular px-3 py-2.5 text-right text-muted-foreground">{p.min_stock}</td>
                  {canAdjust && <td className="tabular px-3 py-2.5 text-right">{formatMoney(p.quantity * p.purchase_price, currency)}</td>}
                  <td className="px-3 py-2.5"><StatusBadge status={stockStatus(p.quantity, p.min_stock)} /></td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground">{p.last_movement_at ? formatDateTime(p.last_movement_at) : "—"}</td>
                  {canAdjust && <td className="px-3 py-2.5 text-right"><Button variant="outline" size="sm" onClick={() => setAdjusting(p)}><SlidersHorizontal className="size-3.5" /> Adjust</Button></td>}
                </tr>))}
              </tbody></table></div>
          )}
        </Panel>
      </TabsContent>
      <TabsContent value="history">
        <Panel bodyClassName="p-0">
          {d.movements.length === 0 ? <EmptyState title="No movements yet" description="Purchases, sales and adjustments are logged here." /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr>
                <th className="px-4 py-2.5 font-medium">When</th><th className="px-3 py-2.5 font-medium">Product</th><th className="px-3 py-2.5 font-medium">Type</th>
                <th className="px-3 py-2.5 text-right font-medium">Change</th><th className="px-3 py-2.5 text-right font-medium">After</th><th className="px-3 py-2.5 font-medium">Reference / reason</th>
              </tr></thead>
              <tbody className="divide-y">{d.movements.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-muted-foreground">{formatDateTime(m.created_at)}</td>
                  <td className="px-3 py-2"><p>{m.product_name}</p><Mono>{m.sku}</Mono></td>
                  <td className={`px-3 py-2 text-xs font-medium capitalize ${TYPE_STYLE[m.type] ?? ""}`}>{m.type}</td>
                  <td className={`tabular px-3 py-2 text-right font-medium ${m.quantity_change >= 0 ? "text-success" : "text-destructive"}`}>{m.quantity_change > 0 ? "+" : ""}{m.quantity_change}</td>
                  <td className="tabular px-3 py-2 text-right">{m.quantity_after}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{m.reference ?? "—"}</td>
                </tr>))}
              </tbody></table></div>
          )}
        </Panel>
      </TabsContent>
      {canAdjust && <Dialog open={adjusting !== null} onOpenChange={(o) => !o && setAdjusting(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Adjust stock · {adjusting?.name}</DialogTitle>
            <DialogDescription>Use for stock counts, damage or loss. The change is logged with your reason.</DialogDescription></DialogHeader>
          {adjusting && <AdjustForm product={adjusting} onDone={() => setAdjusting(null)} />}
        </DialogContent>
      </Dialog>}
    </Tabs>
  );
}

function AdjustForm({ product, onDone }: { product: Product; onDone: () => void }) {
  const adj = useDbMutation(db.adjustStock);
  const [qty, setQty] = useState(String(product.quantity));
  const [reason, setReason] = useState("");
  const [er, setEr] = useState<Record<string, string>>({});
  const n = Number(qty);
  function handle(e: FormEvent) {
    e.preventDefault();
    const x: Record<string, string> = {};
    if (qty === "" || !Number.isInteger(n) || n < 0) x["qty"] = "Stock cannot be negative — enter a whole number, 0 or more";
    else if (n === product.quantity) x["qty"] = "This is the current quantity";
    if (reason.trim().length < 3) x["reason"] = "Give a short reason";
    setEr(x);
    if (Object.keys(x).length) return;
    submit(adj, { product_id: product.id, quantity: n, reason: reason.trim() }, "Stock adjusted", onDone);
  }
  return (
    <form onSubmit={handle} noValidate className="grid gap-3">
      <Field label="New quantity" htmlFor="a-qty" error={er["qty"]}
        hint={Number.isInteger(n) && n >= 0 ? `Currently ${product.quantity} → change ${n - product.quantity > 0 ? "+" : ""}${n - product.quantity}` : undefined}>
        <Input id="a-qty" type="number" min={0} step={1} value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      <Field label="Reason" htmlFor="a-reason" error={er["reason"]}><Input id="a-reason" value={reason} placeholder="e.g. Stock count, damaged items" onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onDone}>Cancel</Button><SubmitButton pending={adj.isPending}>Save adjustment</SubmitButton></div>
    </form>
  );
}
