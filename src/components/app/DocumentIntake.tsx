import { useMemo, useState } from "react";
import { FileImage, ScanText, Upload, CheckCircle2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Panel } from "@/components/app/ui-bits";
import { db, useDbMutation } from "@/lib/api";
import type { InventoryData } from "@/lib/types";
import { parseInvoiceText, type ParsedDocumentLine } from "@/lib/document-parser";
import { readInvoiceFiles } from "@/lib/document-reader";
import { makeReference, todayISO } from "@/lib/inventory";
import { toast } from "sonner";
import { usePortalRole } from "@/lib/portals";

type DocLine = ParsedDocumentLine;

export function DocumentIntake({ data, currency }: { data: InventoryData; currency: string }) {
  const { role } = usePortalRole();
  const [kind, setKind] = useState<"purchase" | "sale">("purchase");
  const [text, setText] = useState("");
  const [rows, setRows] = useState<DocLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("Reading document…");
  const [reviewed, setReviewed] = useState(false);
  const [supplierId, setSupplierId] = useState(data.suppliers[0]?.id ?? "");
  const [reference, setReference] = useState(() => makeReference("DOC"));
  const [date, setDate] = useState(todayISO());
  const savePurchase = useDbMutation(db.recordPurchase);
  const saveSale = useDbMutation(db.recordSale);
  const saveNewProduct = useDbMutation(db.saveProduct);
  const total = useMemo(() => rows.reduce((s, r) => s + Number(r.quantity || 0) * Number(r.unitPrice || 0), 0), [rows]);
  const rowRequiresExpiry = (r: DocLine) => { const p=data.products.find(x=>x.id===r.productId); const cat=data.categories.find(x=>x.id===(r.categoryId||p?.category_id))?.name??""; return Boolean(p?.expiry_required)||/milk|dairy|cheese|yogurt|curd|butter|paneer|food|beverage|drink|juice|snack|bakery|meat|egg|fruit|vegetable|frozen|medicine|medicin|pharma|pharmacy|paracetamol|ibuprofen|antibiotic|ointment|injection|tablet|capsule|syrup|drug|cosmetic|personal care|consumable|perishable|medical|healthcare|shampoo|toothpaste|soap|cream|lotion|sanitizer|vitamin|supplement|daily needs/i.test(`${r.description} ${cat}`); };

  const runOcr = async (files: File[]) => {
    if (!files.length) return;
    if (files.length > 10) { toast.error("Upload up to 10 files at a time."); return; }
    if (files.some((file) => file.size > 15 * 1024 * 1024)) { toast.error("Each file must be under 15 MB."); return; }
    const allowed = /\.(jpe?g|png|webp|bmp|pdf|docx|xlsx?|csv|txt)$/i;
    if (files.some((file) => !allowed.test(file.name))) {
      toast.error("Supported formats: JPG, PNG, WEBP, BMP, PDF, DOCX, XLSX, XLS, CSV and TXT.");
      return;
    }
    setBusy(true); setProgress(0); setProgressLabel("Preparing document reader…"); setRows([]); setReviewed(false);
    try {
      const recognizedText = await readInvoiceFiles(files, (percent, label) => {
        setProgress(percent);
        setProgressLabel(label);
      });
      setText(recognizedText);
      const parsed = parseInvoiceText(recognizedText, data.products);
      setRows(parsed);
      if (!parsed.length) toast.warning("The document was read, but no possible invoice rows were detected. Check the extracted text and try again.");
      else toast.success(`Read ${files.length} document(s). ${parsed.length} possible line item(s) found; review every row before posting.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Document reading failed");
    } finally { setBusy(false); }
  };
  const reparse = () => { setRows(parseInvoiceText(text, data.products)); setReviewed(false); };
  const update = (id: string, patch: Partial<DocLine>) => { setReviewed(false); setRows((old) => old.map((r) => r.id === id ? { ...r, ...patch } : r)); };
  const approve = async () => {
    if (!rows.length) { toast.error("No invoice rows are ready to post."); return; }
    if (!reviewed) { toast.error("Confirm that you reviewed the extracted rows against the original document."); return; }
    if (rows.some((r) => (!r.productId && (kind === "sale" || !r.description.trim() || !r.sku.trim() || !(Number(r.sellingPrice) > 0))) || !Number.isInteger(Number(r.quantity)) || Number(r.quantity) <= 0 || !Number.isFinite(Number(r.unitPrice)) || Number(r.unitPrice) < 0)) { toast.error(kind === "purchase" ? "For every new purchase item, enter its name, a real SKU from the invoice/catalogue, selling price, quantity and cost, or match/remove the row. StockWise will not invent a SKU or barcode." : "Match every sale row to an existing product, then verify quantity and price."); return; }
    if (kind === "purchase" && rows.some(r=>rowRequiresExpiry(r)&&!r.expiryDate)) { toast.error("Expiry-sensitive purchase items need an expiry date before approval."); return; }
    if (kind === "purchase" && !supplierId) { toast.error("Select a supplier before posting a purchase."); return; }
    try {
      const items: { product_id: string; quantity: number; unit_price: number; batch_code?: string; expiry_date?: string }[] = [];
      const reservedSkus = new Set(data.products.map((p) => p.sku.toLowerCase()));
      for (const row of rows) {
        let productId = row.productId;
        if (!productId) {
          const uniqueSku = row.sku.trim().toUpperCase();
          if (reservedSkus.has(uniqueSku.toLowerCase())) throw new Error(`SKU ${uniqueSku} already exists. Match the existing product or correct the invoice SKU.`);
          reservedSkus.add(uniqueSku.toLowerCase());
          const created = await saveNewProduct.mutateAsync({
            name: row.description.trim(), sku: uniqueSku, barcode: row.barcode.trim() || null,
            description: "Created from a reviewed supplier invoice", category_id: row.categoryId || null, supplier_id: supplierId || null,
            purchase_price: Number(row.unitPrice), selling_price: Number(row.sellingPrice), quantity: 0, min_stock: 10, expiry_required: rowRequiresExpiry(row), image_url: null,
          }) as { id: string };
          productId = created.id;
        }
        items.push({ product_id: productId, quantity: Number(row.quantity), unit_price: Number(row.unitPrice), ...(kind === "purchase" && rowRequiresExpiry(row) ? { batch_code: row.batchCode.trim() || makeReference("LOT") } : kind === "purchase" && row.batchCode.trim() ? { batch_code: row.batchCode.trim() } : {}), ...(kind === "purchase" && row.expiryDate ? { expiry_date: row.expiryDate } : {}) });
      }
      if (kind === "purchase") await savePurchase.mutateAsync({ reference, supplier_id: supplierId, date, notes: "Created from reviewed OCR document", items });
      else await saveSale.mutateAsync({ reference, date, notes: "Created from reviewed OCR document", items });
      toast.success(kind === "purchase" ? "Purchase posted; stock increased." : "Sale posted; stock deducted.");
      setRows([]); setText(""); setReference(makeReference("DOC")); setReviewed(false);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not post document"); }
  };

  return <Panel title="AI document reader" description="Read scanned images and PDFs with OCR, or extract text and tables from digital PDFs, Word, Excel and CSV files. Review every row before stock changes.">
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant={kind === "purchase" ? "default" : "outline"} onClick={() => { setKind("purchase"); setReviewed(false); }}>Purchase invoice</Button>
        {role !== "restocking_employee" && <Button type="button" variant={kind === "sale" ? "default" : "outline"} onClick={() => { setKind("sale"); setReviewed(false); }}>Sales invoice</Button>}
      </div>
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors hover:border-primary/60 hover:bg-muted/30">
        <span className="grid size-11 place-items-center rounded-lg bg-primary/10 text-primary"><FileImage className="size-5" /></span>
        <span className="text-sm font-semibold">Upload invoice image or document</span>
        <span className="text-xs text-muted-foreground">Images · PDF · DOCX · XLSX · XLS · CSV · TXT · Up to 10 files · 15 MB each</span>
        <input className="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp,image/bmp,.pdf,.docx,.xlsx,.xls,.csv,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain" disabled={busy} onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) void runOcr(files); e.currentTarget.value = ""; }} />
        <span className="mt-1 inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground"><Upload className="size-3.5" /> Choose file</span>
      </label>
      {busy && <div className="space-y-2"><div className="flex justify-between text-xs"><span>{progressLabel}</span><span>{progress}%</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} /></div></div>}
      <div className="grid gap-2"><div className="flex items-center justify-between"><label className="text-sm font-medium">Recognized text · editable</label><Button type="button" size="sm" variant="outline" onClick={reparse} disabled={!text.trim()}>Re-read rows</Button></div><Textarea rows={6} value={text} onChange={(e) => { setText(e.target.value); setReviewed(false); }} placeholder="OCR output appears here. You can correct it before extracting rows." /></div>
      {rows.length > 0 && <div className="grid gap-3">
        <div className="grid gap-2 sm:grid-cols-3"><Input value={reference} onChange={(e) => { setReference(e.target.value); setReviewed(false); }} placeholder="Invoice reference"/><Input type="date" value={date} onChange={(e) => { setDate(e.target.value); setReviewed(false); }}/>{kind === "purchase" && <select className="h-10 rounded-md border bg-background px-3 text-sm" value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setReviewed(false); }}><option value="">Select supplier</option>{data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</div>
        <div className="overflow-x-auto rounded-lg border"><table className="w-full min-w-[1040px] text-sm"><thead className="bg-muted/50 text-left text-xs"><tr><th className="p-2">Extracted product</th><th className="p-2">SKU / new item code</th><th className="p-2">Match existing product</th><th className="p-2">Qty</th><th className="p-2">Unit {kind === "sale" ? "price" : "cost"}</th><th className="p-2">New item category</th><th className="p-2">New item selling price</th><th className="p-2">Batch / expiry</th><th className="p-2">Status</th><th className="p-2"> </th></tr></thead><tbody className="divide-y">{rows.map((r) => <tr key={r.id}><td className="p-2"><Input value={r.description} onChange={(e) => update(r.id, { description: e.target.value })}/>{!r.productId && <p className="mt-1 text-[11px] text-amber-600">New catalogue item — will be created on approval</p>}</td><td className="p-2"><Input value={r.sku} placeholder="Enter actual SKU (required for new item)" onChange={(e) => update(r.id, { sku: e.target.value })}/>{r.barcode && <p className="mt-1 font-mono text-[11px] text-muted-foreground">Barcode: {r.barcode}</p>}</td><td className="p-2"><select className="h-9 w-full rounded-md border bg-background px-2" value={r.productId} onChange={(e) => update(r.id, { productId: e.target.value, confidence: e.target.value ? "matched" : "review" })}><option value="">Choose product</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></td><td className="w-24 p-2"><Input type="number" min="1" step="1" value={r.quantity} onChange={(e) => update(r.id, { quantity: e.target.value })}/></td><td className="w-28 p-2"><Input type="number" min="0" step="0.01" value={r.unitPrice} onChange={(e) => update(r.id, { unitPrice: e.target.value })}/></td><td className="w-32 p-2">{!r.productId && kind === "purchase" ? <Input type="number" min="0.01" step="0.01" value={r.sellingPrice} placeholder="Required" onChange={(e) => update(r.id, { sellingPrice: e.target.value })}/> : <span className="text-muted-foreground">—</span>}</td><td className="p-2">{kind === "purchase" && rowRequiresExpiry(r) ? <div className="grid min-w-36 gap-1"><Input value={r.batchCode} placeholder="Batch / lot (auto if blank)" onChange={e=>update(r.id,{batchCode:e.target.value})}/><Input type="date" min={todayISO()} value={r.expiryDate} onChange={e=>update(r.id,{expiryDate:e.target.value})}/></div> : <span className="text-xs text-muted-foreground">{kind === "purchase" ? "Not required" : "—"}</span>}</td><td className="p-2">{r.productId ? <span className="inline-flex items-center gap-1 text-emerald-600"><CheckCircle2 className="size-3.5"/> Matched · verify</span> : kind === "purchase" ? <span className="inline-flex items-center gap-1 text-amber-600"><AlertTriangle className="size-3.5"/> New item</span> : <span className="inline-flex items-center gap-1 text-amber-600"><AlertTriangle className="size-3.5"/> Match required</span>}</td><td className="p-2"><Button size="sm" variant="ghost" onClick={() => { setReviewed(false); setRows((old) => old.filter((x) => x.id !== r.id)); }}>Remove</Button></td></tr>)}</tbody></table></div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3"><div><p className="text-xs text-muted-foreground">Estimated total · verify against invoice</p><p className="text-lg font-semibold">{new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(total)}</p><label className="mt-2 flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-0.5"/> I reviewed every product match, quantity and price against the original document.</label></div><Button onClick={() => void approve()} disabled={!reviewed || savePurchase.isPending || saveSale.isPending || saveNewProduct.isPending}>{savePurchase.isPending || saveSale.isPending || saveNewProduct.isPending ? "Posting…" : `Approve & post ${kind}`}</Button></div>
      </div>}
      <p className="text-xs text-muted-foreground">Unmatched purchase items can be added to the catalogue during approval; new products start with zero stock and the approved purchase receipt adds the received quantity. Image and scanned-PDF OCR use Tesseract.js English recognition in your browser. Digital PDFs, DOCX, XLSX/XLS, CSV and TXT are read with format-specific parsers. Product matching and invoice-row extraction are rule-based, not a hosted generative AI model. Scanned PDFs may take longer because each page is processed. Always verify the extracted details against the original document.</p>
    </div>
  </Panel>;
}
