import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Barcode, Camera, CameraOff, Minus, Plus, ScanLine, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InventoryGate } from "@/components/app/InventoryGate";
import { PageHeader, Panel } from "@/components/app/ui-bits";
import { db, logActivity, useDbMutation, useSettings } from "@/lib/api";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { usePortalRole } from "@/lib/portals";
import { pageHead } from "@/lib/head";
import { formatMoney, makeReference, todayISO } from "@/lib/inventory";
import { toast } from "sonner";
import type { Product } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/pos")({ head: () => pageHead("Bill Mate POS", "Fast barcode checkout."), component: Page });
type CartLine = { product: Product; quantity: number; unitName: string; factor: number; displayQuantity: number };
type ProductUnit = { id: string; product_id: string; unit_name: string; base_units: number; barcode?: string | null };
type Customer = { id: string; name: string; phone: string; email?: string | null; address?: string | null };
function Page() {
  const [scan, setScan] = useState("");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [productUnits, setProductUnits] = useState<ProductUnit[]>([]);
  const [discountPercent, setDiscountPercent] = useState("0");
  const [discountMode, setDiscountMode] = useState<"percent"|"fixed">("percent");
  const { settings } = useSettings();
  const { role } = usePortalRole();
  const discountLimit = role === "billing_employee" ? 5 : 100;
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (isSupabaseConfigured) { const sb=getSupabase(); const [{ data, error }, {data:unitRows}] = await Promise.all([sb.from("customers").select("id,name,phone,email,address").order("name"),sb.from("product_units").select("*")]); if (!error && alive) setCustomers((data ?? []) as Customer[]); if(alive)setProductUnits((unitRows??[]) as ProductUnit[]); }
      else { try { const rows = JSON.parse(localStorage.getItem("stockwise-pos-customers") ?? "[]") as Customer[]; const u=JSON.parse(localStorage.getItem("stockwise-operations-v1")??"{}") as {units?:ProductUnit[]}; if (alive) {setCustomers(rows);setProductUnits(u.units??[]);} } catch { /* start with no saved customers */ } }
    };
    void load(); return () => { alive = false; };
  }, []);
  const scannerRef = useRef<HTMLInputElement>(null);
  const save = useDbMutation(db.recordSale);
  const [reference, setReference] = useState(() => makeReference("BILL"));
  const add = (product: Product) => {
    if (product.quantity < 1) { toast.error(`${product.name} is out of stock`); return; }
    setCart((old) => {
      const existing = old.find((x) => x.product.id === product.id);
      if (existing) {
        if (existing.quantity + existing.factor > product.quantity) { toast.error(`Only ${product.quantity} base units available`); return old; }
        return old.map((x) => x.product.id === product.id ? { ...x, quantity: x.quantity + x.factor, displayQuantity: x.displayQuantity + 1 } : x);
      }
      return [...old, { product, quantity: 1, unitName: product.base_unit ?? "piece", factor: 1, displayQuantity: 1 }];
    });
    setScan(""); setSearch(""); scannerRef.current?.focus();
  };
  const changeQty = (id: string, delta: number) => setCart((old) => old.map((x) => { if(x.product.id!==id)return x; const display=Math.max(1,Math.min(Math.floor(x.product.quantity/x.factor),x.displayQuantity+delta)); return {...x,displayQuantity:display,quantity:display*x.factor}; }));
  const changeDisplayQty = (id:string,value:string) => { const n=Number(value); if(!Number.isInteger(n)||n<1)return; setCart(old=>old.map(x=>{if(x.product.id!==id)return x;const max=Math.floor(x.product.quantity/x.factor);if(n>max){toast.error(`Only ${max} ${x.unitName} available.`);return x;}return {...x,displayQuantity:n,quantity:n*x.factor};})); };
  const changeUnit = (id:string,name:string) => setCart(old=>old.map(x=>{if(x.product.id!==id)return x;const u=productUnits.find(a=>a.product_id===id&&a.unit_name===name);const factor=u?.base_units??1; if(factor>x.product.quantity){toast.error("Not enough stock for that unit.");return x;}return {...x,unitName:name,factor,displayQuantity:1,quantity:factor};}));
  const subtotal = cart.reduce((sum, x) => sum + x.product.selling_price * x.quantity, 0);
  const discountInput = Math.max(0, Number(discountPercent) || 0);
  const discountRate = discountMode === "percent" ? Math.min(discountLimit, discountInput) : subtotal > 0 ? Math.min(discountLimit / 100, discountInput / subtotal) * 100 : 0;
  const discountAmount = discountMode === "percent" ? subtotal * discountRate / 100 : Math.min(subtotal * discountLimit / 100, discountInput, subtotal);
  const total = subtotal - discountAmount;
  const customerMatches = useMemo(() => { const q = `${customer} ${customerPhone}`.trim().toLowerCase(); if (!q) return []; return customers.filter(c => `${c.name} ${c.phone}`.toLowerCase().includes(q)).slice(0, 5); }, [customers, customer, customerPhone]);
  const selectCustomer = (c: Customer) => { setCustomer(c.name); setCustomerPhone(c.phone); };
  const addCustomer = async () => {
    const name = customer.trim(), phone = customerPhone.trim();
    if (!name || phone.replace(/\D/g, "").length < 7) { toast.error("Enter a customer name and valid phone number."); return; }
    const digits = phone.replace(/\D/g, "");
    if (customers.some(c => c.phone.replace(/\D/g, "") === digits)) { toast.error("A customer with this phone number already exists."); const found=customers.find(c=>c.phone.replace(/\D/g,"")===digits); if(found) selectCustomer(found); return; }
    try {
      let row: Customer;
      if (isSupabaseConfigured) { const { data, error } = await getSupabase().from("customers").insert({ name, phone }).select("id,name,phone,email,address").single(); if (error) throw error; row=data as Customer; }
      else { row={id:crypto.randomUUID(),name,phone}; const next=[...customers,row]; localStorage.setItem("stockwise-pos-customers",JSON.stringify(next)); }
      setCustomers(old=>[...old,row]); selectCustomer(row); if(!isSupabaseConfigured) await logActivity("customer_saved","customer",`${row.name} · ${row.phone}`); toast.success("Customer saved.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save customer"); }
  };
  const complete = async (currency: string) => {
    if (!cart.length) return;
    const w = window.open("", "_blank", "width=420,height=680");
    try {
      await save.mutateAsync({ reference, date: todayISO(), notes: customer.trim() ? `Customer: ${customer.trim()}${customerPhone ? ` (${customerPhone})` : ""}` : "Walk-in customer", customerName: customer.trim(), customerPhone: customerPhone.trim(), discountAmount, items: cart.map((x) => ({ product_id: x.product.id, quantity: x.quantity, unit_price: x.product.selling_price })) });
      toast.success(`Bill ${reference} created; stock deducted exactly once.`);
      const gstTotal = cart.reduce((sum,x) => { const net=x.product.selling_price*x.quantity*(1-discountRate/100); const rate=Number(x.product.gst_rate??0); return sum+(rate>0?net*rate/(100+rate):0); },0);
      const receipt = cart.map((x) => { const gross=x.product.selling_price*x.quantity; const net=gross*(1-discountRate/100); const rate=Number(x.product.gst_rate??0); const gst=rate>0?net*rate/(100+rate):0; return `<tr><td>${escapeHtml(x.product.name)}</td><td>${x.displayQuantity} ${escapeHtml(x.unitName)}</td><td>${formatMoney(x.product.selling_price*x.factor,currency)}</td><td>${rate.toFixed(2)}%</td><td>${formatMoney(gst,currency)}</td><td>${formatMoney(net,currency)}</td></tr>`; }).join("");
      if (w) { w.document.write(`<!doctype html><html><head><title>${reference}</title><style>body{font:12px Arial;padding:18px;color:#111}h2{text-align:center;margin:0}p{line-height:1.6}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{padding:7px 3px;border-bottom:1px solid #ddd;text-align:left;font-size:11px}.num{text-align:right}.total{text-align:right;font-size:18px;font-weight:bold;margin-top:18px}.meta{margin-top:8px}.shop{text-align:center;font-size:11px;color:#444}.summary{margin-left:auto;width:65%;line-height:1.8}.summary div{display:flex;justify-content:space-between}.summary .grand{font-size:16px;font-weight:bold;border-top:1px solid #222;padding-top:6px}</style></head><body><h2>${escapeHtml(settings?.shop_name || "STOCKWISE")}</h2><div class="shop">${escapeHtml(settings?.address||"")}<br>${escapeHtml(settings?.contact_phone||"")} ${escapeHtml(settings?.contact_email||"")}</div><p class="meta"><b>Bill:</b> ${escapeHtml(reference)}<br><b>Date / time:</b> ${new Date().toLocaleString()}<br><b>Customer:</b> ${escapeHtml(customer || "Walk-in")}<br><b>Phone:</b> ${escapeHtml(customerPhone || "—")}</p><table><thead><tr><th>Product</th><th>Qty</th><th>Unit price</th><th>GST %</th><th>GST amount</th><th>Line total</th></tr></thead><tbody>${receipt}</tbody></table><div class="summary"><div><span>Subtotal</span><b>${formatMoney(subtotal,currency)}</b></div><div><span>Discount (${discountMode === "percent" ? `${discountRate.toFixed(2)}%` : "fixed"})</span><b>− ${formatMoney(discountAmount,currency)}</b></div><div><span>GST included</span><b>${formatMoney(gstTotal,currency)}</b></div><div class="grand"><span>Grand total</span><b>${formatMoney(total,currency)}</b></div></div><p style="text-align:center;margin-top:22px">Thank you for shopping with us!</p><script>window.onload=()=>window.print()</script></body></html>`); w.document.close(); }
      setCart([]); setCustomer(""); setCustomerPhone(""); setDiscountPercent("0"); setDiscountMode("percent"); setReference(makeReference("BILL"));
    } catch (e) { w?.close(); toast.error(e instanceof Error ? e.message : "Bill could not be saved"); }
  };
  return <InventoryGate>{(data, currency) => {
    const find = (code: string) => data.products.find((p) => (p.barcode ?? "").trim().toLowerCase() === code.trim().toLowerCase() || p.sku.trim().toLowerCase() === code.trim().toLowerCase());
    const searchResults = search.trim() ? data.products.filter((p) => `${p.name} ${p.sku} ${p.barcode ?? ""}`.toLowerCase().includes(search.toLowerCase())).slice(0, 8) : [];
    const scanSubmit = (e: FormEvent) => { e.preventDefault(); const p = find(scan); if (p) add(p); else toast.error(`No product found for barcode/SKU: ${scan}`); };
    return <div className="grid gap-4"><PageHeader title="Bill Mate · POS" description="Dedicated checkout. USB/Bluetooth keyboard-wedge scanners work by typing a barcode and sending Enter." actions={<span className="rounded-md border px-3 py-1.5 text-xs font-medium text-muted-foreground">{reference}</span>} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,.75fr)]">
        <div className="grid content-start gap-4">
          <Panel title="Barcode scanner" description="USB/Bluetooth scanners work as keyboard input. Use the camera scanner where your browser supports native barcode detection.">
            <form onSubmit={scanSubmit} className="flex gap-2"><div className="relative flex-1"><Barcode className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input ref={scannerRef} autoFocus value={scan} onChange={(e) => setScan(e.target.value)} className="pl-9 text-lg" placeholder="Scan barcode or enter SKU…" aria-label="Barcode scanner input"/></div><Button type="submit" disabled={!scan.trim()}><ScanLine className="mr-1 size-4"/>Add</Button></form>
            <CameraBarcodeScanner onDetected={(code) => { const product = find(code); if (product) add(product); else { setScan(code); toast.error(`No product found for scanned code: ${code}`); } }} />
            <div className="mt-3"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Or search product name / SKU / barcode" />{searchResults.length > 0 && <div className="mt-2 divide-y rounded-md border">{searchResults.map((p) => <button key={p.id} onClick={() => add(p)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"><span><strong>{p.name}</strong><span className="ml-2 text-xs text-muted-foreground">{p.sku} {p.barcode ? `· ${p.barcode}` : ""}</span></span><span className="text-xs">{p.quantity} in stock · {formatMoney(p.selling_price, currency)}</span></button>)}</div>}</div>
          </Panel>
          <Panel title="Quick product grid"><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{data.products.filter((p) => p.quantity > 0).slice(0, 18).map((p) => <button key={p.id} onClick={() => add(p)} className="rounded-lg border p-3 text-left hover:border-primary/60 hover:bg-muted/40"><p className="line-clamp-2 text-sm font-medium">{p.name}</p><p className="mt-1 text-xs text-muted-foreground">{p.sku} · {p.quantity} left</p><p className="mt-2 font-semibold">{formatMoney(p.selling_price, currency)}</p></button>)}</div></Panel>
        </div>
        <Panel title="Current bill" description={`${cart.length} product line(s) · stock updates only when bill is completed`} bodyClassName="flex flex-col">
          <div className="mb-3 grid gap-2"><Input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Search customer by name"/><Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="Search customer by phone number" inputMode="tel"/>{customerMatches.length>0&&<div className="rounded-md border divide-y">{customerMatches.map(c=><button key={c.id} type="button" onClick={()=>selectCustomer(c)} className="flex w-full justify-between px-3 py-2 text-left text-xs hover:bg-muted"><b>{c.name}</b><span>{c.phone}</span></button>)}</div>}{(customer.trim()||customerPhone.trim())&&customerMatches.length===0&&<Button type="button" variant="outline" size="sm" onClick={()=>void addCustomer()}>Add new customer</Button>}</div>
          <div className="min-h-64 flex-1 divide-y">{cart.length === 0 ? <div className="grid min-h-64 place-items-center text-center text-sm text-muted-foreground"><div><Barcode className="mx-auto mb-2 size-8 opacity-40"/>Scan a barcode or select a product</div></div> : cart.map((x) => <div key={x.product.id} className="flex items-center gap-2 py-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{x.product.name}</p><p className="text-xs text-muted-foreground">{formatMoney(x.product.selling_price*x.factor, currency)} per {x.unitName}</p></div><div className="flex items-center gap-1"><Button size="icon" variant="outline" className="size-7" onClick={() => changeQty(x.product.id,-1)}><Minus className="size-3"/></Button><Input aria-label={`Quantity for ${x.product.name}`} type="number" min="1" max={Math.floor(x.product.quantity/x.factor)} step="1" value={x.displayQuantity} className="h-7 w-16 px-1 text-center" onChange={e=>changeDisplayQty(x.product.id,e.target.value)}/><Button size="icon" variant="outline" className="size-7" onClick={() => changeQty(x.product.id,1)}><Plus className="size-3"/></Button></div>{productUnits.some(u=>u.product_id===x.product.id)&&<select aria-label={`Unit for ${x.product.name}`} className="h-7 max-w-20 rounded border bg-background px-1 text-[10px]" value={x.unitName} onChange={e=>changeUnit(x.product.id,e.target.value)}><option value={x.product.base_unit??"piece"}>{x.product.base_unit??"piece"}</option>{productUnits.filter(u=>u.product_id===x.product.id).map(u=><option key={u.id} value={u.unit_name}>{u.unit_name}</option>)}</select>}<span className="w-20 text-right text-sm font-medium">{formatMoney(x.quantity*x.product.selling_price, currency)}</span><Button size="icon" variant="ghost" className="size-7 text-destructive" onClick={() => setCart((old) => old.filter((a) => a.product.id !== x.product.id))}><Trash2 className="size-3.5"/></Button></div>)}</div>
          <div className="mt-4 border-t pt-4"><div className="mb-2 grid grid-cols-[1fr_90px_100px] items-center gap-2"><label htmlFor="bill-discount" className="text-sm text-muted-foreground">Discount</label><Input id="bill-discount" type="number" min="0" max={discountMode==="percent"?discountLimit:subtotal*discountLimit/100} step="0.5" value={discountPercent} onChange={e=>setDiscountPercent(String(Math.max(0,Number(e.target.value)||0)))} className="h-8"/><select aria-label="Discount type" value={discountMode} onChange={e=>setDiscountMode(e.target.value as "percent"|"fixed")} className="h-8 rounded-md border bg-background px-2 text-xs"><option value="percent">Percent</option><option value="fixed">Fixed amount</option></select></div><p className="mb-2 text-[11px] text-muted-foreground">Billing staff: maximum discount 5% of subtotal. Manager / CEO: up to full subtotal.</p><div className="flex justify-between text-sm text-muted-foreground"><span>Subtotal</span><span>{formatMoney(subtotal, currency)}</span></div><div className="mt-1 flex justify-between text-sm text-muted-foreground"><span>Discount</span><span>− {formatMoney(discountAmount,currency)}</span></div><div className="mt-2 flex justify-between text-lg font-bold"><span>Total</span><span>{formatMoney(total, currency)}</span></div><Button className="mt-4 w-full" size="lg" disabled={!cart.length || save.isPending} onClick={() => void complete(currency)}>{save.isPending ? "Creating bill…" : "Complete bill & deduct stock"}</Button><p className="mt-2 text-center text-[11px] text-muted-foreground">No payment status is collected. This creates the invoice only.</p></div>
        </Panel>
      </div>
    </div>;
  }}</InventoryGate>;
}
type DetectedBarcode = { rawValue: string };
type NativeBarcodeDetector = { detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]> };
type NativeBarcodeDetectorConstructor = new (options?: { formats?: string[] }) => NativeBarcodeDetector;

