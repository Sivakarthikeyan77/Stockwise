import type { CSSProperties } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney, formatNumber } from "@/lib/inventory";
import { EmptyState } from "./ui-bits";

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-6)"];
export const colorAt = (i: number): string => COLORS[i % COLORS.length] ?? "var(--chart-1)";

export const axisProps = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false, axisLine: false } as const;

const contentStyle: CSSProperties = {
  background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12,
  color: "var(--popover-foreground)",
};
export const tooltipProps = {
  contentStyle,
  itemStyle: { color: "var(--popover-foreground)" } as CSSProperties,
  labelStyle: { color: "var(--muted-foreground)", marginBottom: 2 } as CSSProperties,
  cursor: { fill: "var(--muted)", opacity: 0.5 },
};

export const compact = (v: number) =>
  new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(v);

export const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Bar chart with one or two series; values are money unless money is false. */
export function SeriesChart({ data, series, currency, money = true, height = 260 }: {
  data: Record<string, string | number>[]; series: string[]; currency: string; money?: boolean; height?: number;
}) {
  const hasData = data.some((row) => series.some((k) => Number(row[k]) > 0));
  if (!hasData) return <EmptyState title="Nothing to chart yet" description="Records in this period will appear here." />;
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={2}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={12} />
          <YAxis {...axisProps} tickFormatter={compact} width={48} />
          <Tooltip {...tooltipProps} formatter={(v) => (money ? formatMoney(Number(v), currency) : formatNumber(Number(v)))} />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
          {series.map((k, i) => (
            <Bar key={k} dataKey={k} fill={colorAt(i)} radius={[3, 3, 0, 0]} maxBarSize={28} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
