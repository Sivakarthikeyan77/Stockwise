import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Barcode, CalendarClock, ClipboardCheck, PackageCheck, RotateCcw, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InventoryGate } from "@/components/app/InventoryGate";
import { EmptyState, PageHeader, Panel } from "@/components/app/ui-bits";
import { Field, SubmitButton } from "@/components/app/forms";
import { db, logActivity } from "@/lib/api";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { formatMoney, makeReference, todayISO } from "@/lib/inventory";
import { pageHead } from "@/lib/head";
import { usePortalRole } from "@/lib/portals";
import type { InventoryData, Product } from "@/lib/types";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/operations")({ head: () => pageHead("Operations Centre", "Expiry, returns, stock counts, barcode labels and forecasting."), component: Page });
type Batch = { id: string; product_id: string; batch_code: string; quantity: number; expiry_date: string | null; received_at: string; supplier_id?: string | null };
type OpsReturn = { id: string; reference: string; return_type: "customer" | "supplier"; counterparty: string; reason: string; total: number; created_at: string };
type Unit = { id: string; product_id: string; unit_name: string; base_units: number; barcode: string | null };
type Expense = { id:string; expense_date:string; category:string; description:string; amount:number; created_at:string };
const LOCAL = "stockwise-operations-v1";
function Page() {
  const { role } = usePortalRole();
  const canManage = role === "owner" || role === "manager" || role === "restocking_employee";
  const canReturn = true;
  const canAnalyze = role === "owner" || role === "manager";
  const canSupplierReturn = role === "owner" || role === "manager" || role === "restocking_employee";
  const canCustomerReturn = role === "owner" || role === "manager" || role === "billing_employee";
  const defaultReturnType = canCustomerReturn ? "customer" : "supplier";
  return <InventoryGate>{(d, currency) => <Operations d={d} currency={currency} canManage={canManage} canReturn={canReturn} canAnalyze={canAnalyze} canSupplierReturn={canSupplierReturn} canCustomerReturn={canCustomerReturn} defaultReturnType={defaultReturnType} />}</InventoryGate>;
}
function Operations({ d, currency, canManage, canReturn, canAnalyze, canSupplierReturn, canCustomerReturn, defaultReturnType }: { d: InventoryData; currency: string; canManage: boolean; canReturn: boolean; canAnalyze: boolean; canSupplierReturn: boolean; canCustomerReturn: boolean; defaultReturnType: "customer"|"supplier" }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [returns, setReturns] = useState<OpsReturn[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseDate, setExpenseDate] = useState(todayISO());
  const [expenseCategory, setExpenseCategory] = useState("Operating");
  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [ready, setReady] = useState(false);
  const [productId, setProductId] = useState(d.products[0]?.id ?? "");
  const [batchCode, setBatchCode] = useState("");
  const [batchQty, setBatchQty] = useState("1");
  const [expiry, setExpiry] = useState("");
  const [returnType, setReturnType] = useState<"customer" | "supplier">(defaultReturnType);
  const [counterparty, setCounterparty] = useState("");
  const [reason, setReason] = useState("");
  const [returnQty, setReturnQty] = useState("1");
  const [unitName, setUnitName] = useState("Box");
  const [unitFactor, setUnitFactor] = useState("10");
  const [unitProduct, setUnitProduct] = useState(d.products[0]?.id ?? "");
  const [counts, setCounts] = useState<Record<string, string>>(() => Object.fromEntries(d.products.map(p => [p.id, String(p.quantity)])));
  const [applyingCount, setApplyingCount] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!isSupabaseConfigured) {
        try { const raw = localStorage.getItem(LOCAL); if (raw) { const x = JSON.parse(raw) as { batches?: Batch[]; returns?: OpsReturn[]; units?: Unit[]; expenses?:Expense[] }; if (alive) { setBatches(x.batches ?? []); setReturns(x.returns ?? []); setUnits(x.units ?? []); setExpenses(x.expenses??[]); } } } catch { /* use empty demo operations */ }
      } else {
        const sb = getSupabase();
        if (canManage) {
          const [b, u] = await Promise.all([sb.from("product_batches").select("*").order("expiry_date", { ascending: true }), sb.from("product_units").select("*").order("unit_name")]);
          if (b.error || u.error) toast.error("Expiry / unit tables are not ready. Apply database/10_advanced_operations.sql in Supabase first.");
          if (alive) { setBatches((b.data ?? []) as Batch[]); setUnits((u.data ?? []) as Unit[]); }
        }
        if (canReturn) {
          const r = await sb.from("stock_returns").select("*").order("created_at", { ascending: false }).limit(100);
          if (r.error) toast.error("Returns table is not ready. Apply database/10_advanced_operations.sql in Supabase first.");
          if (alive) setReturns((r.data ?? []) as OpsReturn[]);
        }
        if (canAnalyze) {
          const ex = await sb.from("business_expenses").select("*").order("expense_date",{ascending:false}).limit(1000);
          if (ex.error) toast.error("Expense tracking is not ready. Apply database/10_advanced_operations.sql in Supabase first.");
          if (alive) setExpenses((ex.data??[]) as Expense[]);
        }
      }
      if (alive) setReady(true);
    };
    void load(); return () => { alive = false; };
  }, [canManage, canReturn, canAnalyze]);
  const persistLocal = (next: { batches?: Batch[]; returns?: OpsReturn[]; units?: Unit[]; expenses?:Expense[] }) => {
    const data = { batches: next.batches ?? batches, returns: next.returns ?? returns, units: next.units ?? units, expenses:next.expenses??expenses };
    setBatches(data.batches); setReturns(data.returns); setUnits(data.units); setExpenses(data.expenses);
    if (!isSupabaseConfigured) localStorage.setItem(LOCAL, JSON.stringify(data));
  };
  const expiryRequired = (p: Product) => {
    const text = `${p.name} ${d.categories.find(c => c.id === p.category_id)?.name ?? ""}`.toLowerCase();
    return Boolean(p.expiry_required) || /milk|dairy|cheese|yogurt|curd|butter|paneer|food|beverage|drink|juice|snack|bakery|meat|egg|fruit|vegetable|frozen|medicine|medicin|pharma|pharmacy|paracetamol|ibuprofen|antibiotic|ointment|injection|tablet|capsule|syrup|drug|cosmetic|personal care|consumable|perishable|medical|healthcare|shampoo|toothpaste|soap|cream|lotion|sanitizer|vitamin|supplement|daily needs/.test(text);
  };
  const expiring = batches.filter(b => b.expiry_date && b.quantity > 0).sort((a,b) => (a.expiry_date ?? "").localeCompare(b.expiry_date ?? ""));
  const today = todayISO();
  const expired = expiring.filter(b => (b.expiry_date ?? "") < today);
  const soon = expiring.filter(b => (b.expiry_date ?? "") >= today && (b.expiry_date ?? "") <= new Date(Date.now()+30*86400000).toISOString().slice(0,10));

  async function addBatch(e: FormEvent) {
    e.preventDefault(); const p = d.products.find(x => x.id === productId); const qty = Number(batchQty);
    if (!p || !Number.isInteger(qty) || qty < 1) { toast.error("Choose a product and enter a positive whole quantity."); return; }
    if (expiryRequired(p) && !expiry) { toast.error(`${p.name} requires an expiry date.`); return; }
    if (expiry && expiry < today) { toast.error("A new batch cannot have an expiry date in the past."); return; }
    const savedBatchCode = batchCode.trim() || makeReference("LOT");
    try {
      if (isSupabaseConfigured) {
        const sb = getSupabase(); const { error } = await sb.from("product_batches").insert({ product_id: productId, batch_code: savedBatchCode, quantity: qty, expiry_date: expiry || null, received_at: today }); if (error) throw error;
      } else {
        if (batches.some(b => b.product_id === productId && b.batch_code.toLowerCase() === savedBatchCode.toLowerCase())) throw new Error("That batch code already exists for this product.");
        persistLocal({ batches: [{ id: crypto.randomUUID(), product_id: productId, batch_code: savedBatchCode, quantity: qty, expiry_date: expiry || null, received_at: today }, ...batches] });
      }
      if(expiry && !isSupabaseConfigured) await db.saveProduct({ id:p.id, name:p.name, sku:p.sku, expiry_required:true });
      if(!isSupabaseConfigured) await logActivity("batch_registered","expiry_batch",`${savedBatchCode} · ${p.name} · ${qty} units`);
      toast.success("Batch saved."); setBatchCode(""); setBatchQty("1"); setExpiry(""); await qc.invalidateQueries();
      if (isSupabaseConfigured) { const sb=getSupabase(); const {data}=await sb.from("product_batches").select("*").order("expiry_date"); setBatches((data??[]) as Batch[]); }
    } catch (err) { toast.error(err instanceof Error ? err.message : "Could not save batch"); }
  }
  async function saveReturn(e: FormEvent) {
    e.preventDefault(); const p = d.products.find(x => x.id === productId); const qty = Number(returnQty);
    if (!p || !Number.isInteger(qty) || qty < 1 || !reason.trim()) { toast.error("Select a product, valid quantity and reason."); return; }
    if (returnType === "supplier" && qty > p.quantity) { toast.error(`Only ${p.quantity} units are available to return.`); return; }
    const ref = makeReference("SAL").replace("SAL", "RET");
    try {
      if (isSupabaseConfigured) {
        const { error } = await getSupabase().rpc("stockwise_record_return", { p_reference: ref, p_type: returnType, p_counterparty: counterparty.trim() || null, p_reason: reason.trim(), p_items: [{ product_id: p.id, quantity: qty, unit_price: returnType === "customer" ? p.selling_price : p.purchase_price }] }); if (error) throw error;
      } else {
        const ret: OpsReturn = { id: crypto.randomUUID(), reference: ref, return_type: returnType, counterparty: counterparty.trim(), reason: reason.trim(), total: qty * (returnType === "customer" ? p.selling_price : p.purchase_price), created_at: new Date().toISOString() };
        let nextBatches=batches;
        if(returnType === "supplier" && expiryRequired(p)) { let remaining=qty; const ordered=[...batches].filter(b=>b.product_id===p.id&&b.quantity>0).sort((a,b)=>(a.expiry_date??"9999-12-31").localeCompare(b.expiry_date??"9999-12-31")); if(ordered.reduce((sum,b)=>sum+b.quantity,0)<qty) throw new Error("Insufficient batch-tracked stock to return to supplier."); const takeMap=new Map<string,number>(); for(const b of ordered){const take=Math.min(remaining,b.quantity);takeMap.set(b.id,take);remaining-=take;if(!remaining)break;} nextBatches=batches.map(b=>({...b,quantity:Math.max(0,b.quantity-(takeMap.get(b.id)??0))})); }
        persistLocal({ returns: [ret, ...returns], batches: nextBatches });
        await db.adjustStock({ product_id: p.id, quantity: returnType === "customer" ? p.quantity + qty : p.quantity - qty, reason: `${returnType} return ${ref}: ${reason}` });
        await logActivity("return_recorded",`${returnType}_return`,`${ref} · ${p.name} · ${qty} · ${reason}`);
      }
      toast.success(`${returnType === "customer" ? "Customer" : "Supplier"} return recorded.`); setReason(""); setCounterparty(""); setReturnQty("1"); await qc.invalidateQueries();
      if (isSupabaseConfigured) { const {data}=await getSupabase().from("stock_returns").select("*").order("created_at",{ascending:false}).limit(100); setReturns((data??[]) as OpsReturn[]); }
    } catch (err) { toast.error(err instanceof Error ? err.message : "Return could not be recorded"); }
  }
  async function saveUnit(e: FormEvent) {
    e.preventDefault(); const factor = Number(unitFactor); const p = d.products.find(x => x.id === unitProduct);
    if (!p || !unitName.trim() || unitName.trim().toLowerCase()===(p.base_unit??"piece").toLowerCase() || !Number.isInteger(factor) || factor <= 0) { toast.error("Enter a different unit name and a positive whole-number conversion factor."); return; }
    try {
      if (isSupabaseConfigured) { const { error } = await getSupabase().from("product_units").upsert({ product_id: unitProduct, unit_name: unitName.trim(), base_units: factor }, { onConflict: "product_id,unit_name" }); if (error) throw error; }
      else persistLocal({ units: [...units.filter(u => !(u.product_id === unitProduct && u.unit_name.toLowerCase() === unitName.trim().toLowerCase())), { id: crypto.randomUUID(), product_id: unitProduct, unit_name: unitName.trim(), base_units: factor, barcode: null }] });
      if(!isSupabaseConfigured) await logActivity("unit_conversion_saved","product_unit",`${p.name}: 1 ${unitName} = ${factor} ${p.base_unit??"piece"}`);
      toast.success(`Saved: 1 ${unitName} = ${factor} ${p.base_unit ?? "piece"}${factor === 1 ? "" : "s"}.`); await qc.invalidateQueries();
      if (isSupabaseConfigured) { const {data}=await getSupabase().from("product_units").select("*"); setUnits((data??[]) as Unit[]); }
    } catch (err) { toast.error(err instanceof Error ? err.message : "Could not save unit"); }
  }
  async function applyCount() {
    const invalid = d.products.find(p => !Number.isInteger(Number(counts[p.id])) || Number(counts[p.id]) < 0);
    if (invalid) { toast.error(`Enter a valid physical count for ${invalid.name}.`); return; }
    const differences = d.products.filter(p => Number(counts[p.id]) !== p.quantity);
    if (!differences.length) { toast.info("Physical count matches recorded stock for every product."); return; }
    setApplyingCount(true);
    try {
      if (isSupabaseConfigured) {
        const sb=getSupabase(); const ref=makeReference("PUR").replace("PUR","CNT");
        const {data:count,error}=await sb.from("stock_counts").insert({reference:ref,notes:"Physical stock reconciliation"}).select("id").single(); if(error) throw error;
        const rows=differences.map(p=>({count_id:count.id,product_id:p.id,system_quantity:p.quantity,counted_quantity:Number(counts[p.id])}));
        const {error:itemsError}=await sb.from("stock_count_items").insert(rows); if(itemsError) throw itemsError;
        const {error:applyError}=await sb.rpc("stockwise_apply_stock_count",{p_count_id:count.id}); if(applyError) throw applyError;
      } else {
        for (const p of differences) await db.adjustStock({ product_id:p.id, quantity:Number(counts[p.id]), reason:"Physical stock reconciliation" });
      }
      toast.success(`Reconciled ${differences.length} stock difference(s). Audit trail updated.`); await qc.invalidateQueries();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Stock count could not be applied"); }
    finally { setApplyingCount(false); }
  }
  async function saveExpense(e:FormEvent) {
    e.preventDefault(); const amount=Number(expenseAmount);
    if(!expenseDescription.trim()||!Number.isFinite(amount)||amount<=0||!expenseCategory.trim()||!expenseDate){toast.error("Enter an expense category, description, date and positive amount.");return;}
    if(expenseDate>todayISO()){toast.error("Expense date cannot be in the future.");return;}
    try {
      if(isSupabaseConfigured){const {data,error}=await getSupabase().from("business_expenses").insert({expense_date:expenseDate,category:expenseCategory,description:expenseDescription.trim(),amount}).select("*").single();if(error)throw error;setExpenses(old=>[data as Expense,...old]);}
      else {const row:Expense={id:crypto.randomUUID(),expense_date:expenseDate,category:expenseCategory,description:expenseDescription.trim(),amount,created_at:new Date().toISOString()};persistLocal({expenses:[row,...expenses]});await logActivity("expense_recorded","business_expense",`${expenseCategory} · ${expenseDescription.trim()} · ${amount}`);}
      toast.success("Expense recorded and included in profit & loss.");setExpenseDescription("");setExpenseAmount("");await qc.invalidateQueries();
    }catch(err){toast.error(err instanceof Error?err.message:"Expense could not be saved");}
  }

  const salesByDay = useMemo(() => { const map=new Map<string,{revenue:number;cost:number;count:number}>(); for(const s of d.sales){const x=map.get(s.sale_date)??{revenue:0,cost:0,count:0};x.revenue+=s.total;x.cost+=s.cost_total;x.count++;map.set(s.sale_date,x);} return [...map.entries()].sort((a,b)=>a[0].localeCompare(b[0])); },[d.sales]);
  const now = new Date(); const range = (days:number) => {const start=new Date(now);start.setDate(start.getDate()-days+1);return start.toISOString().slice(0,10);};
  const sumPeriod = (days:number) => {const sales=salesByDay.filter(([day])=>day>=range(days)).reduce((a,[,x])=>({revenue:a.revenue+x.revenue,cost:a.cost+x.cost,transactions:a.transactions+x.count}),{revenue:0,cost:0,transactions:0});const expenseTotal=expenses.filter(x=>x.expense_date>=range(days)).reduce((a,x)=>a+x.amount,0);const grossProfit=sales.revenue-sales.cost;return {...sales,expenses:expenseTotal,grossProfit,netProfit:grossProfit-expenseTotal};};
  const month=sumPeriod(30), week=sumPeriod(7), daily=sumPeriod(1);
  const forecasts=d.products.map(p=>{const sold=d.sales.filter(s=>s.sale_date>=range(30)).flatMap(s=>s.sale_items).filter(i=>i.product_id===p.id).reduce((a,i)=>a+i.quantity,0);const perDay=sold/30;const daysLeft=perDay>0?Math.floor(p.quantity/perDay):null;const target=Math.max(p.min_stock*2,Math.ceil(perDay*30));return {p,sold,perDay,daysLeft,order:Math.max(0,target-p.quantity)};}).filter(x=>x.order>0||x.daysLeft!==null&&x.daysLeft<=14).sort((a,b)=>(a.daysLeft??999)-(b.daysLeft??999));
  const labelProducts = d.products.filter(p=>{const code=(p.barcode||p.sku).toUpperCase();return Boolean(code)&&/^[0-9A-Z .$/+%-]+$/.test(code);});
  const printLabels = () => { const items=labelProducts; const w=window.open("","_blank","width=900,height=700"); if(!w)return; w.document.write(`<!doctype html><html><head><title>StockWise barcode labels</title><style>body{font:12px Arial;margin:12mm}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6mm}.label{border:1px solid #aaa;padding:5mm;text-align:center;break-inside:avoid}.barcode{width:100%;height:48px}.sku{font:11px monospace;margin-top:4px}@media print{.label{border:1px solid #bbb}}</style></head><body><div class="grid">${items.map(p=>`<div class="label"><b>${safe(p.name)}</b>${code39Svg(p.barcode||p.sku)}<div class="sku">${safe(p.barcode||p.sku)}</div></div>`).join("")}</div><script>window.onload=()=>window.print()</script></body></html>`); w.document.close(); };
  return <div className="grid gap-4"><PageHeader title="Operations Centre" description="A single workspace for expiry control, returns, stock accuracy, product units and business intelligence." actions={<span className="rounded-full border px-3 py-1 text-xs text-muted-foreground">{ready?"Live data":"Loading"}</span>} />
    <div className="grid gap-3 sm:grid-cols-3">{canManage&&<Metric icon={AlertTriangle} label="Expired batches" value={String(expired.length)} detail="Quantity still recorded" danger={expired.length>0}/> }{canManage&&<Metric icon={CalendarClock} label="Expiring in 30 days" value={String(soon.length)} detail="Batch-level tracking"/>}{canAnalyze?<Metric icon={TrendingUp} label="30-day net profit" value={formatMoney(month.netProfit,currency)} detail={`${formatMoney(month.expenses,currency)} expenses`}/>:<Metric icon={RotateCcw} label="Returns logged" value={String(returns.length)} detail="Recorded return transactions"/>}</div>
    <Tabs defaultValue={canAnalyze?"forecast":canReturn?"returns":"expiry"}><TabsList className="flex h-auto flex-wrap">{canAnalyze&&<TabsTrigger value="forecast">Forecast & P&L</TabsTrigger>}{canManage&&<TabsTrigger value="expiry">Expiry & batches</TabsTrigger>}{canReturn&&<TabsTrigger value="returns">Returns</TabsTrigger>}{canManage&&<TabsTrigger value="count">Stock reconciliation</TabsTrigger>}{canManage&&<TabsTrigger value="units">Units & discounts</TabsTrigger>}<TabsTrigger value="labels">Barcode labels</TabsTrigger>{canAnalyze&&<TabsTrigger value="audit">Audit trail</TabsTrigger>}</TabsList>
      {canAnalyze&&<TabsContent value="forecast"><div className="grid gap-4 xl:grid-cols-2"><Panel title="Sales performance" description="Actual recorded sales, grouped by rolling period"><div className="grid grid-cols-3 gap-2">{[["Today",daily],["7 days",week],["30 days",month]].map(([label,x])=><div key={String(label)} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold">{formatMoney((x as typeof month).revenue,currency)}</p><p className="text-xs text-muted-foreground">Net {formatMoney((x as typeof month).netProfit,currency)}</p></div>)}</div><div className="mt-4 space-y-2">{salesByDay.slice(-14).map(([day,x])=><div key={day} className="grid grid-cols-[90px_1fr_90px] items-center gap-2 text-xs"><span className="text-muted-foreground">{day}</span><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:`${Math.max(2,x.revenue/Math.max(1,...salesByDay.slice(-14).map(([,v])=>v.revenue))*100)}%`}}/></div><span className="text-right tabular-nums">{formatMoney(x.revenue,currency)}</span></div>)}</div></Panel>
      <Panel title="Restock forecast" description="Rule-based estimate from the last 30 days of recorded sales. Not a machine-learning prediction.">{forecasts.length===0?<EmptyState title="No restock recommendations" description="Current quantities cover the recent sales rate and minimum stock settings."/>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2">Product</th><th className="text-right">On hand</th><th className="text-right">Sold / 30d</th><th className="text-right">Days left</th><th className="text-right">Suggested order</th><th></th></tr></thead><tbody className="divide-y">{forecasts.map(x=><tr key={x.p.id}><td className="py-2 pr-2"><b>{x.p.name}</b><div className="text-xs text-muted-foreground">{d.suppliers.find(s=>s.id===x.p.supplier_id)?.name??"No supplier assigned"}</div></td><td className="text-right tabular-nums">{x.p.quantity}</td><td className="text-right tabular-nums">{x.sold}</td><td className="text-right tabular-nums">{x.daysLeft===null?"—":x.daysLeft}</td><td className="text-right font-semibold tabular-nums">{x.order}</td><td className="text-right"><Button size="sm" variant="outline" onClick={()=>navigate({to:"/purchases",search:{new:1,product:x.p.id}})}>Create purchase</Button></td></tr>)}</tbody></table></div>}</Panel></div><Panel title="Operating expenses & profit / loss" description="Record real operating expenses to calculate net profit after inventory cost and expenses."><div className="grid gap-4 xl:grid-cols-[.8fr_1.2fr]"><form onSubmit={saveExpense} className="grid content-start gap-3"><Field label="Expense category"><select className="h-10 rounded-md border bg-background px-3 text-sm" value={expenseCategory} onChange={e=>setExpenseCategory(e.target.value)}>{["Operating","Rent","Utilities","Transport","Salary","Maintenance","Marketing","Other"].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="Description"><Input value={expenseDescription} onChange={e=>setExpenseDescription(e.target.value)} placeholder="e.g. Shop electricity bill"/></Field><Field label="Amount"><Input type="number" min="0.01" step="0.01" value={expenseAmount} onChange={e=>setExpenseAmount(e.target.value)}/></Field><Field label="Date"><Input type="date" max={today} value={expenseDate} onChange={e=>setExpenseDate(e.target.value)}/></Field><SubmitButton>Record expense</SubmitButton></form><div><div className="mb-3 grid grid-cols-3 gap-2 text-xs"><div className="rounded border p-2"><span className="text-muted-foreground">Revenue</span><b className="mt-1 block">{formatMoney(month.revenue,currency)}</b></div><div className="rounded border p-2"><span className="text-muted-foreground">Expenses</span><b className="mt-1 block">{formatMoney(month.expenses,currency)}</b></div><div className="rounded border p-2"><span className="text-muted-foreground">Net profit</span><b className="mt-1 block">{formatMoney(month.netProfit,currency)}</b></div></div><div className="max-h-72 overflow-auto divide-y">{expenses.length===0?<EmptyState title="No expenses recorded" description="Add operating expenses to calculate net profit."/>:expenses.slice(0,30).map(x=><div key={x.id} className="flex items-center justify-between gap-3 py-2 text-sm"><div><b>{x.category}</b><p className="text-xs text-muted-foreground">{x.description} · {x.expense_date}</p></div><b>{formatMoney(x.amount,currency)}</b></div>)}</div></div></div></Panel></TabsContent>}
      {canManage&&<TabsContent value="expiry"><div className="grid gap-4 xl:grid-cols-[.8fr_1.2fr]"><Panel title="Register an existing batch" description="Records batches already included in on-hand stock. Use Purchases or OCR intake to increase stock; expiry-sensitive items require a date."><form onSubmit={addBatch} className="grid gap-3"><Field label="Product"><select className="h-10 rounded-md border bg-background px-3 text-sm" value={productId} onChange={e=>setProductId(e.target.value)}>{d.products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><p className="text-xs text-muted-foreground">{d.products.find(p=>p.id===productId)&&expiryRequired(d.products.find(p=>p.id===productId)!)?"Expiry date required for this product category.":"No expiry date required for this product unless you choose to track one."}</p><Field label="Batch / lot number"><Input value={batchCode} onChange={e=>setBatchCode(e.target.value)} placeholder="Auto-generated if blank"/></Field><Field label="Quantity in this batch"><Input required type="number" min="1" step="1" value={batchQty} onChange={e=>setBatchQty(e.target.value)}/></Field><Field label="Expiry date (required only where applicable)"><Input type="date" min={today} value={expiry} onChange={e=>setExpiry(e.target.value)}/></Field><SubmitButton>Save batch</SubmitButton></form></Panel><Panel title="Batch expiry register" description="Batches with expiry dates are monitored separately.">{!expiring.length?<EmptyState title="No dated batches yet" description="Add a batch on the left. Products such as pens and notebooks do not need expiry dates."/>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2">Product / batch</th><th>Expiry</th><th className="text-right">Qty</th><th>Status</th></tr></thead><tbody className="divide-y">{expiring.map(b=>{const p=d.products.find(x=>x.id===b.product_id);const isOld=(b.expiry_date??"")<today;return <tr key={b.id}><td className="py-2"><b>{p?.name??"Deleted product"}</b><div className="text-xs text-muted-foreground">{b.batch_code}</div></td><td>{b.expiry_date}</td><td className="text-right tabular-nums">{b.quantity}</td><td><span className={isOld?"text-destructive font-semibold":"text-muted-foreground"}>{isOld?"Expired":"Tracked"}</span></td></tr>})}</tbody></table></div>}</Panel></div><div className="rounded-lg border p-3 text-xs text-muted-foreground">Automatic classification uses product name and category keywords as a first-pass rule. Confirm unusual products manually; uncertain classification must not be treated as proof that a product is safe without an expiry date.</div></TabsContent>}
      {canReturn&&<TabsContent value="returns"><div className="grid gap-4 xl:grid-cols-[.8fr_1.2fr]"><Panel title="Record a return" description="Customer returns add recorded stock (expiry-sensitive returns need inspection and a valid batch before resale). Supplier returns remove stock from your shop."><form onSubmit={saveReturn} className="grid gap-3"><Field label="Return type"><select className="h-10 rounded-md border bg-background px-3 text-sm" value={returnType} onChange={e=>setReturnType(e.target.value as typeof returnType)}>{canCustomerReturn&&<option value="customer">Customer return (stock in)</option>}{canSupplierReturn&&<option value="supplier">Supplier return (stock out)</option>}</select></Field><Field label="Product"><select className="h-10 rounded-md border bg-background px-3 text-sm" value={productId} onChange={e=>setProductId(e.target.value)}>{d.products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.quantity} in stock</option>)}</select></Field><Field label="Quantity"><Input type="number" min="1" step="1" value={returnQty} onChange={e=>setReturnQty(e.target.value)}/></Field><Field label="Customer / supplier name"><Input value={counterparty} onChange={e=>setCounterparty(e.target.value)} placeholder="Optional"/></Field><Field label="Reason"><Input required value={reason} onChange={e=>setReason(e.target.value)} placeholder="e.g. Damaged / wrong item"/></Field><SubmitButton>Record return & update stock</SubmitButton></form></Panel><Panel title="Recent returns"><div className="divide-y">{returns.length===0?<EmptyState title="No returns recorded"/>:returns.slice(0,20).map(r=><div key={r.id} className="flex items-center justify-between gap-3 py-3"><div><p className="font-medium text-sm">{r.reference} · {r.return_type==="customer"?"Customer":"Supplier"}</p><p className="text-xs text-muted-foreground">{r.counterparty||"No counterparty"} · {r.reason}</p></div><div className="text-right"><p className="font-semibold text-sm">{formatMoney(r.total,currency)}</p><p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</p></div></div>)}</div></Panel></div></TabsContent>}
      {canManage&&<TabsContent value="count"><Panel title="Physical stock reconciliation" description="Enter counted quantities. Differences are previewed and only applied when you confirm."><div className="mb-3 flex items-center gap-2 rounded-md bg-muted/50 p-3 text-xs text-muted-foreground"><ClipboardCheck className="size-4 shrink-0"/> {d.products.filter(p=>Number(counts[p.id]??p.quantity)!==p.quantity).length} discrepancy / discrepancies detected.</div><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2">Product</th><th className="text-right">System</th><th className="text-right">Physical count</th><th className="text-right">Variance</th></tr></thead><tbody className="divide-y">{d.products.map(p=>{const n=Number(counts[p.id]??p.quantity);const diff=n-p.quantity;return <tr key={p.id}><td className="py-2"><b>{p.name}</b><div className="text-xs text-muted-foreground">{p.sku}</div></td><td className="text-right tabular-nums">{p.quantity}</td><td className="w-32"><Input type="number" min="0" step="1" value={counts[p.id]??p.quantity} onChange={e=>setCounts(x=>({...x,[p.id]:e.target.value}))} className="h-8 text-right"/></td><td className={`text-right tabular-nums font-semibold ${diff===0?"text-muted-foreground":diff>0?"text-emerald-600":"text-destructive"}`}>{diff>0?"+":""}{Number.isFinite(diff)?diff:"—"}</td></tr>})}</tbody></table></div><div className="mt-4 flex justify-end"><Button disabled={!canManage||applyingCount} onClick={()=>void applyCount()}>{applyingCount?"Applying…":"Apply reconciliation & log audit"}</Button></div></Panel></TabsContent>}
      {canManage&&<TabsContent value="units"><div className="grid gap-4 xl:grid-cols-2"><Panel title="Product unit conversions" description="Define how bulk packs convert into the product's base unit."><form onSubmit={saveUnit} className="grid gap-3"><Field label="Product"><select className="h-10 rounded-md border bg-background px-3 text-sm" value={unitProduct} onChange={e=>setUnitProduct(e.target.value)}>{d.products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Alternate unit name"><Input value={unitName} onChange={e=>setUnitName(e.target.value)} placeholder="Box / Pack / Carton"/></Field><Field label="Base units per alternate unit"><Input type="number" min="1" step="1" value={unitFactor} onChange={e=>setUnitFactor(e.target.value)}/></Field><SubmitButton>Save conversion</SubmitButton></form><p className="mt-3 text-xs text-muted-foreground">Example: 1 Box = 10 pieces. Conversions are stored as product metadata; stock balances remain in base units.</p></Panel><Panel title="Saved conversions">{units.length===0?<EmptyState title="No conversions configured"/>:units.map(u=><div key={u.id} className="flex justify-between border-b py-2 text-sm"><span>{d.products.find(p=>p.id===u.product_id)?.name??"Product"} · {u.unit_name}</span><b>1 = {u.base_units} base units</b></div>)}</Panel></div><div className="rounded-lg border p-3"><p className="font-semibold text-sm">Discount engine</p><p className="mt-1 text-xs text-muted-foreground">Bill Mate discount entry is handled at checkout. Billing employees are capped at 5%; managers and the CEO can authorise larger discounts. Discounts are recorded against the bill and reflected in the receipt.</p></div></TabsContent>}
      {canAnalyze&&<TabsContent value="audit"><Panel title="Business audit trail" description="Recorded stock, purchase, sale, return, user and settings events.">{d.activity.length===0?<EmptyState title="No activity recorded"/>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2">When</th><th>Actor</th><th>Action</th><th>Area</th><th>Details</th></tr></thead><tbody className="divide-y">{d.activity.map(a=><tr key={a.id}><td className="whitespace-nowrap py-2 pr-3 text-xs text-muted-foreground">{new Date(a.created_at).toLocaleString()}</td><td className="font-mono text-xs" title={a.actor_id??"System"}>{a.actor_id?a.actor_id.slice(0,8):"System"}</td><td className="font-medium">{a.action}</td><td>{a.entity}</td><td className="max-w-md text-xs text-muted-foreground">{a.details??"—"}</td></tr>)}</tbody></table></div>}</Panel></TabsContent>}
      <TabsContent value="labels"><Panel title="Print product barcode labels" description="Create printable labels for products with a barcode or SKU. Labels include the human-readable code for scanner setup."><p className="mb-3 text-sm text-muted-foreground">{labelProducts.length} Code 39-compatible product labels available.</p><div className="mb-4 grid gap-2 sm:grid-cols-2">{labelProducts.slice(0,8).map(p=><div key={p.id} className="flex items-center justify-between rounded-md border p-2 text-sm"><span className="truncate">{p.name}</span><code>{p.barcode||p.sku}</code></div>)}</div><Button onClick={printLabels} disabled={labelProducts.length===0}><Barcode className="mr-2 size-4"/>Print labels</Button><p className="mt-2 text-xs text-muted-foreground">Labels use Code 39 encoding. Products with unsupported SKU characters are excluded rather than printed with an incorrect barcode. Configure your scanner to read Code 39.</p></Panel></TabsContent>
    </Tabs>
  </div>;
}
function Metric({icon:Icon,label,value,detail,danger=false}:{icon:typeof AlertTriangle;label:string;value:string;detail:string;danger?:boolean}){return <div className="rounded-xl border bg-card p-4"><div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">{label}</span><Icon className={`size-4 ${danger?"text-destructive":"text-primary"}`}/></div><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p><p className="text-xs text-muted-foreground">{detail}</p></div>}
function safe(value:string){return value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));}
const CODE39:Record<string,string>={"0":"nnnwwnwnn","1":"wnnwnnnnw","2":"nnwwnnnnw","3":"wnwwnnnnn","4":"nnnwwnnnw","5":"wnnwwnnnn","6":"nnwwwnnnn","7":"nnnwnnwnw","8":"wnnwnnwnn","9":"nnwwnnwnn","A":"wnnnnwnnw","B":"nnwnnwnnw","C":"wnwnnwnnn","D":"nnnnwwnnw","E":"wnnnwwnnn","F":"nnwnwwnnn","G":"nnnnnwwnw","H":"wnnnnwwnn","I":"nnwnnwwnn","J":"nnnnwwwnn","K":"wnnnnnnww","L":"nnwnnnnww","M":"wnwnnnnwn","N":"nnnnwnnww","O":"wnnnwnnwn","P":"nnwnwnnwn","Q":"nnnnnnwww","R":"wnnnnnwwn","S":"nnwnnnwwn","T":"nnnnwnwwn","U":"wwnnnnnnw","V":"nwwnnnnnw","W":"wwwnnnnnn","X":"nwnnwnnnw","Y":"wwnnwnnnn","Z":"nwwnwnnnn","-":"nwnnnnwnw",".":"wwnnnnwnn"," ":"nwwnnnwnn","$":"nwnwnwnnn","/":"nwnwnnnwn","+":"nwnnnwnwn","%":"nnnwnwnwn","*":"nwnnwnwnn"};
function code39Svg(raw:string){const value=raw.toUpperCase().replace(/[^0-9A-Z. $/+%-]/g,"");const encoded=`*${value||"STOCK"}*`;let x=8;const bars:string[]=[];for(const ch of encoded){const pattern=CODE39[ch]??CODE39["-"];for(let i=0;i<pattern.length;i++){const width=pattern[i]==="w"?3:1;if(i%2===0)bars.push(`<rect x="${x}" y="2" width="${width}" height="48"/>`);x+=width;}x+=1;}return `<svg class="barcode" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x+8} 52" preserveAspectRatio="none"><rect width="100%" height="100%" fill="white"/><g fill="black">${bars.join("")}</g></svg>`;}
