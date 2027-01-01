import { beforeEach, describe, expect, it } from "vitest";
import { demoDb, demoRead, resetDemoStore } from "@/lib/demo-store";

const find = async (sku: string) => {
  const p = (await demoRead.products()).find((x) => x.sku === sku);
  if (!p) throw new Error(`missing ${sku}`);
  return p;
};

describe("stock rules", () => {
  beforeEach(() => resetDemoStore());

  it("a purchase increases stock", async () => {
    const p = await find("NB-CLM-240");
    await demoDb.recordPurchase({ reference: "PUR-T1", supplier_id: p.supplier_id ?? "", date: "", notes: "", items: [{ product_id: p.id, quantity: 30, unit_price: 68 }] });
    expect((await find("NB-CLM-240")).quantity).toBe(p.quantity + 30);
  });

  it("a sale decreases stock", async () => {
    const p = await find("NB-CLM-240");
    await demoDb.recordSale({ reference: "SAL-T1", date: "", notes: "", items: [{ product_id: p.id, quantity: 2, unit_price: 85 }] });
    expect((await find("NB-CLM-240")).quantity).toBe(p.quantity - 2);
  });

  it("never allows a sale that exceeds available stock", async () => {
    const p = await find("NB-CLM-240");
    const before = (await demoRead.sales()).length;
    await expect(
      demoDb.recordSale({ reference: "SAL-T2", date: "", notes: "", items: [{ product_id: p.id, quantity: p.quantity + 1, unit_price: 85 }] }),
    ).rejects.toThrow(/Insufficient stock/);
    expect((await find("NB-CLM-240")).quantity).toBe(p.quantity);
    expect((await demoRead.sales()).length).toBe(before);
  });

  it("keeps SKUs unique", async () => {
    await expect(demoDb.saveProduct({ name: "Copy", sku: "NB-CLM-240", purchase_price: 1, selling_price: 2, quantity: 0, min_stock: 1 })).rejects.toThrow(/SKU/);
  });

  it("blocks deleting a category that still has products", async () => {
    const c = (await demoRead.categories()).find((x) => x.name === "Pens");
    if (!c) throw new Error("missing Pens");
    await expect(demoDb.deleteCategory(c, null)).rejects.toThrow(/still has products/);
  });
});
