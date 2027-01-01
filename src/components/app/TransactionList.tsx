import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { downloadCSV, formatMoney } from "@/lib/inventory";
import type { Purchase, Sale } from "@/lib/types";
import { Pager, SearchInput } from "./forms";
import { EmptyState, Mono, Panel } from "./ui-bits";

type Row = (Purchase & { kind: "purchase" }) | (Sale & { kind: "sale" });
const PAGE = 15;

/** Purchase or sale history with expandable line items. Line names/SKUs are stored on the record, so history stays readable after product edits. */
export function TransactionList({ rows, currency }: { rows: Row[]; currency: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const isSale = rows[0]?.kind === "sale";
  const filtered = useMemo(() => {
    const t = q.toLowerCase();
    return rows.filter((r) => !t || r.reference.toLowerCase().includes(t) || (r.kind === "purchase" && r.supplier_name.toLowerCase().includes(t)) ||
      (r.kind === "purchase" ? r.purchase_items : r.sale_items).some((i) => i.product_name.toLowerCase().includes(t) || i.sku.toLowerCase().includes(t)));
  }, [rows, q]);
  const shown = filtered.slice((page - 1) * PAGE, page * PAGE);
  const exportCsv = () => downloadCSV(isSale ? "sales.csv" : "purchases.csv", [
    ["Reference", "Date", isSale ? "Cost total" : "Supplier", "Product", "SKU", "Quantity", "Unit", "Line total", "Total"],
    ...filtered.flatMap((r) => (r.kind === "purchase" ? r.purchase_items.map((i) => [r.reference, r.purchase_date, r.supplier_name, i.product_name, i.sku, i.quantity, i.unit_cost, i.line_total, r.total])
      : r.sale_items.map((i) => [r.reference, r.sale_date, r.cost_total, i.product_name, i.sku, i.quantity, i.unit_price, i.line_total, r.total]))),
  ]);
  return (
    <Panel bodyClassName="p-0">
      <div className="flex flex-col gap-2 border-b p-3 sm:flex-row sm:items-center">
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search reference or product" className="sm:w-72" />
        <Button variant="outline" size="sm" className="sm:ml-auto" disabled={!filtered.length} onClick={exportCsv}><Download className="size-4" /> Export CSV</Button>
      </div>
      {filtered.length === 0 ? <EmptyState title={rows.length ? "Nothing matches" : "Nothing recorded yet"} /> : (
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr>
            <th className="w-8 px-3 py-2.5" /><th className="px-3 py-2.5 font-medium">Reference</th><th className="px-3 py-2.5 font-medium">Date</th>
            <th className="px-3 py-2.5 font-medium">{isSale ? "Items" : "Supplier"}</th>
            {isSale && <th className="px-3 py-2.5 text-right font-medium">Profit</th>}
            <th className="px-3 py-2.5 text-right font-medium">Total</th>
          </tr></thead>
          <tbody className="divide-y">{shown.map((r) => {
            const items = r.kind === "purchase" ? r.purchase_items : r.sale_items;
            const isOpen = open === r.id;
            return (
              <Fragment key={r.id}>
                <tr className="cursor-pointer hover:bg-muted/30" onClick={() => setOpen(isOpen ? null : r.id)}>
                  <td className="px-3 py-2.5 text-muted-foreground">{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</td>
                  <td className="px-3 py-2.5"><button type="button" className="font-mono text-xs font-medium" aria-expanded={isOpen}>{r.reference}</button></td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{formatDate(r.kind === "purchase" ? r.purchase_date : r.sale_date)}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">{r.kind === "purchase" ? r.supplier_name : `${items.length} line(s) · ${items.reduce((s, i) => s + i.quantity, 0)} units`}</td>
                  {r.kind === "sale" && <td className="tabular px-3 py-2.5 text-right text-success">{formatMoney(r.total - r.cost_total, currency)}</td>}
                  <td className="tabular px-3 py-2.5 text-right font-medium">{formatMoney(r.total, currency)}</td>
                </tr>
                {isOpen && (
                  <tr className="bg-muted/20"><td />
                    <td colSpan={isSale ? 5 : 4} className="px-3 py-3">
                      <ul className="grid gap-1.5">{items.map((i) => (
                        <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 text-sm">
                          <span className="min-w-0 truncate">{i.product_name} <Mono>{i.sku}</Mono></span>
                          <span className="tabular text-muted-foreground">{i.quantity} × {formatMoney("unit_cost" in i && !("unit_price" in i) ? i.unit_cost : (i as { unit_price: number }).unit_price, currency)} = <span className="text-foreground">{formatMoney(i.line_total, currency)}</span></span>
                        </li>))}
                      </ul>
                      {r.notes && <p className="mt-2 text-xs text-muted-foreground">Note: {r.notes}</p>}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}</tbody>
        </table></div>
      )}
      <Pager page={page} pageSize={PAGE} total={filtered.length} onPage={setPage} />
    </Panel>
  );
}
