import { describe, expect, it } from "vitest";
import { buildSnapshot, ruleBasedAnswer } from "@/lib/insights";
import type { InventoryData, Product } from "@/lib/types";

const prod = (name: string, quantity: number, min_stock: number): Product => ({
  id: name, name, sku: name, description: null, category_id: null, supplier_id: null, purchase_price: 10, selling_price: 15,
  quantity, min_stock, image_url: null, last_movement_at: null, created_at: "", updated_at: "",
});
const data: InventoryData = { products: [prod("A", 0, 5), prod("B", 3, 5), prod("C", 50, 5)], categories: [], suppliers: [], purchases: [], sales: [], movements: [], activity: [] };

describe("StockWise AI rules", () => {
  it("responds naturally to a greeting without dumping the inventory overview", () => {
    const a = ruleBasedAnswer("hi", buildSnapshot(data));
    expect(a).toMatch(/^Hi!/);
    expect(a).not.toContain("Inventory overview");
  });
  it("lists only zero-stock products as out of stock", () => {
    const a = ruleBasedAnswer("Which products are out of stock?", buildSnapshot(data));
    expect(a).toContain("1 product(s) are out of stock");
    expect(a).toContain("- A (A)");
    expect(a).not.toContain("- B (B)");
  });
  it("restock suggestions include low and out products", () => {
    const a = ruleBasedAnswer("What should I restock?", buildSnapshot(data));
    expect(a).toContain("2 product(s) need restocking");
  });
});
