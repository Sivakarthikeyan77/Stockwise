import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Receipt, Plus } from "lucide-react";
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
import { usePortalRole } from "@/lib/portals";

export const Route = createFileRoute("/_authenticated/sales")({
  validateSearch: listSearch,
  head: () => pageHead("Sales", "Stock you sell. Sales can never exceed the stock on hand."),
  component: Page,
});

function Page() {
  const { role } = usePortalRole();
  const canRecordHere = role === "owner";
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [open, setOpen] = useState(Boolean(search.new));
  useEffect(() => { if (search.new) setOpen(true); }, [search.new]);
  const close = () => { setOpen(false); if (search.new || search.product) void navigate({ to: ".", search: (p) => ({ ...p, new: undefined, product: undefined }), replace: true }); };
  const save = useDbMutation(db.recordSale);
  return (
    <>
      <PageHeader title="Sales" description={role === "billing_employee" ? "Your issued bills and shift history. Use Bill Mate POS to create a new invoice." : "Stock you sell. Sales can never exceed the stock on hand."}
        actions={canRecordHere ? <Button size="sm" onClick={() => setOpen(true)}><Plus className="size-4" /> Record sale</Button> : undefined} />
      <InventoryGate>{(d, currency) => {
        const rows = d.sales;
        const since = lastNDays(30)[0] ?? "";
        const recent = rows.filter((r) => r.sale_date >= since);
        return (
          <div className="grid gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <KpiCard label="Sales · 30 days" value={String(recent.length)} icon={Receipt} />
              <KpiCard label="Value · 30 days" value={formatMoney(recent.reduce((s, r) => s + r.total, 0), currency)} icon={Receipt} tone="success" />
              <KpiCard label="All-time value" value={formatMoney(rows.reduce((s, r) => s + r.total, 0), currency)} icon={Receipt} hint={`${rows.length} recorded`} />
            </div>
            <TransactionList rows={rows.map((r) => ({ ...r, kind: "sale" as const }))} currency={currency} />
            {canRecordHere && <Dialog open={open} onOpenChange={(o) => !o && close()}>
              <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader><DialogTitle>Record sale</DialogTitle>
                  <DialogDescription>Stock is updated in one step when you save — all items succeed or none do.</DialogDescription></DialogHeader>
                {open && <TransactionForm kind="sale" products={d.products} suppliers={d.suppliers} initialProduct={search.product}
                  currency={currency} pending={save.isPending}
                  onSubmit={(v) => submit(save, v, "Sale recorded — stock updated", close)} />}
              </DialogContent>
            </Dialog>}
          </div>
        );
      }}</InventoryGate>
    </>
  );
}
