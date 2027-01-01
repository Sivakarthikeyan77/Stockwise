export type StockStatus = "healthy" | "low" | "out";

export interface Category { id: string; name: string; description: string | null; created_at: string }
export interface Supplier {
  id: string; code: string; name: string; contact_person: string | null; phone: string | null;
  email: string | null; address: string | null; created_at: string;
}
export interface Product {
  id: string; name: string; sku: string; barcode?: string | null; description: string | null;
  category_id: string | null; supplier_id: string | null;
  purchase_price: number; selling_price: number; quantity: number; min_stock: number;
  gst_rate?: number; expiry_required?: boolean; base_unit?: string;
  image_url: string | null; last_movement_at: string | null; created_at: string; updated_at: string;
}
export interface LineItem {
  id: string; product_id: string | null; product_name: string; sku: string; quantity: number;
  line_total: number;
}
export interface PurchaseItem extends LineItem { purchase_id: string; unit_cost: number }
export interface SaleItem extends LineItem { sale_id: string; unit_price: number; unit_cost: number }
export interface Purchase {
  id: string; reference: string; supplier_id: string | null; supplier_name: string;
  purchase_date: string; total: number; notes: string | null; created_at: string;
  purchase_items: PurchaseItem[];
}
export interface Sale {
  id: string; reference: string; sale_date: string; total: number; cost_total: number; discount_amount?: number; customer_name?: string | null; customer_phone?: string | null;
  notes: string | null; created_at: string; sale_items: SaleItem[];
}
export interface StockMovement {
  id: string; product_id: string | null; product_name: string; sku: string;
  type: "initial" | "purchase" | "sale" | "adjustment"; quantity_change: number;
  quantity_after: number; reference: string | null; created_at: string;
}
export interface ActivityLog { id: string; action: string; entity: string; details: string | null; created_at: string; actor_id?: string | null }
export interface Settings {
  id: number; shop_name: string; contact_email: string | null; contact_phone: string | null;
  address: string | null; currency: string; default_min_stock: number;
}
export interface Admin { id: string; full_name: string | null; email: string | null }

export interface InventoryData {
  products: Product[]; categories: Category[]; suppliers: Supplier[];
  purchases: Purchase[]; sales: Sale[]; movements: StockMovement[]; activity: ActivityLog[];
  purchase_items?: PurchaseItem[]; sale_items?: SaleItem[];
}
