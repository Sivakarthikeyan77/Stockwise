/**
 * Client-side invoice document reader.
 * Digital text is extracted directly; scanned PDF pages and image files use
 * the same Tesseract OCR engine already used by StockWise.
 */
export type DocumentReadProgress = (percent: number, label: string) => void;

const MAX_PDF_PAGES = 40;

export async function readInvoiceFiles(
  files: File[],
  onProgress: DocumentReadProgress = () => undefined,
): Promise<string> {
  const sections: string[] = [];
  const totalUnits = files.reduce((sum, file) => sum + (isPdf(file) ? MAX_PDF_PAGES : 1), 0);
  let completedUnits = 0;
  const report = (label: string, fraction = 0) => {
    onProgress(Math.min(99, Math.round(((completedUnits + fraction) / Math.max(1, totalUnits)) * 100)), label);
  };

  const { createWorker } = await import("tesseract.js");
  let ocrWorker: Awaited<ReturnType<typeof createWorker>> | undefined;
  const getOcrWorker = async () => {
    if (!ocrWorker) {
      ocrWorker = await createWorker("eng", 1, {
        logger: (message) => {
          if (message.status === "recognizing text") report("Recognizing text with OCR…", message.progress);
        },
      });
    }
    return ocrWorker;
  };

  try {
    for (const file of files) {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      report(`Reading ${file.name}…`);

      if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|bmp)$/i.test(file.name)) {
        const worker = await getOcrWorker();
        const result = await worker.recognize(file);
        sections.push(`--- ${file.name} ---\n${result.data.text}`);
        completedUnits += 1;
        report(`Read ${file.name}`);
        continue;
      }

      if (extension === "pdf" || file.type === "application/pdf") {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const workerUrl = await import("pdfjs-dist/legacy/build/pdf.worker.mjs?url");
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default;
        const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
        if (pdf.numPages > MAX_PDF_PAGES) {
          throw new Error(`${file.name} has ${pdf.numPages} pages. The current limit is ${MAX_PDF_PAGES} pages per PDF.`);
        }
        const pageTexts: string[] = [];
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          const page = await pdf.getPage(pageNumber);
          const content = await page.getTextContent();
          const digitalText = pdfItemsToLines(content.items).trim();

          if (digitalText.length >= 20) {
            pageTexts.push(digitalText);
          } else {
            const viewport = page.getViewport({ scale: 1.6 });
            const canvas = document.createElement("canvas");
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Your browser could not create a canvas to read the scanned PDF.");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            await page.render({ canvas, canvasContext: context, viewport }).promise;
            const worker = await getOcrWorker();
            const result = await worker.recognize(canvas);
            pageTexts.push(result.data.text);
          }
          completedUnits += 1;
          report(`Reading PDF page ${pageNumber} of ${pdf.numPages}`);
        }
        sections.push(`--- ${file.name} ---\n${pageTexts.join("\n\n")}`);
        continue;
      }

      if (extension === "docx" || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        const mammoth = await import("mammoth");
        const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        sections.push(`--- ${file.name} ---\n${result.value}`);
        completedUnits += 1;
        report(`Read ${file.name}`);
        continue;
      }

      if (["xlsx", "xls"].includes(extension) || file.type.includes("spreadsheet") || file.type.includes("excel")) {
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
        const sheets = workbook.SheetNames.map((name) => {
          const sheet = workbook.Sheets[name];
          return `Sheet: ${name}\n${sheet ? spreadsheetRowsToInvoiceLines(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" })) : ""}`;
        });
        sections.push(`--- ${file.name} ---\n${sheets.join("\n\n")}`);
        completedUnits += 1;
        report(`Read ${file.name}`);
        continue;
      }

      if (["csv", "txt"].includes(extension) || file.type === "text/csv" || file.type === "text/plain") {
        if (extension === "csv" || file.type === "text/csv") {
          const XLSX = await import("xlsx");
          const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
          const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
          const rows = sheet ? XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" }) : [];
          sections.push(`--- ${file.name} ---\n${spreadsheetRowsToInvoiceLines(rows)}`);
        } else {
          sections.push(`--- ${file.name} ---\n${await file.text()}`);
        }
        completedUnits += 1;
        report(`Read ${file.name}`);
        continue;
      }

      throw new Error(`Unsupported file: ${file.name}. Use JPG, PNG, WEBP, BMP, PDF, DOCX, XLSX, XLS, CSV or TXT.`);
    }
  } finally {
    if (ocrWorker) await ocrWorker.terminate();
  }

  onProgress(100, "Document reading complete");
  return sections.join("\n\n");
}

function isPdf(file: File) {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}


export function spreadsheetRowsToInvoiceLines(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const keys = Object.keys(rows[0] ?? {});
  const find = (patterns: RegExp[]) => keys.find((key) => patterns.some((pattern) => pattern.test(key.trim().toLowerCase())));
  const nameKey = find([/^product(?:\s*name)?$/, /^item(?:\s*name)?$/, /description/, /particulars?/]);
  const qtyKey = find([/^qty$/, /quantity/, /^units?$/]);
  const priceKey = find([/unit\s*(?:purchase\s*)?price/, /purchase\s*price/, /unit\s*cost/, /^rate$/, /^cost$/]);
  const sellingPriceKey = find([/selling\s*price/, /retail\s*price/, /mrp/]);
  const skuKey = find([/^sku$/, /item\s*code/, /product\s*code/]);
  const barcodeKey = find([/^barcode$/, /bar\s*code/, /ean/, /upc/]);
  if (!nameKey || !qtyKey || !priceKey) return rows.map((row) => `@@SWUNMAPPED@@${JSON.stringify(row)}`).join("\n");
  return rows.map((row) => {
    const value = (key?: string) => key ? String(row[key] ?? "").trim() : "";
    return `@@SWROW@@${JSON.stringify({ description: value(nameKey), sku: value(skuKey), barcode: value(barcodeKey), quantity: value(qtyKey).replace(/,/g, ""), unitPrice: value(priceKey).replace(/[₹,]/g, "").replace(/^rs\.?\s*/i, ""), sellingPrice: value(sellingPriceKey).replace(/[₹,]/g, "").replace(/^rs\.?\s*/i, "") })}`;
  }).join("\n");
}

/** Rebuild digital PDF text into visual rows using PDF.js text coordinates.
 * Joining every text fragment with spaces destroys table row boundaries and
 * makes multi-item invoices impossible to parse reliably. */
function pdfItemsToLines(items: unknown[]): string {
  const parts = items.flatMap((raw) => {
    if (!raw || typeof raw !== "object" || !("str" in raw)) return [];
    const item = raw as { str?: string; transform?: number[] };
    const value = String(item.str ?? "").trim();
    if (!value) return [];
    const x = Number(item.transform?.[4] ?? 0);
    const y = Number(item.transform?.[5] ?? 0);
    return [{ value, x, y }];
  }).sort((a,b) => b.y-a.y || a.x-b.x);
  const rows: { y:number; parts:{value:string;x:number}[] }[]=[];
  for(const part of parts){
    let row=rows.find(r=>Math.abs(r.y-part.y)<=2.2);
    if(!row){row={y:part.y,parts:[]};rows.push(row);}
    row.parts.push({value:part.value,x:part.x});
  }
  return rows.map(row=>row.parts.sort((a,b)=>a.x-b.x).map(x=>x.value).join(" ")).join("\n");
}
