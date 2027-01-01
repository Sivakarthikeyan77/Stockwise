import { useMemo, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney, makeReference, todayISO, validateSaleQuantity } from "@/lib/inventory";
import type { Category, Product, Supplier } from "@/lib/types";
import { Field, SelectBox, SubmitButton } from "./forms";

export interface TxLine { product_id: string; quantity: string; unit_price: string; batch_code?: string; expiry_date?: string }
export interface TxValues {
  reference: string; supplier_id: string; date: string; notes: string;
  items: { product_id: string; quantity: number; unit_price: number; batch_code?: string; expiry_date?: string }[];
}

/** Shared purchase / sale entry form. Stock changes happen in the database functions, never here. */
export function TransactionForm({ kind, products, suppliers = [], categories = [], initialProduct, currency, pending, onSubmit }: {
  kind: "purchase" | "sale"; products: Product[]; suppliers?: Supplier[]; categories?: Category[]; initialProduct?: string | undefined;
  currency: string; pending: boolean; onSubmit: (v: TxValues) => void;
}) {
  const isSale = kind === "sale";
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const firstProduct = initialProduct ? byId.get(initialProduct) : undefined;
  const [reference, setReference] = useState(() => makeReference(isSale ? "SAL" : "PUR"));
  const [supplierId, setSupplierId] = useState(firstProduct?.supplier_id ?? "");
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState("");
  const priceOf = (p: Product | undefined) => (p ? String(isSale ? p.selling_price : p.purchase_price) : "");
  const [lines, setLines] = useState<TxLine[]>([
    { product_id: firstProduct?.id ?? "", quantity: "1", unit_price: priceOf(firstProduct) },
  ]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const update = (i: number, patch: Partial<TxLine>) =>
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0), 0);
  const requiresExpiry = (p: Product | undefined) => { if (!p) return false; const cat = categories.find(x=>x.id===p.category_id)?.name ?? ""; const text = `${p.name} ${cat}`.toLowerCase(); return Boolean(p.expiry_required) || /milk|dairy|cheese|yogurt|curd|butter|paneer|food|beverage|drink|juice|snack|bakery|meat|egg|fruit|vegetable|frozen|ready.to.eat|medicine|medicin|pharma|pharmacy|paracetamol|ibuprofen|antibiotic|ointment|injection|tablet|capsule|syrup|drug|cosmetic|personal care|consumable|perishable|medical|healthcare|shampoo|toothpaste|soap|cream|lotion|sanitizer|vitamin|supplement|daily needs/.test(text); };

  function lineError(l: TxLine, i: number): string | undefined {
    if (!l.product_id) return "Choose a product";
    if (lines.findIndex((x) => x.product_id === l.product_id) !== i) return "Product already added above";
    const q = Number(l.quantity);
    if (!Number.isInteger(q) || q <= 0) return "Quantity must be a whole number above zero";
    if (l.unit_price === "" || !(Number(l.unit_price) >= 0)) return isSale ? "Enter a valid price" : "Enter a valid cost";
    if (isSale) return validateSaleQuantity(q, byId.get(l.product_id)?.quantity ?? 0) ?? undefined;
    if (requiresExpiry(byId.get(l.product_id)) && !l.expiry_date) return "Expiry date is required for this product";
    return undefined;
  }

  function handle(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!reference.trim()) errs["reference"] = "Reference is required";
    if (!date) errs["date"] = "Date is required";
    if (!isSale && !supplierId) errs["supplier"] = "Choose a supplier";
    lines.forEach((l, i) => { const m = lineError(l, i); if (m) errs[`line${i}`] = m; });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    onSubmit({
      reference: reference.trim(), supplier_id: supplierId, date, notes: notes.trim(),
      items: lines.map((l) => ({ product_id: l.product_id, quantity: Number(l.quantity), unit_price: Number(l.unit_price), ...(l.batch_code?.trim() ? { batch_code: l.batch_code.trim() } : requiresExpiry(byId.get(l.product_id)) ? { batch_code: makeReference("LOT") } : {}), ...(l.expiry_date ? { expiry_date: l.expiry_date } : {}) })),
    });
  }

  const productOptions = products.map((p) => ({
    value: p.id,
    label: `${p.name} (${p.sku}) · ${p.quantity} in stock`,
    disabled: isSale && p.quantity <= 0,
  }));

  return (
    <form onSubmit={handle} className="grid gap-4" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Reference" htmlFor="tx-ref" error={errors["reference"]}>
          <Input id="tx-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field label="Date" htmlFor="tx-date" error={errors["date"]}>
          <Input id="tx-date" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {!isSale && (
          <Field label="Supplier" htmlFor="tx-sup" error={errors["supplier"]} className="sm:col-span-2">
            <SelectBox id="tx-sup" label="Supplier" value={supplierId} onChange={setSupplierId} placeholder="Choose a supplier"
              options={suppliers.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }))} />
          </Field>
        )}
      </div>

      <div className="grid gap-2">
        <p className="text-sm font-medium">Items</p>
        {lines.map((l, i) => {
          const p = byId.get(l.product_id);
          const lineTotal = (Number(l.quantity) || 0) * (Number(l.unit_price) || 0);
          return (
            <div key={i} className="rounded-md border p-3">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_90px_120px_auto] sm:items-end">
                <Field label="Product" className="min-w-0">
                  <SelectBox label={`Product ${i + 1}`} value={l.product_id} placeholder="Choose a product" options={productOptions}
                    onChange={(v) => update(i, { product_id: v, unit_price: priceOf(byId.get(v)) })} />
                </Field>
                <Field label="Qty">
                  <Input aria-label={`Quantity ${i + 1}`} type="number" min={1} step={1} inputMode="numeric" value={l.quantity}
                    onChange={(e) => update(i, { quantity: e.target.value })} />
                </Field>
                <Field label={isSale ? "Unit price" : "Unit cost"}>
                  <Input aria-label={`${isSale ? "Unit price" : "Unit cost"} ${i + 1}`} type="number" min={0} step="0.01" value={l.unit_price}
                    onChange={(e) => update(i, { unit_price: e.target.value })} />
                </Field>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove item ${i + 1}`} disabled={lines.length === 1}
                  onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
              {!isSale && requiresExpiry(p) && <div className="mt-3 grid gap-2 sm:grid-cols-2"><Field label="Batch / lot number (optional)"><Input value={l.batch_code ?? ""} placeholder="Auto-generated if blank" onChange={e=>update(i,{batch_code:e.target.value})}/></Field><Field label="Expiry date *"><Input type="date" min={todayISO()} value={l.expiry_date ?? ""} onChange={e=>update(i,{expiry_date:e.target.value})}/></Field></div>}
              <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs">
                <span className={errors[`line${i}`] ? "text-destructive" : "text-muted-foreground"}>
                  {errors[`line${i}`] ?? (p ? `${p.quantity} in stock${isSale ? "" : ` → ${p.quantity + (Number(l.quantity) || 0)} after purchase`}` : " ")}
                </span>
                <span className="tabular font-medium">{formatMoney(lineTotal, currency)}</span>
              </div>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" className="justify-self-start"
          onClick={() => setLines((ls) => [...ls, { product_id: "", quantity: "1", unit_price: "", batch_code: "", expiry_date: "" }])}>
          <Plus className="size-4" /> Add item
        </Button>
      </div>

      <Field label="Notes (optional)" htmlFor="tx-notes">
        <Textarea id="tx-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <p className="text-sm text-muted-foreground">Total <span className="tabular ml-2 text-lg font-semibold text-foreground">{formatMoney(total, currency)}</span></p>
        <SubmitButton pending={pending}>{isSale ? "Record sale" : "Record purchase"}</SubmitButton>
      </div>
    </form>
  );
}
