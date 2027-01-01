import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Info, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InventoryGate } from "@/components/app/InventoryGate";
import { PageHeader, Panel } from "@/components/app/ui-bits";
import { pageHead } from "@/lib/head";
import { buildSnapshot, ruleBasedAnswer } from "@/lib/insights";
import type { InventoryData } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DocumentIntake } from "@/components/app/DocumentIntake";
import { usePortalRole } from "@/lib/portals";

export const Route = createFileRoute("/_authenticated/ai")({
  head: () => pageHead("StockWise AI", "Ask questions about your inventory."),
  component: Page,
});

const PROMPTS = [
  "What should I restock?", "Which products are out of stock?", "Low stock analysis", "Top selling products",
  "Which category has the highest value?", "Sales trend this week", "Inventory summary", "Recent activity",
];

function Page() {
  return (
    <>
      <PageHeader title="StockWise AI" description="Ask about stock, sales and restocking. Answers use your live inventory figures." />
      <InventoryGate>{(d, currency) => <div className="grid gap-4"><DocumentIntake data={d} currency={currency} /><Chat d={d} currency={currency} /></div>}</InventoryGate>
    </>
  );
}

interface Msg { role: "user" | "assistant"; text: string }

function Chat({ d, currency }: { d: InventoryData; currency: string }) {
  const { role } = usePortalRole();
  const snap = useMemo(() => buildSnapshot(d), [d]);
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "assistant", text: "Hi! I'm StockWise AI. I can help with stock, sales trends, restocking, product performance and business questions. What would you like to look into?" }]);
  const [q, setQ] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const ask = (question: string) => {
    const t = question.trim();
    if (!t) return;
    const safeOperationalQuestion = /^(hi|hello|hey|good morning|good afternoon|good evening)[!.\s]*$|low.?stock|out of stock|sold out|restock|reorder|inventory summary|inventory overview|stock summary|stock overview/i.test(t);
    const restricted = role !== "owner" && !safeOperationalQuestion;
    const operationalSummary = role !== "owner" && /inventory summary|inventory overview|stock summary|stock overview/i.test(t)
      ? `Operational inventory: ${snap.totals.products} products and ${snap.totals.stock_units} units on hand. ${snap.products.filter((p) => p.status === "low").length} products are low and ${snap.products.filter((p) => p.status === "out").length} are out of stock.`
      : null;
    const answer = restricted
      ? "Financial analytics and cost/profit details are restricted to the Owner portal. I can still help with stock levels, low-stock items and receiving workflows."
      : operationalSummary ?? ruleBasedAnswer(t, snap, currency);
    setMsgs((m) => [...m, { role: "user", text: t }, { role: "assistant", text: answer }]);
    setQ("");
    requestAnimationFrame(() => end.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
  };
  const onSubmit = (e: FormEvent) => { e.preventDefault(); ask(q); };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <Panel bodyClassName="flex h-[min(70vh,640px)] flex-col p-0">
        <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {msgs.map((m, i) => (
            <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm", m.role === "user" ? "bg-primary text-primary-foreground" : "border bg-muted/40")}>
                {m.role === "assistant" && <p className="mb-1 flex items-center gap-1 text-xs font-medium text-primary"><Sparkles className="size-3" /> StockWise AI</p>}
                <Rich text={m.text} />
              </div>
            </div>
          ))}
          <div ref={end} />
        </div>
        <form onSubmit={onSubmit} className="flex gap-2 border-t p-3">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your inventory…" aria-label="Ask StockWise AI" />
          <Button type="submit" disabled={!q.trim()} aria-label="Send"><Send className="size-4" /></Button>
        </form>
      </Panel>
      <div className="grid content-start gap-4">
        <Panel title="Try asking">
          <div className="flex flex-wrap gap-2">
            {PROMPTS.map((p) => <Button key={p} variant="outline" size="sm" className="h-auto whitespace-normal py-1.5 text-left text-xs" onClick={() => ask(p)}>{p}</Button>)}
          </div>
        </Panel>
        <div className="flex gap-2 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <p>Built-in inventory intelligence: answers are calculated on this device from your live stock and sales records using fixed rules. No external AI model is connected, and no data leaves the app.</p>
        </div>
      </div>
    </div>
  );
}

function Rich({ text }: { text: string }) {
  return (
    <div className="space-y-1">
      {text.split("\n").map((line, i) => {
        const bullet = /^(- |\d+\. )/.test(line);
        const parts = line.replace(/^- /, "").split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={i} className={cn(bullet && "pl-3 before:mr-1.5 before:text-muted-foreground before:content-['•']")}>
            {parts.map((p, j) => (p.startsWith("**") ? <strong key={j}>{p.slice(2, -2)}</strong> : p))}
          </p>
        );
      })}
    </div>
  );
}
