import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Download, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InventoryGate } from "@/components/app/InventoryGate";
import { ConfirmDialog, Field, Pager, SearchInput, SelectBox, SubmitButton, submit } from "@/components/app/forms";
import { listSearch } from "@/components/app/nav";
import { EmptyState, Mono, PageHeader, Panel, StatusBadge } from "@/components/app/ui-bits";
import { db, useDbMutation, useSettings } from "@/lib/api";
import { pageHead } from "@/lib/head";
import { downloadCSV, formatMoney, STATUS_LABEL, stockStatus } from "@/lib/inventory";
import type { InventoryData, Product, StockStatus } from "@/lib/types";
import { usePortalRole } from "@/lib/portals";

export const Route = createFileRoute("/_authenticated/products")({
  validateSearch: listSearch,
  head: () => pageHead("Products", "Products in StockWise, the inventory platform for any shop."),
  component: Page,
});

const PAGE = 12;

function Page() {
  const { role } = usePortalRole();
  const canManage = role === "owner" || role === "manager";
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [editing, setEditing] = useState<Product | "new" | null>(canManage && search.new ? "new" : null);
  useEffect(() => { if (canManage && search.new) setEditing("new"); }, [search.new, canManage]);
  const close = () => { setEditing(null); if (search.new) void navigate({ to: ".", search: (p) => ({ ...p, new: undefined }), replace: true }); };

  return (
    <>
      <PageHeader title="Products" description="Every item you stock, with prices, thresholds and live quantities."
        actions={canManage ? <Button size="sm" onClick={() => setEditing("new")}><Plus className="size-4" /> New product</Button> : undefined} />
      <InventoryGate>{(d, currency) => (
        <>
          <ProductTable d={d} currency={currency} q={search.q ?? ""} canManage={canManage} onEdit={setEditing}
            setQ={(q) => void navigate({ to: ".", search: (p) => ({ ...p, q: q || undefined }), replace: true })} />
          {canManage && <Dialog open={editing !== null} onOpenChange={(o) => !o && close()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>{editing === "new" ? "New product" : "Edit product"}</DialogTitle>
                <DialogDescription>
                  {editing === "new" ? "Opening stock is recorded as the first stock movement." : "Quantity changes go through Stock Control, purchases or sales."}
                </DialogDescription>
              </DialogHeader>
              {editing !== null && <ProductForm d={d} product={editing === "new" ? null : editing} onDone={close} />}
            </DialogContent>
          </Dialog>}
        </>
      )}</InventoryGate>
    </>
  );
}

function ProductTable({ d, currency, q, canManage, setQ, onEdit }: {
  d: InventoryData; currency: string; q: string; canManage: boolean; setQ: (q: string) => void; onEdit: (p: Product) => void;
}) {
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState<"all" | StockStatus>("all");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const del = useDbMutation(db.deleteProduct);
  const catName = new Map(d.categories.map((c) => [c.id, c.name]));
  const supName = new Map(d.suppliers.map((s) => [s.id, s.name]));

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return d.products.filter((p) =>
      (!t || p.name.toLowerCase().includes(t) || p.sku.toLowerCase().includes(t) || (p.barcode ?? "").toLowerCase().includes(t)) &&
      (cat === "all" || (p.category_id ?? "none") === cat) &&
      (status === "all" || stockStatus(p.quantity, p.min_stock) === status));
  }, [d.products, q, cat, status]);
  useEffect(() => setPage(1), [q, cat, status]);
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);

  const exportCsv = () => downloadCSV("products.csv", [
    ["Name", "SKU", "Barcode", "Category", "Supplier", "Purchase price", "Selling price", "Quantity", "Min stock", "Status"],
    ...rows.map((p) => [p.name, p.sku, p.barcode ?? "", catName.get(p.category_id ?? "") ?? "", supName.get(p.supplier_id ?? "") ?? "",
      p.purchase_price, p.selling_price, p.quantity, p.min_stock, STATUS_LABEL[stockStatus(p.quantity, p.min_stock)]]),
  ]);

  return (
    <Panel bodyClassName="p-0">
      <div className="flex flex-col gap-2 border-b p-3 sm:flex-row sm:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search name or SKU" className="sm:w-64" />
        <SelectBox label="Category" value={cat} onChange={setCat} className="sm:w-44"
          options={[{ value: "all", label: "All categories" }, ...d.categories.map((c) => ({ value: c.id, label: c.name })), { value: "none", label: "Uncategorised" }]} />
        <SelectBox label="Status" value={status} onChange={(v) => setStatus(v as typeof status)} className="sm:w-40"
          options={[{ value: "all", label: "All statuses" }, { value: "healthy", label: "Healthy" }, { value: "low", label: "Low stock" }, { value: "out", label: "Out of stock" }]} />
        <Button variant="outline" size="sm" className="sm:ml-auto" onClick={exportCsv} disabled={!rows.length}><Download className="size-4" /> Export CSV</Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState title={d.products.length ? "No products match" : "No products yet"}
          description={d.products.length ? "Try a different search or filter." : "Add your first product to start tracking stock."} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Product</th>
                <th className="px-3 py-2.5 font-medium">Category</th>
                <th className="px-3 py-2.5 font-medium">Supplier</th>
                {canManage && <th className="px-3 py-2.5 text-right font-medium">Cost</th>}
                <th className="px-3 py-2.5 text-right font-medium">Price</th>
                <th className="px-3 py-2.5 text-right font-medium">Stock</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                {canManage && <th className="px-3 py-2.5"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map((p) => (
                <tr key={p.id} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5"><p className="font-medium">{p.name}</p><Mono>{p.sku}{p.barcode ? ` · ${p.barcode}` : ""}</Mono></td>
                  <td className="px-3 py-2.5 text-muted-foreground">{catName.get(p.category_id ?? "") ?? "Uncategorised"}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">{supName.get(p.supplier_id ?? "") ?? "—"}</td>
                  {canManage && <td className="tabular px-3 py-2.5 text-right">{formatMoney(p.purchase_price, currency)}</td>}
                  <td className="tabular px-3 py-2.5 text-right">{formatMoney(p.selling_price, currency)}</td>
                  <td className="tabular px-3 py-2.5 text-right">{p.quantity}<span className="text-muted-foreground"> / {p.min_stock}</span></td>
                  <td className="px-3 py-2.5"><StatusBadge status={stockStatus(p.quantity, p.min_stock)} /></td>
                  {canManage && <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" className="size-8" aria-label={`Edit ${p.name}`} onClick={() => onEdit(p)}><Pencil className="size-4" /></Button>
                      <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label={`Delete ${p.name}`} onClick={() => setDeleting(p)}><Trash2 className="size-4" /></Button>
                    </div>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} pageSize={PAGE} total={rows.length} onPage={setPage} />
      {canManage && <ConfirmDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)} pending={del.isPending}
        title={`Delete ${deleting?.name ?? "product"}?`}
        description="The product is removed from your catalogue. Past purchases and sales keep their recorded name and SKU."
        onConfirm={() => deleting && submit(del, deleting, "Product deleted", () => setDeleting(null))} />}
    </Panel>
  );
}