function CameraBarcodeScanner({ onDetected }: { onDetected: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const callbackRef = useRef(onDetected);
  callbackRef.current = onDetected;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const start = async () => {
      const Detector = (window as Window & { BarcodeDetector?: NativeBarcodeDetectorConstructor }).BarcodeDetector;
      if (!Detector) {
        setError("Camera barcode detection is not supported in this browser. Use a USB/Bluetooth scanner or the barcode input field.");
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Camera access requires HTTPS or localhost in a supported browser.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const detector = new Detector();
        const scanFrame = async () => {
          if (cancelled || !videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const results = await detector.detect(videoRef.current);
            const code = results.find((result) => result.rawValue.trim())?.rawValue.trim();
            if (code && !cancelled) {
              callbackRef.current(code);
              setOpen(false);
              return;
            }
          } catch {
            // A frame may be temporarily undecodable; keep scanning.
          }
          if (!cancelled) timer = setTimeout(() => void scanFrame(), 220);
        };
        void scanFrame();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not access the camera. Check browser permissions.");
      }
    };

    setError("");
    void start();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [open]);

  return <div className="mt-3">
    <Button type="button" size="sm" variant="outline" onClick={() => { setError(""); setOpen((value) => !value); }}>
      {open ? <CameraOff className="mr-2 size-4"/> : <Camera className="mr-2 size-4"/>}{open ? "Close camera" : "Scan with camera"}
    </Button>
    {open && <div className="mt-3 overflow-hidden rounded-lg border bg-black"><video ref={videoRef} muted playsInline className="max-h-64 w-full object-contain"/><p className="px-3 py-2 text-center text-xs text-white/80">Point the rear camera at a product barcode.</p></div>}
    {error && <p role="status" className="mt-2 text-xs text-amber-600">{error}</p>}
  </div>;
}

function escapeHtml(value: string) { const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }; return value.replace(/[&<>"']/g, (c) => entities[c] ?? c); }
