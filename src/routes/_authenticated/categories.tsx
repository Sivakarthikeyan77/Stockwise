import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Pencil, Plus, Tags, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InventoryGate } from "@/components/app/InventoryGate";
import { Field, SelectBox, SubmitButton, submit } from "@/components/app/forms";
import { listSearch } from "@/components/app/nav";
import { EmptyState, PageHeader, Panel } from "@/components/app/ui-bits";
import { db, useDbMutation } from "@/lib/api";
import { pageHead } from "@/lib/head";
import { formatMoney, stockStatus } from "@/lib/inventory";
import type { Category, InventoryData } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/categories")({
  validateSearch: listSearch,
  head: () => pageHead("Categories", "Product categories in StockWise."),
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const [editing, setEditing] = useState<Category | "new" | null>(search.new ? "new" : null);
  return (
    <>
      <PageHeader title="Categories" description="Group products to see where your stock and value sit."
        actions={<Button size="sm" onClick={() => setEditing("new")}><Plus className="size-4" /> New category</Button>} />
      <InventoryGate>{(d, currency) => (
        <>
          <List d={d} currency={currency} onEdit={setEditing} />
          <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
            <DialogContent>
              <DialogHeader><DialogTitle>{editing === "new" ? "New category" : "Edit category"}</DialogTitle>
                <DialogDescription>Category names must be unique.</DialogDescription></DialogHeader>
              {editing !== null && <CategoryForm d={d} category={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}
            </DialogContent>
          </Dialog>
        </>
      )}</InventoryGate>
    </>
  );
}

function List({ d, currency, onEdit }: { d: InventoryData; currency: string; onEdit: (c: Category) => void }) {
  const [deleting, setDeleting] = useState<Category | null>(null);
  if (!d.categories.length) return <Panel><EmptyState icon={Tags} title="No categories yet" description="Create categories to organise your products." /></Panel>;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {d.categories.map((c) => {
          const ps = d.products.filter((p) => p.category_id === c.id);
          const units = ps.reduce((s, p) => s + p.quantity, 0);
          const value = ps.reduce((s, p) => s + p.quantity * p.purchase_price, 0);
          const alerts = ps.filter((p) => stockStatus(p.quantity, p.min_stock) !== "healthy").length;
          return (
            <Panel key={c.id} title={c.name} action={
              <div className="flex gap-1">
                <Button variant="ghost" size="icon" className="size-7" aria-label={`Edit ${c.name}`} onClick={() => onEdit(c)}><Pencil className="size-3.5" /></Button>
                <Button variant="ghost" size="icon" className="size-7 text-destructive" aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}><Trash2 className="size-3.5" /></Button>
              </div>}>
              <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">{c.description || "No description"}</p>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-xs text-muted-foreground">Products</dt><dd className="tabular font-semibold">{ps.length}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Units</dt><dd className="tabular font-semibold">{units}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Value</dt><dd className="tabular truncate font-semibold">{formatMoney(value, currency)}</dd></div>
              </dl>
              {alerts > 0 && <Link to="/alerts" className="mt-3 inline-block text-xs font-medium text-warning">{alerts} product(s) need restock</Link>}
            </Panel>
          );
        })}
      </div>
      {deleting && <DeleteCategory d={d} category={deleting} onDone={() => setDeleting(null)} />}
    </>
  );
}

function DeleteCategory({ d, category, onDone }: { d: InventoryData; category: Category; onDone: () => void }) {
  const count = d.products.filter((p) => p.category_id === category.id).length;
  const others = d.categories.filter((c) => c.id !== category.id);
  const [target, setTarget] = useState(others[0]?.id ?? "");
  const del = useDbMutation((v: { c: Category; to: string | null }) => db.deleteCategory(v.c, v.to));
  const blocked = count > 0 && !target;
  return (
    <Dialog open onOpenChange={(o) => !o && onDone()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Delete {category.name}?</DialogTitle>
          <DialogDescription>{count ? `${count} product(s) use this category. Move them to another category first.` : "No products use this category."}</DialogDescription>
        </DialogHeader>
        {count > 0 && (others.length ? (
          <Field label="Move products to"><SelectBox label="Move products to" value={target} onChange={setTarget} options={others.map((c) => ({ value: c.id, label: c.name }))} /></Field>
        ) : <p className="text-sm text-destructive">Create another category first, then move these products.</p>)}
        <DialogFooter>
          <Button variant="outline" onClick={onDone}>Cancel</Button>
          <Button variant="destructive" disabled={blocked || del.isPending}
            onClick={() => submit(del, { c: category, to: count ? target : null }, "Category deleted", onDone)}>
            {count ? "Move and delete" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CategoryForm({ d, category, onDone }: { d: InventoryData; category: Category | null; onDone: () => void }) {
  const save = useDbMutation(db.saveCategory);
  const [name, setName] = useState(category?.name ?? "");
  const [desc, setDesc] = useState(category?.description ?? "");
  const [err, setErr] = useState<string>();
  function handle(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setErr("Name is required");
    if (d.categories.some((c) => c.id !== category?.id && c.name.toLowerCase() === n.toLowerCase())) return setErr("A category with this name already exists");
    setErr(undefined);
    submit(save, { ...(category ? { id: category.id } : {}), name: n, description: desc.trim() || null }, category ? "Category updated" : "Category created", onDone);
  }
  return (
    <form onSubmit={handle} noValidate className="grid gap-3">
      <Field label="Name" htmlFor="c-name" error={err}><Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Description (optional)" htmlFor="c-desc"><Textarea id="c-desc" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
        <SubmitButton pending={save.isPending}>{category ? "Save changes" : "Create category"}</SubmitButton></div>
    </form>
  );
}
