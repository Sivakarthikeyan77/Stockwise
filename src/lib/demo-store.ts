/**
 * In-browser sample data used ONLY while no database is connected.
 * It mirrors the rules of database/01_schema.sql (unique SKU, stock never negative,
 * purchases add stock, sales remove it) so every screen can be used before setup.
 * Nothing here is saved: it resets when the page reloads.
 */
import { todayISO } from "./inventory";
import type {
  ActivityLog, Admin, Category, InventoryData, Product, Purchase, PurchaseItem, Sale, SaleItem, Settings,
  StockMovement, Supplier,
} from "./types";

type Line = { product_id: string; quantity: number; unit_price: number; batch_code?: string; expiry_date?: string };
interface Store extends InventoryData { settings: Settings; supplierSeq: number; admin: Admin }

let store: Store | null = null;
const uid = () => crypto.randomUUID();
const nowISO = () => new Date().toISOString();

function dayOffset(daysAgo: number): string {
  const base = new Date(`${todayISO()}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() - daysAgo);
  return base.toISOString().slice(0, 10);
}

const CATS: [string, string][] = [
  ["Notebooks", "Ruled, unruled and long-size notebooks"],
  ["Pens", "Ball, gel and fountain pens"],
  ["Pencils", "Graphite pencils, erasers and sharpeners"],
  ["Records", "Lab record and observation notebooks"],
  ["Drawing Materials", "Drafters, sheets, colours and instruments"],
  ["Office Supplies", "Files, staplers, tapes and calculators"],
];
const SUPS: [string, string, string, string, string, string][] = [
  ["SUP-001", "Classmate (ITC) Distributors", "Ravi Kumar", "+91 94440 11223", "orders@classmate-dist.in", "Guindy, Chennai"],
  ["SUP-002", "Cello Pens Wholesale", "Priya Sharma", "+91 98765 43210", "sales@cellowholesale.in", "Andheri East, Mumbai"],
  ["SUP-003", "Camlin Kokuyo Agencies", "Arun Prakash", "+91 90030 55667", "supply@camlinagency.in", "T. Nagar, Chennai"],
  ["SUP-004", "Sri Lakshmi Paper Mart", "Lakshmi Narayanan", "+91 99620 78901", "lakshmipaper@gmail.com", "Sowcarpet, Chennai"],
];
const PRODS: [string, string, string, string, string, number, number, number, number][] = [
  ["Classmate Long Notebook 172 Pages", "NB-CLM-172", "Single line, long size", "Notebooks", "SUP-001", 48, 60, 140, 30],
  ["Classmate Notebook 240 Pages", "NB-CLM-240", "Unruled, soft cover", "Notebooks", "SUP-001", 68, 85, 22, 25],
  ["Spiral Notebook A4 200 Pages", "NB-SPR-A4", "Wiro-bound, ruled", "Notebooks", "SUP-004", 75, 95, 48, 15],
  ["Cello Gripper Ball Pen Blue", "PN-CEL-GRB", "0.7 mm, pack of 1", "Pens", "SUP-002", 7, 10, 320, 80],
  ["Reynolds Trimax Gel Pen Black", "PN-REY-TRX", "Smooth gel ink", "Pens", "SUP-002", 32, 45, 18, 30],
  ["Pilot V7 Hi-Tecpoint Blue", "PN-PIL-V7", "Liquid ink roller", "Pens", "SUP-002", 52, 70, 0, 15],
  ["Apsara Platinum Pencils (10)", "PC-APS-PLT", "Extra dark, box of 10", "Pencils", "SUP-003", 45, 60, 75, 20],
  ["Natraj Eraser & Sharpener Kit", "PC-NAT-KIT", "Combo pack", "Pencils", "SUP-003", 18, 25, 9, 20],
  ["Physics Lab Record", "RC-PHY-LAB", "Hard bound, 120 pages", "Records", "SUP-004", 55, 75, 60, 20],
  ["Chemistry Observation Book", "RC-CHE-OBS", "Graph + ruled", "Records", "SUP-004", 40, 55, 12, 15],
  ["Engineering Drafter (Mini)", "DR-DRF-MIN", "Precision mini drafter", "Drawing Materials", "SUP-003", 380, 450, 14, 5],
  ["A1 Drawing Sheets (Pack of 10)", "DR-SHT-A1", "Cartridge paper", "Drawing Materials", "SUP-004", 85, 110, 0, 10],
  ["Camlin Oil Pastels 25 Shades", "DR-CAM-OP25", "Assorted colours", "Drawing Materials", "SUP-003", 70, 90, 26, 10],
  ["Casio FX-991ES Plus Calculator", "OS-CAS-991", "Scientific, 417 functions", "Office Supplies", "SUP-002", 980, 1150, 8, 5],
  ["Kangaro Stapler No. 10", "OS-KAN-ST10", "With 1000 pins", "Office Supplies", "SUP-002", 62, 80, 35, 10],
  ["Transparent Document Folder", "OS-DOC-FLD", "A4 button file", "Office Supplies", "SUP-004", 12, 20, 4, 25],
  ["Fevistick Glue Stick 15g", "OS-FEV-GLU", "Non-toxic", "Office Supplies", "SUP-003", 22, 30, 58, 15],
  ["Geometry Box (Camlin Scholar)", "DR-CAM-GEO", "Complete set", "Drawing Materials", "SUP-003", 95, 125, 31, 10],
];

function seed(): Store {
  const created = nowISO();
  const categories: Category[] = CATS.map(([name, description]) => ({ id: uid(), name, description, created_at: created }));
  const suppliers: Supplier[] = SUPS.map(([code, name, contact_person, phone, email, address]) => ({
    id: uid(), code, name, contact_person, phone, email, address, created_at: created,
  }));
  const products: Product[] = PRODS.map(([name, sku, description, cat, sup, pp, sp, qty, min]) => ({
    id: uid(), name, sku, description,
    category_id: categories.find((c) => c.name === cat)?.id ?? null,
    supplier_id: suppliers.find((s) => s.code === sup)?.id ?? null,
    purchase_price: pp, selling_price: sp, quantity: qty, min_stock: min, image_url: null,
    last_movement_at: created, created_at: created, updated_at: created,
  }));

  const sellable = products.filter((p) => p.quantity > 0);
  const sales: Sale[] = [];
  const purchases: Purchase[] = [];
  for (let d = 13; d >= 0; d--) {
    const date = dayOffset(d);
    const at = new Date(Date.now() - d * 86_400_000).toISOString();
    const tag = String(13 - d).padStart(2, "0");
    for (let n = 1; n <= 2 + (d % 3); n++) {
      const id = uid();
      const items: SaleItem[] = [];
      for (let k = 0; k < 2; k++) {
        const p = sellable[(d * 5 + n * 3 + k * 7) % sellable.length];
        if (!p || items.some((i) => i.product_id === p.id)) continue;
        const q = 1 + ((d + n * 2 + k) % 6);
        items.push({
          id: uid(), sale_id: id, product_id: p.id, product_name: p.name, sku: p.sku, quantity: q,
          unit_price: p.selling_price, unit_cost: p.purchase_price, line_total: q * p.selling_price,
        });
      }
      sales.push({
        id, reference: `SAL-DEMO-${tag}-${n}`, sale_date: date, notes: null, created_at: at, sale_items: items,
        total: items.reduce((s, i) => s + i.line_total, 0),
        cost_total: items.reduce((s, i) => s + i.quantity * i.unit_cost, 0),
      });
    }
    if (d % 4 === 0) {
      const sup = suppliers[(d / 4) % suppliers.length];
      if (sup) {
        const id = uid();
        const items: PurchaseItem[] = products.filter((p) => p.supplier_id === sup.id).slice(0, 3).map((p, i) => {
          const q = 20 + ((d * 7 + i * 11) % 40);
          return {
            id: uid(), purchase_id: id, product_id: p.id, product_name: p.name, sku: p.sku, quantity: q,
            unit_cost: p.purchase_price, line_total: q * p.purchase_price,
          };
        });
        purchases.push({
          id, reference: `PUR-DEMO-${tag}`, supplier_id: sup.id, supplier_name: sup.name, purchase_date: date,
          notes: "Demo restock", created_at: at, purchase_items: items, total: items.reduce((s, i) => s + i.line_total, 0),
        });
      }
    }
  }
  sales.reverse();
  purchases.reverse();

  const movements: StockMovement[] = products.filter((p) => p.quantity > 0).map((p) => ({
    id: uid(), product_id: p.id, product_name: p.name, sku: p.sku, type: "initial" as const,
    quantity_change: p.quantity, quantity_after: p.quantity, reference: "Opening stock", created_at: created,
  }));
  const activity: ActivityLog[] = [{ id: uid(), action: "seeded", entity: "system", details: "Sample data loaded", created_at: created }];

  return {
    products, categories, suppliers, purchases, sales, movements, activity, supplierSeq: suppliers.length,
    settings: {
      id: 1, shop_name: "Campus Stationery Store", contact_email: "store@college.edu", contact_phone: "+91 98400 12345",
      address: "Ground Floor, Main Block, College Campus", currency: "INR", default_min_stock: 10,
    },
    admin: { id: "demo", full_name: "Demo Admin", email: "demo@stockwise.local" },
  };
}

const s = (): Store => (store ??= seed());

/** Test helper: start again from the sample data. */
export function resetDemoStore() {
  store = null;
}

function log(action: string, entity: string, details: string) {
  const st = s();
  st.activity = [{ id: uid(), action, entity, details, created_at: nowISO() }, ...st.activity].slice(0, 500);
}

function move(p: Product, type: StockMovement["type"], change: number, after: number, reference: string) {
  const st = s();
  st.movements = [
    { id: uid(), product_id: p.id, product_name: p.name, sku: p.sku, type, quantity_change: change, quantity_after: after, reference, created_at: nowISO() },
    ...st.movements,
  ].slice(0, 300);
}

function setQty(id: string, quantity: number) {
  const st = s();
  st.products = st.products.map((p) => (p.id === id ? { ...p, quantity, last_movement_at: nowISO(), updated_at: nowISO() } : p));
}

function checkLines(items: Line[], what: string) {
  if (!items.length) throw new Error(`Add at least one product to the ${what}`);
  for (const it of items) {
    if (!Number.isInteger(it.quantity) || it.quantity <= 0) throw new Error("Quantity must be greater than zero");
    if (!(it.unit_price >= 0)) throw new Error(what === "sale" ? "Unit price cannot be negative" : "Unit cost cannot be negative");
    if (!s().products.some((p) => p.id === it.product_id)) throw new Error("Product not found");
  }
}

export const demoRead = {
  products: async () => [...s().products].sort((a, b) => a.name.localeCompare(b.name)),
  categories: async () => [...s().categories].sort((a, b) => a.name.localeCompare(b.name)),
  suppliers: async () => [...s().suppliers].sort((a, b) => a.code.localeCompare(b.code)),
  purchases: async () => [...s().purchases],
  sales: async () => [...s().sales],
  movements: async () => [...s().movements],
  activity: async () => [...s().activity],
  settings: async () => ({ ...s().settings }),
  admin: async (): Promise<Admin | null> => ({ ...s().admin }),
};

export const demoDb = {
  async logActivity(action: string, entity: string, details: string) { log(action, entity, details); },
  async saveProduct(p: Partial<Product> & { id?: string }) {
    const st = s();
    const { id, ...rest } = p;
    const sku = rest.sku?.trim();
    if (sku && st.products.some((x) => x.id !== id && x.sku.toLowerCase() === sku.toLowerCase()))
      throw new Error("A product with this SKU already exists");
    if (id) {
      const { quantity: _q, ...noQty } = rest; // stock changes only through movements
      st.products = st.products.map((x) => (x.id === id ? { ...x, ...noQty, updated_at: nowISO() } : x));
      const updated = st.products.find((x) => x.id === id);
      if (!updated) throw new Error("Product not found");
      log("updated", "product", `${rest.name} (${rest.sku})`);
      return updated;
    }
    const created = nowISO();
    const prod: Product = {
      id: uid(), name: rest.name ?? "", sku: sku ?? "", description: rest.description ?? null,
      category_id: rest.category_id ?? null, supplier_id: rest.supplier_id ?? null,
      purchase_price: rest.purchase_price ?? 0, selling_price: rest.selling_price ?? 0, gst_rate: rest.gst_rate ?? 0, expiry_required: rest.expiry_required ?? false, base_unit: rest.base_unit ?? "piece",
      quantity: rest.quantity ?? 0, min_stock: rest.min_stock ?? st.settings.default_min_stock,
      image_url: rest.image_url ?? null, last_movement_at: null, created_at: created, updated_at: created,
    };
    if (prod.quantity < 0) throw new Error("Stock cannot go negative");
    st.products = [...st.products, prod];
    if (prod.quantity > 0) move(prod, "initial", prod.quantity, prod.quantity, "Opening stock");
    log("created", "product", `${prod.name} (${prod.sku})`);
    return prod;
  },
  async deleteProduct(p: Product) {
    const st = s();
    st.products = st.products.filter((x) => x.id !== p.id);
    log("deleted", "product", `${p.name} (${p.sku})`);
  },
  async saveCategory(c: { id?: string; name: string; description: string | null }) {
    const st = s();
    const { id, ...rest } = c;
    if (st.categories.some((x) => x.id !== id && x.name.toLowerCase() === rest.name.toLowerCase()))
      throw new Error("A category with this name already exists");
    if (id) st.categories = st.categories.map((x) => (x.id === id ? { ...x, ...rest } : x));
    else st.categories = [...st.categories, { id: uid(), ...rest, created_at: nowISO() }];
    log(id ? "updated" : "created", "category", rest.name);
  },
  async deleteCategory(c: Category, reassignTo: string | null) {
    const st = s();
    if (reassignTo) st.products = st.products.map((p) => (p.category_id === c.id ? { ...p, category_id: reassignTo } : p));
    if (st.products.some((p) => p.category_id === c.id)) throw new Error("This category still has products. Reassign them first.");
    st.categories = st.categories.filter((x) => x.id !== c.id);
    log("deleted", "category", c.name);
  },
  async saveSupplier(sup: Partial<Supplier> & { name: string }) {
    const st = s();
    const { id, code: _c, created_at: _d, ...rest } = sup;
    if (id) st.suppliers = st.suppliers.map((x) => (x.id === id ? { ...x, ...rest } : x));
    else {
      st.supplierSeq += 1;
      st.suppliers = [...st.suppliers, {
        id: uid(), code: `SUP-${String(st.supplierSeq).padStart(3, "0")}`, name: rest.name,
        contact_person: rest.contact_person ?? null, phone: rest.phone ?? null, email: rest.email ?? null,
        address: rest.address ?? null, created_at: nowISO(),
      }];
    }
    log(id ? "updated" : "created", "supplier", rest.name);
  },
  async deleteSupplier(sup: Supplier) {
    const st = s();
    if (st.products.some((p) => p.supplier_id === sup.id)) throw new Error("This supplier still supplies products. Reassign them first.");
    st.suppliers = st.suppliers.filter((x) => x.id !== sup.id);
    log("deleted", "supplier", sup.name);
  },
  async recordPurchase(v: { reference: string; supplier_id: string; date: string; notes: string; items: Line[] }) {
    const st = s();
    checkLines(v.items, "purchase");
    const sup = st.suppliers.find((x) => x.id === v.supplier_id);
    if (!sup) throw new Error("Supplier not found");
    if (st.purchases.some((x) => x.reference === v.reference)) throw new Error("This reference is already used — please use another");
    let existingOps: { batches?: { product_id: string; batch_code: string }[] } = {};
    try { existingOps = JSON.parse(localStorage.getItem("stockwise-operations-v1") ?? "{}"); } catch { /* no batch registry */ }
    for (const it of v.items) {
      const p=st.products.find(x=>x.id===it.product_id); if(!p) throw new Error("Product not found");
      const sensitive=Boolean(p.expiry_required)||/milk|dairy|food|beverage|medicine|medicin|pharma|tablet|capsule|syrup|cosmetic|consumable|perishable/i.test(p.name);
      if(sensitive&&!it.expiry_date) throw new Error(`An expiry date is required for ${p.name}`);
      if(it.expiry_date&&it.expiry_date<todayISO()) throw new Error("A new purchase batch cannot already be expired");
      if(it.batch_code?.trim()&&(existingOps.batches??[]).some(b=>b.product_id===p.id&&b.batch_code.toLowerCase()===it.batch_code!.trim().toLowerCase())) throw new Error(`Batch ${it.batch_code} already exists for ${p.name}`);
    }
    const id = uid();
    const items: PurchaseItem[] = [];
    for (const it of v.items) {
      const p = st.products.find((x) => x.id === it.product_id);
      if (!p) continue;
      const after = p.quantity + it.quantity;
      setQty(p.id, after);
      const sensitive=Boolean(p.expiry_required)||/milk|dairy|food|beverage|medicine|medicin|pharma|tablet|capsule|syrup|cosmetic|consumable|perishable/i.test(p.name);
      const savedBatchCode=it.batch_code?.trim()||(sensitive||it.expiry_date?`AUTO-${uid().slice(0,8)}`:"");
      if (savedBatchCode) { try { const raw=localStorage.getItem("stockwise-operations-v1"); const op=raw?JSON.parse(raw) as {batches?:unknown[];returns?:unknown[];units?:unknown[]}:{}; const batches=op.batches??[]; if(batches.some((b)=>{const x=b as {product_id?:string;batch_code?:string};return x.product_id===p.id&&x.batch_code?.toLowerCase()===savedBatchCode.toLowerCase();})) throw new Error("This batch code already exists for this product"); localStorage.setItem("stockwise-operations-v1",JSON.stringify({...op,batches:[{id:uid(),product_id:p.id,batch_code:savedBatchCode,quantity:it.quantity,expiry_date:it.expiry_date??null,received_at:v.date||todayISO(),supplier_id:sup.id},...batches]})); } catch(e) { if(e instanceof Error) throw e; } }
      st.products = st.products.map((x) => (x.id === p.id ? { ...x, purchase_price: it.unit_price } : x));
      move(p, "purchase", it.quantity, after, v.reference);
      items.push({
        id: uid(), purchase_id: id, product_id: p.id, product_name: p.name, sku: p.sku, quantity: it.quantity,
        unit_cost: it.unit_price, line_total: it.quantity * it.unit_price,
      });
    }
    const total = items.reduce((a, i) => a + i.line_total, 0);
    st.purchases = [{
      id, reference: v.reference, supplier_id: sup.id, supplier_name: sup.name, purchase_date: v.date || todayISO(),
      total, notes: v.notes || null, created_at: nowISO(), purchase_items: items,
    }, ...st.purchases];
    log("recorded", "purchase", `${v.reference} from ${sup.name} — ₹${total}`);
  },
  async recordSale(v: { reference: string; date: string; notes: string; items: Line[]; discountAmount?: number; customerName?: string; customerPhone?: string }) {
    const st = s();
    checkLines(v.items, "sale");
    if (st.sales.some((x) => x.reference === v.reference)) throw new Error("This reference is already used — please use another");
    // Validate every line and prepare batch allocations before mutating any stock.
    const left = new Map(st.products.map((p) => [p.id, p.quantity]));
    let ops: { batches?: { id: string; product_id: string; quantity: number; expiry_date: string | null }[] } = {};
    try { ops = JSON.parse(localStorage.getItem("stockwise-operations-v1") ?? "{}"); } catch { /* no batch registry */ }
    const allocations: { batchId: string; quantity: number }[] = [];
    const batchWorking = (ops.batches ?? []).map(b => ({...b}));
    for (const it of v.items) {
      const p = st.products.find((x) => x.id === it.product_id);
      const available = left.get(it.product_id) ?? 0;
      if (!p) throw new Error("Product not found");
      if (available < it.quantity) throw new Error(`Insufficient stock for ${p.name} (available ${available}, requested ${it.quantity})`);
      if (p.expiry_required) {
        const valid = batchWorking.filter(b => b.product_id === p.id && b.expiry_date && b.expiry_date >= todayISO() && b.quantity > 0).sort((a,b)=>(a.expiry_date??"").localeCompare(b.expiry_date??""));
        const batchAvailable = valid.reduce((sum,b)=>sum+b.quantity,0);
        if (batchAvailable < it.quantity) throw new Error(`Insufficient unexpired batch stock for ${p.name}. Review expiry batches before billing.`);
        let remaining=it.quantity;
        for(const b of valid){const take=Math.min(remaining,b.quantity);b.quantity-=take;allocations.push({batchId:b.id,quantity:take});remaining-=take;if(!remaining)break;}
      }
      left.set(it.product_id, available - it.quantity);
    }
    if (allocations.length) localStorage.setItem("stockwise-operations-v1", JSON.stringify({...ops,batches:batchWorking}));
    const id = uid();
    const items: SaleItem[] = [];
    for (const it of v.items) {
      const p = st.products.find((x) => x.id === it.product_id);
      if (!p) continue;
      const after = p.quantity - it.quantity;
      setQty(p.id, after);
      move(p, "sale", -it.quantity, after, v.reference);
      items.push({
        id: uid(), sale_id: id, product_id: p.id, product_name: p.name, sku: p.sku, quantity: it.quantity,
        unit_price: it.unit_price, unit_cost: p.purchase_price, line_total: it.quantity * it.unit_price,
      });
    }
    const gross = items.reduce((a, i) => a + i.line_total, 0);
    const discount = Math.max(0, Math.min(gross, Number(v.discountAmount ?? 0)));
    const discountFactor = gross > 0 ? (gross - discount) / gross : 1;
    for (const item of items) item.line_total = Math.round(item.line_total * discountFactor * 100) / 100;
    const total = items.reduce((sum, item) => sum + item.line_total, 0);
    st.sales = [{
      id, reference: v.reference, sale_date: v.date || todayISO(), total, discount_amount: discount, customer_name: v.customerName ?? null, customer_phone: v.customerPhone ?? null,
      cost_total: items.reduce((a, i) => a + i.quantity * i.unit_cost, 0),
      notes: v.notes || null, created_at: nowISO(), sale_items: items,
    }, ...st.sales];
    log("recorded", "sale", `${v.reference} — ₹${total}`);
  },
  async adjustStock(v: { product_id: string; quantity: number; reason: string }) {
    if (!Number.isInteger(v.quantity) || v.quantity < 0) throw new Error("Stock cannot be negative");
    const p = s().products.find((x) => x.id === v.product_id);
    if (!p) throw new Error("Product not found");
    if (p.quantity === v.quantity) return;
    setQty(p.id, v.quantity);
    move(p, "adjustment", v.quantity - p.quantity, v.quantity, v.reason || "Manual adjustment");
    log("adjusted", "stock", `${p.name}: ${p.quantity} → ${v.quantity}`);
  },
  async changeBaseCurrency(v: { newCurrency: string; rate: number }) {
    if (!Number.isFinite(v.rate) || v.rate <= 0) throw new Error("A valid exchange rate is required");
    const st = s();
    const old = st.settings.currency;
    if (old === v.newCurrency) return;
    for (const p of st.products) {
      p.purchase_price = Math.round(p.purchase_price * v.rate * 100) / 100;
      p.selling_price = Math.round(p.selling_price * v.rate * 100) / 100;
    }
    for (const purchase of st.purchases) {
      purchase.total = Math.round(purchase.total * v.rate * 100) / 100;
      for (const item of purchase.purchase_items) {
        item.unit_cost = Math.round(item.unit_cost * v.rate * 100) / 100;
        item.line_total = Math.round(item.line_total * v.rate * 100) / 100;
      }
    }
    for (const sale of st.sales) {
      sale.total = Math.round(sale.total * v.rate * 100) / 100;
      sale.cost_total = Math.round(sale.cost_total * v.rate * 100) / 100;
      for (const item of sale.sale_items) {
        item.unit_price = Math.round(item.unit_price * v.rate * 100) / 100;
        item.unit_cost = Math.round(item.unit_cost * v.rate * 100) / 100;
        item.line_total = Math.round(item.line_total * v.rate * 100) / 100;
      }
    }
    st.settings.currency = v.newCurrency;
    log("converted", "currency", `${old} → ${v.newCurrency} at ${v.rate}`);
  },
  async saveSettings(next: Partial<Settings>) {
    const st = s();
    st.settings = { ...st.settings, ...next };
    log("updated", "settings", "Shop settings changed");
  },
  async saveAdminName(_id: string, full_name: string) {
    const st = s();
    st.admin = { ...st.admin, full_name };
  },
};
