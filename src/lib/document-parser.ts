import type { Product } from "@/lib/types";

export type ParsedDocumentLine = {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
  productId: string;
  categoryId: string;
  sku: string;
  barcode: string;
  sellingPrice: string;
  batchCode: string;
  expiryDate: string;
  confidence: "matched" | "review";
};

type StructuredRow = { description?: string; sku?: string; barcode?: string; quantity?: unknown; unitPrice?: unknown; sellingPrice?: unknown };

/** Parses normalized spreadsheet rows first, then falls back to conservative OCR text parsing. */
export function parseInvoiceText(text: string, products: Product[]): ParsedDocumentLine[] {
  const found: ParsedDocumentLine[] = [];
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let wrappedDescription = "";
  for (const rawLine of lines) {
    let line = rawLine;
    if (line.startsWith("@@SWUNMAPPED@@")) continue;
    if (line.startsWith("@@SWROW@@")) {
      try {
        const row = JSON.parse(line.slice(9)) as StructuredRow;
        const description = String(row.description ?? "").trim();
        const quantity = Number(row.quantity);
        const unitPrice = Number(row.unitPrice);
        if (!description || !Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) continue;
        found.push(makeLine(description, String(quantity), String(unitPrice), String(row.sku ?? "").trim(), String(row.barcode ?? "").trim(), row.sellingPrice == null ? "" : String(row.sellingPrice), products));
      } catch { /* malformed structured row remains visible in extracted text, not posted */ }
      continue;
    }
    if (/^(sub\s*total|grand\s*total|total|tax|gst|cgst|sgst|discount|round\s*off|invoice\s*no|date|page\s+\d+|sku\b|item\b.*qty|product\b.*qty|description\b.*qty)/i.test(line)) { wrappedDescription = ""; continue; }
    const tokens: { value: number; start: number }[] = [];
    const numberPattern = /(?<![a-z])(?:₹|rs\.?\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?![a-z])/gi;
    for (const match of line.matchAll(numberPattern)) {
      if (!match[1]) continue;
      tokens.push({ value: Number(match[1].replace(/,/g, "")), start: match.index ?? 0 });
    }
    if (tokens.length < 2) { if (/[a-z]/i.test(line) && !/^(invoice|supplier|bill to|ship to|phone|address|gstin|tax id|terms|thank you|payment|bank details|website|email)/i.test(line)) wrappedDescription = `${wrappedDescription} ${line}`.trim(); continue; }
    let qty = tokens[tokens.length - 2]!;
    let price = tokens[tokens.length - 1]!;
    if (tokens.length >= 3) {
      const q = tokens[tokens.length - 3]!; const rate = tokens[tokens.length - 2]!; const total = tokens[tokens.length - 1]!;
      if (Number.isSafeInteger(q.value) && q.value > 0 && Math.abs(q.value * rate.value - total.value) <= Math.max(.02, Math.abs(total.value) * .0001)) { qty = q; price = rate; }
    }
    const currentDescription = line.slice(0, qty.start).replace(/[|,;:_-]+/g, " ").replace(/\s+/g, " ").trim();
    const description = `${wrappedDescription} ${currentDescription}`.trim();
    wrappedDescription = "";
    if (description.length >= 2 && /[a-z]/i.test(description) && Number.isSafeInteger(qty.value) && qty.value > 0 && price.value >= 0)
      found.push(makeLine(description, String(qty.value), String(price.value), "", "", "", products));
  }
  return found;
}

function makeLine(description: string, quantity: string, unitPrice: string, sku: string, barcode: string, sellingPrice: string, products: Product[]): ParsedDocumentLine {
  const normalized = normalize(description);
  const exactBarcode = barcode ? products.find((p) => (p.barcode ?? "").trim().toLowerCase() === barcode.toLowerCase()) : undefined;
  const exactSku = sku ? products.find((p) => p.sku.trim().toLowerCase() === sku.toLowerCase()) : undefined;
  const exactName = products.find((p) => normalize(p.name) === normalized);
  const safeNameMatch = products.find((p) => { const n = normalize(p.name); return n.length >= 5 && (normalized === n || normalized.includes(n) || n.includes(normalized)); });
  const match = exactBarcode ?? exactSku ?? exactName ?? safeNameMatch;
  return { id: makeId(), description, quantity, unitPrice, productId: match?.id ?? "", categoryId: match?.category_id ?? "", sku, barcode, sellingPrice, batchCode: "", expiryDate: "", confidence: match ? "matched" : "review" };
}
function normalize(value: string) { return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " "); }
function makeId() { return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `ocr-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
