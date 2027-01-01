import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Mail, Pencil, Phone, Plus, Trash2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InventoryGate } from "@/components/app/InventoryGate";
import { ConfirmDialog, Field, SearchInput, SubmitButton, submit } from "@/components/app/forms";
import { listSearch } from "@/components/app/nav";
import { EmptyState, Mono, PageHeader, Panel } from "@/components/app/ui-bits";
import { db, useDbMutation } from "@/lib/api";
import { pageHead } from "@/lib/head";
import { formatMoney } from "@/lib/inventory";
import type { InventoryData, Supplier } from "@/lib/types";
import { usePortalRole } from "@/lib/portals";

export const Route = createFileRoute("/_authenticated/suppliers")({
  validateSearch: listSearch,
  head: () => pageHead("Suppliers", "Suppliers in StockWise."),
  component: Page,
});

function Page() {
  const { role } = usePortalRole();
  const canManage = role === "owner" || role === "manager";
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [editing, setEditing] = useState<Supplier | "new" | null>(canManage && search.new ? "new" : null);
  useEffect(() => { if (canManage && search.new) setEditing("new"); }, [search.new, canManage]);
  const close = () => { setEditing(null); if (search.new) void navigate({ to: ".", search: (p) => ({ ...p, new: undefined }), replace: true }); };
  return (
    <>
      <PageHeader title="Suppliers" description="Who you buy from, what they supply and how much you've spent."
        actions={canManage ? <Button size="sm" onClick={() => setEditing("new")}><Plus className="size-4" /> New supplier</Button> : undefined} />
      <InventoryGate>{(d, currency) => (
        <>
          <Table d={d} currency={currency} q={search.q ?? ""} canManage={canManage} onEdit={setEditing}
            setQ={(q) => void navigate({ to: ".", search: (p) => ({ ...p, q: q || undefined }), replace: true })} />
          {canManage && <Dialog open={editing !== null} onOpenChange={(o) => !o && close()}>
            <DialogContent className="sm:max-w-xl">
              <DialogHeader><DialogTitle>{editing === "new" ? "New supplier" : "Edit supplier"}</DialogTitle>
                <DialogDescription>A supplier code is assigned automatically.</DialogDescription></DialogHeader>
              {editing !== null && <SupplierForm supplier={editing === "new" ? null : editing} onDone={close} />}
            </DialogContent>
          </Dialog>}
        </>
      )}</InventoryGate>
    </>
  );
}

