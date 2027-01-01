import { describe, expect, it } from "vitest";
import { grossProfit, stockStatus, validateSaleQuantity } from "@/lib/inventory";

describe("stock classification", () => {
  it("is out of stock at exactly zero", () => expect(stockStatus(0, 10)).toBe("out"));
  it("is low when above zero but at the threshold", () => expect(stockStatus(10, 10)).toBe("low"));
  it("is low below the threshold", () => expect(stockStatus(3, 10)).toBe("low"));
  it("is healthy above the threshold", () => expect(stockStatus(11, 10)).toBe("healthy"));
});

describe("sale quantity", () => {
  it("prevents overselling", () => expect(validateSaleQuantity(6, 5)).not.toBeNull());
  it("allows selling all remaining stock", () => expect(validateSaleQuantity(5, 5)).toBeNull());
  it("rejects zero quantity", () => expect(validateSaleQuantity(0, 5)).not.toBeNull());
});

describe("profit", () => {
  it("is revenue minus cost, not revenue", () => {
    const r = grossProfit([{ total: 100, cost_total: 70 } as never, { total: 50, cost_total: 30 } as never]);
    expect(r).toEqual({ revenue: 150, cost: 100, profit: 50 });
  });
});
