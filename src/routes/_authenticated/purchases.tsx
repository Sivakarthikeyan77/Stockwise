import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShoppingCart, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InventoryGate } from "@/components/app/InventoryGate";
import { submit } from "@/components/app/forms";
import { listSearch } from "@/components/app/nav";
import { TransactionForm } from "@/components/app/TransactionForm";
import { TransactionList } from "@/components/app/TransactionList";
import { KpiCard, PageHeader } from "@/components/app/ui-bits";
import { db, useDbMutation } from "@/lib/api";
import { pageHead } from "@/lib/head";
import { formatMoney, lastNDays } from "@/lib/inventory";

export const Route = createFileRoute("/_authenticated/purchases")({
  validateSearch: listSearch,
  head: () => pageHead("Purchases", "Stock you buy in. Recording a purchase increases stock."),
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [open, setOpen] = useState(Boolean(search.new));
  useEffect(() => { if (search.new) setOpen(true); }, [search.new]);
  const close = () => { setOpen(false); if (search.new || search.product) void navigate({ to: ".", search: (p) => ({ ...p, new: undefined, product: undefined }), replace: true }); };
  const save = useDbMutation(db.recordPurchase);
  return (
    <>
      <PageHeader title="Purchases" description="Stock you buy in. Recording a purchase increases stock."
        actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="size-4" /> Record purchase</Button>} />
      <InventoryGate>{(d, currency) => {
        const rows = d.purchases;
        const since = lastNDays(30)[0] ?? "";
        const recent = rows.filter((r) => r.purchase_date >= since);
        return (
          <div className="grid gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <KpiCard label="Purchases · 30 days" value={String(recent.length)} icon={ShoppingCart} />
              <KpiCard label="Value · 30 days" value={formatMoney(recent.reduce((s, r) => s + r.total, 0), currency)} icon={ShoppingCart} tone="success" />
              <KpiCard label="All-time value" value={formatMoney(rows.reduce((s, r) => s + r.total, 0), currency)} icon={ShoppingCart} hint={`${rows.length} recorded`} />
            </div>
            <TransactionList rows={rows.map((r) => ({ ...r, kind: "purchase" as const }))} currency={currency} />
            <Dialog open={open} onOpenChange={(o) => !o && close()}>
              <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader><DialogTitle>Record purchase</DialogTitle>
                  <DialogDescription>Stock is updated in one step when you save — all items succeed or none do.</DialogDescription></DialogHeader>
                {open && <TransactionForm kind="purchase" products={d.products} suppliers={d.suppliers} categories={d.categories} initialProduct={search.product}
                  currency={currency} pending={save.isPending}
                  onSubmit={(v) => submit(save, v, "Purchase recorded — stock updated", close)} />}
              </DialogContent>
            </Dialog>
          </div>
        );
      }}</InventoryGate>
    </>
  );
}