function ProductForm({ d, product, onDone }: { d: InventoryData; product: Product | null; onDone: () => void }) {
  const { settings, currency } = useSettings();
  const save = useDbMutation(db.saveProduct);
  const [f, setF] = useState({
    name: product?.name ?? "", sku: product?.sku ?? "", barcode: product?.barcode ?? "", description: product?.description ?? "",
    category_id: product?.category_id ?? "", supplier_id: product?.supplier_id ?? "",
    purchase_price: product ? String(product.purchase_price) : "", selling_price: product ? String(product.selling_price) : "",
    quantity: product ? String(product.quantity) : "0",
    min_stock: String(product?.min_stock ?? settings?.default_min_stock ?? 10), gst_rate: String(product?.gst_rate ?? 0), base_unit: product?.base_unit ?? "piece", image_url: product?.image_url ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  function handle(e: FormEvent) {
    e.preventDefault();
    const er: Record<string, string> = {};
    const cost = Number(f.purchase_price), price = Number(f.selling_price), qty = Number(f.quantity), min = Number(f.min_stock);
    if (!f.name.trim()) er["name"] = "Name is required";
    if (!f.sku.trim()) er["sku"] = "SKU is required";
    else if (!/^[A-Za-z0-9._-]+$/.test(f.sku.trim())) er["sku"] = "Use letters, numbers, dots, dashes or underscores";
    else if (d.products.some((p) => p.id !== product?.id && p.sku.toLowerCase() === f.sku.trim().toLowerCase())) er["sku"] = "A product with this SKU already exists";
    if (f.barcode.trim() && d.products.some((p) => p.id !== product?.id && (p.barcode ?? "").trim().toLowerCase() === f.barcode.trim().toLowerCase())) er["barcode"] = "This barcode is already assigned";
    if (f.purchase_price === "" || !(cost >= 0)) er["purchase_price"] = "Enter a cost of 0 or more";
    if (f.selling_price === "" || !(price >= 0)) er["selling_price"] = "Enter a price of 0 or more";
    if (!product && (!Number.isInteger(qty) || qty < 0)) er["quantity"] = "Whole number, 0 or more";
    if (!Number.isInteger(min) || min < 0) er["min_stock"] = "Whole number, 0 or more";
    if (f.image_url && !/^https?:\/\//.test(f.image_url)) er["image_url"] = "Must start with http:// or https://";
    setErrors(er);
    if (Object.keys(er).length) return;
    submit(save, {
      ...(product ? { id: product.id } : { quantity: qty }),
      name: f.name.trim(), sku: f.sku.trim(), barcode: f.barcode.trim() || null, description: f.description.trim() || null,
      category_id: f.category_id || null, supplier_id: f.supplier_id || null,
      purchase_price: cost, selling_price: price, min_stock: min, gst_rate: Math.max(0, Math.min(100, Number(f.gst_rate) || 0)), base_unit: f.base_unit.trim() || "piece", expiry_required: Boolean(product?.expiry_required) || /milk|dairy|cheese|yogurt|curd|butter|paneer|food|beverage|drink|juice|snack|bakery|meat|egg|fruit|vegetable|frozen|ready.to.eat|medicine|medicin|pharma|pharmacy|paracetamol|ibuprofen|antibiotic|ointment|injection|tablet|capsule|syrup|drug|cosmetic|personal care|consumable|perishable|medical|healthcare|shampoo|toothpaste|soap|cream|lotion|sanitizer|vitamin|supplement|daily needs/i.test(`${f.name} ${d.categories.find(c=>c.id===f.category_id)?.name??""}`), image_url: f.image_url.trim() || null,
    }, product ? "Product updated" : "Product created", onDone);
  }

  const margin = Number(f.selling_price) - Number(f.purchase_price);
  return (
    <form onSubmit={handle} noValidate className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" htmlFor="p-name" error={errors["name"]}><Input id="p-name" value={f.name} onChange={(e) => set("name")(e.target.value)} /></Field>
      <Field label="SKU" htmlFor="p-sku" error={errors["sku"]}><Input id="p-sku" value={f.sku} onChange={(e) => set("sku")(e.target.value)} /></Field>
      <Field label="Barcode (optional)" htmlFor="p-barcode" error={errors["barcode"]}><Input id="p-barcode" value={f.barcode} onChange={(e) => set("barcode")(e.target.value)} placeholder="Scan or enter barcode" /></Field>
      <Field label="Category" htmlFor="p-cat">
        <SelectBox id="p-cat" label="Category" value={f.category_id || "none"} onChange={(v) => set("category_id")(v === "none" ? "" : v)}
          options={[{ value: "none", label: "Uncategorised" }, ...d.categories.map((c) => ({ value: c.id, label: c.name }))]} />
      </Field>
      <Field label="Supplier" htmlFor="p-sup">
        <SelectBox id="p-sup" label="Supplier" value={f.supplier_id || "none"} onChange={(v) => set("supplier_id")(v === "none" ? "" : v)}
          options={[{ value: "none", label: "No supplier" }, ...d.suppliers.map((s) => ({ value: s.id, label: s.name }))]} />
      </Field>
      <Field label="Purchase price (cost)" htmlFor="p-cost" error={errors["purchase_price"]}>
        <Input id="p-cost" type="number" min={0} step="0.01" value={f.purchase_price} onChange={(e) => set("purchase_price")(e.target.value)} />
      </Field>
      <Field label="Selling price" htmlFor="p-price" error={errors["selling_price"]}
        hint={f.purchase_price && f.selling_price ? `Margin ${formatMoney(margin, currency)} per unit${margin < 0 ? " — selling below cost" : ""}` : undefined}>
        <Input id="p-price" type="number" min={0} step="0.01" value={f.selling_price} onChange={(e) => set("selling_price")(e.target.value)} />
      </Field>
      <Field label={product ? "Quantity in stock" : "Opening stock"} htmlFor="p-qty" error={errors["quantity"]}
        hint={product ? "Change stock from Stock Control, purchases or sales." : undefined}>
        <Input id="p-qty" type="number" min={0} step={1} value={f.quantity} disabled={!!product} onChange={(e) => set("quantity")(e.target.value)} />
      </Field>
      <Field label="Base unit" htmlFor="p-unit"><Input id="p-unit" value={f.base_unit} onChange={(e) => set("base_unit")(e.target.value)} placeholder="piece / bottle / kg" /></Field>
      <Field label="GST rate (%)" htmlFor="p-gst"><Input id="p-gst" type="number" min={0} max={100} step="0.01" value={f.gst_rate} onChange={(e) => set("gst_rate")(e.target.value)} /></Field>
      <Field label="Minimum stock (alert threshold)" htmlFor="p-min" error={errors["min_stock"]}>
        <Input id="p-min" type="number" min={0} step={1} value={f.min_stock} onChange={(e) => set("min_stock")(e.target.value)} />
      </Field>
      <Field label="Image URL (optional)" htmlFor="p-img" error={errors["image_url"]} className="sm:col-span-2">
        <Input id="p-img" value={f.image_url} placeholder="https://" onChange={(e) => set("image_url")(e.target.value)} />
      </Field>
      <Field label="Description (optional)" htmlFor="p-desc" className="sm:col-span-2">
        <Textarea id="p-desc" rows={2} value={f.description} onChange={(e) => set("description")(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
        <SubmitButton pending={save.isPending}>{product ? "Save changes" : "Create product"}</SubmitButton>
      </div>
    </form>
  );
}