function Table({ d, currency, q, canManage, setQ, onEdit }: { d: InventoryData; currency: string; q: string; canManage: boolean; setQ: (q: string) => void; onEdit: (s: Supplier) => void }) {
  const [deleting, setDeleting] = useState<Supplier | null>(null);
  const del = useDbMutation(db.deleteSupplier);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return d.suppliers.filter((s) => !t || [s.name, s.code, s.contact_person ?? "", s.email ?? ""].some((x) => x.toLowerCase().includes(t)));
  }, [d.suppliers, q]);
  return (
    <Panel bodyClassName="p-0">
      <div className="border-b p-3"><SearchInput value={q} onChange={setQ} placeholder="Search suppliers" className="sm:w-72" /></div>
      {rows.length === 0 ? <EmptyState icon={Truck} title={d.suppliers.length ? "No suppliers match" : "No suppliers yet"} description={d.suppliers.length ? "Try another search." : "Add the businesses you buy stock from."} /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-4 py-2.5 font-medium">Supplier</th><th className="px-3 py-2.5 font-medium">Contact</th>
                <th className="px-3 py-2.5 text-right font-medium">Products</th>{canManage && <><th className="px-3 py-2.5 text-right font-medium">Purchased</th><th className="px-3 py-2.5"><span className="sr-only">Actions</span></th></>}</tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((s) => {
                const count = d.products.filter((p) => p.supplier_id === s.id).length;
                const spent = d.purchases.filter((p) => p.supplier_id === s.id).reduce((a, p) => a + p.total, 0);
                return (
                  <tr key={s.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5"><p className="font-medium">{s.name}</p><Mono>{s.code}</Mono></td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      <p>{s.contact_person || "—"}</p>
                      <div className="flex flex-wrap gap-x-3 text-xs">
                        {s.phone && <a href={`tel:${s.phone}`} className="inline-flex items-center gap-1 hover:text-foreground"><Phone className="size-3" />{s.phone}</a>}
                        {s.email && <a href={`mailto:${s.email}`} className="inline-flex items-center gap-1 hover:text-foreground"><Mail className="size-3" />{s.email}</a>}
                      </div>
                    </td>
                    <td className="tabular px-3 py-2.5 text-right">{count}</td>
                    {canManage && <><td className="tabular px-3 py-2.5 text-right">{formatMoney(spent, currency)}</td>
                    <td className="px-3 py-2.5"><div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" className="size-8" aria-label={`Edit ${s.name}`} onClick={() => onEdit(s)}><Pencil className="size-4" /></Button>
                      <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}><Trash2 className="size-4" /></Button>
                    </div></td></>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {canManage && <ConfirmDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)} pending={del.isPending}
        title={`Delete ${deleting?.name ?? "supplier"}?`}
        description={deleting && d.products.some((p) => p.supplier_id === deleting.id)
          ? "This supplier still supplies products. Reassign those products to another supplier before deleting."
          : "Past purchases keep the supplier name for your records."}
        onConfirm={() => deleting && submit(del, deleting, "Supplier deleted", () => setDeleting(null))} />}
    </Panel>
  );
}

function SupplierForm({ supplier, onDone }: { supplier: Supplier | null; onDone: () => void }) {
  const save = useDbMutation(db.saveSupplier);
  const [f, setF] = useState({
    name: supplier?.name ?? "", contact_person: supplier?.contact_person ?? "", phone: supplier?.phone ?? "",
    email: supplier?.email ?? "", address: supplier?.address ?? "",
  });
  const [er, setEr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  function handle(e: FormEvent) {
    e.preventDefault();
    const x: Record<string, string> = {};
    if (!f.name.trim()) x["name"] = "Name is required";
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) x["email"] = "Enter a valid email";
    if (f.phone && !/^[+\d][\d\s-]{6,}$/.test(f.phone.trim())) x["phone"] = "Enter a valid phone number";
    setEr(x);
    if (Object.keys(x).length) return;
    const clean = (v: string) => v.trim() || null;
    submit(save, { ...(supplier ? { id: supplier.id } : {}), name: f.name.trim(), contact_person: clean(f.contact_person),
      phone: clean(f.phone), email: clean(f.email), address: clean(f.address) }, supplier ? "Supplier updated" : "Supplier created", onDone);
  }
  return (
    <form onSubmit={handle} noValidate className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" htmlFor="s-name" error={er["name"]} className="sm:col-span-2"><Input id="s-name" value={f.name} onChange={set("name")} /></Field>
      <Field label="Contact person" htmlFor="s-contact"><Input id="s-contact" value={f.contact_person} onChange={set("contact_person")} /></Field>
      <Field label="Phone" htmlFor="s-phone" error={er["phone"]}><Input id="s-phone" type="tel" value={f.phone} onChange={set("phone")} /></Field>
      <Field label="Email" htmlFor="s-email" error={er["email"]} className="sm:col-span-2"><Input id="s-email" type="email" value={f.email} onChange={set("email")} /></Field>
      <Field label="Address" htmlFor="s-addr" className="sm:col-span-2"><Textarea id="s-addr" rows={2} value={f.address} onChange={set("address")} /></Field>
      <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
        <SubmitButton pending={save.isPending}>{supplier ? "Save changes" : "Create supplier"}</SubmitButton></div>
    </form>
  );
}
