import { describe, expect, it } from "vitest";
import { parseInvoiceText } from "@/lib/document-parser";
import { spreadsheetRowsToInvoiceLines } from "@/lib/document-reader";
import type { Product } from "@/lib/types";

const product = { id: "p1", name: "Blue Pen", sku: "PEN-01", barcode: "8901234567890", purchase_price: 5, selling_price: 10, quantity: 20, min_stock: 2 } as Product;

describe("invoice OCR text parser", () => {
  it("extracts a line and matches a known product by name", () => {
    const rows = parseInvoiceText("Blue Pen 3 10.00", [product]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.productId).toBe("p1");
    expect(rows[0]?.quantity).toBe("3");
    expect(rows[0]?.unitPrice).toBe("10");
  });

  it("leaves unknown products unmatched for manual review", () => {
    const rows = parseInvoiceText("Unknown Notebook 2 45.00", [product]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.productId).toBe("");
    expect(rows[0]?.confidence).toBe("review");
  });

  it("does not mistake a numeric SKU or barcode for the quantity", () => {
    const rows = parseInvoiceText("8901234567890 Blue Pen 4 12.50", [product]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.productId).toBe("p1");
    expect(rows[0]?.quantity).toBe("4");
    expect(rows[0]?.unitPrice).toBe("12.5");
  });

  it("ignores invoice totals and summary rows", () => {
    expect(parseInvoiceText("Grand Total 250.00\nGST 18.00", [product])).toHaveLength(0);
  });

  it("supports comma-grouped amounts", () => {
    const rows = parseInvoiceText("Blue Pen 2 1,250.00", [product]);
    expect(rows[0]?.quantity).toBe("2");
    expect(rows[0]?.unitPrice).toBe("1250");
  });

  it("does not split digits embedded in product names such as A4", () => {
    const a4 = { ...product, id: "p2", name: "A4 Notebook" } as Product;
    const rows = parseInvoiceText("A4 Notebook 2 50.00", [a4]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.description).toBe("A4 Notebook");
    expect(rows[0]?.quantity).toBe("2");
    expect(rows[0]?.productId).toBe("p2");
  });

  it("uses the unit rate when the invoice also includes a line total", () => {
    const rows = parseInvoiceText("Blue Pen 3 10.00 30.00", [product]);
    expect(rows[0]?.quantity).toBe("3");
    expect(rows[0]?.unitPrice).toBe("10");
  });

  it("reads normalized spreadsheet rows without confusing tax and discount columns for price", () => {
    const row = "@@SWROW@@" + JSON.stringify({ description: "Blue Pen", sku: "PEN-01", barcode: "8901234567890", quantity: "200", unitPrice: "6.00", sellingPrice: "10.00" });
    const rows = parseInvoiceText(row, [product]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.productId).toBe("p1");
    expect(rows[0]?.quantity).toBe("200");
    expect(rows[0]?.unitPrice).toBe("6");
    expect(rows[0]?.sku).toBe("PEN-01");
    expect(rows[0]?.barcode).toBe("8901234567890");
    expect(rows[0]?.sellingPrice).toBe("10");
  });

  it("keeps a new product unmatched but preserves its invoice SKU and barcode", () => {
    const row = "@@SWROW@@" + JSON.stringify({ description: "New Geometry Box", sku: "GEO-NEW-01", barcode: "8901111111111", quantity: "12", unitPrice: "95.00" });
    const rows = parseInvoiceText(row, [product]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.productId).toBe("");
    expect(rows[0]?.sku).toBe("GEO-NEW-01");
    expect(rows[0]?.barcode).toBe("8901111111111");
    expect(rows[0]?.quantity).toBe("12");
  });


  it("maps a CSV purchase row by headers and ignores tax and discount for unit cost", () => {
    const normalized = spreadsheetRowsToInvoiceLines([{
      "Invoice Number": "INV-1042", "Supplier": "Sri Lakshmi Stationers", "SKU": "PEN-01",
      "Barcode": "8901234567890", "Product Name": "Blue Pen", "Quantity": 200,
      "Unit Purchase Price": 6, "Selling Price": 10, "Tax Percent": 5, "Discount": 10,
    }]);
    const rows = parseInvoiceText(normalized, [product]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.productId).toBe("p1");
    expect(rows[0]?.quantity).toBe("200");
    expect(rows[0]?.unitPrice).toBe("6");
    expect(rows[0]?.sellingPrice).toBe("10");
  });

  it("reads simple CSV product rows", () => {
    const rows = parseInvoiceText("SKU,Product,Qty,Rate,Amount\nPEN-01,Blue Pen,3,10.00,30.00", [product]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.productId).toBe("p1");
    expect(rows[0]?.quantity).toBe("3");
    expect(rows[0]?.unitPrice).toBe("10");
  });
});

it("joins wrapped product descriptions with the quantity and price row", () => {
  const rows = parseInvoiceText("Blue Ball Pen 0.5 mm\n24 8.00 192.00", [product]);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.quantity).toBe("24");
  expect(rows[0]?.unitPrice).toBe("8");
});
