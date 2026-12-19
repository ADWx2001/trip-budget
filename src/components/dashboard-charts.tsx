"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Chart values are plain numbers for DRAWING only; every figure a user reads as money
// (labels, tooltips) is the exact formatted string computed on the server.
export interface ChartDatum {
  name: string;
  value: number;
  label: string;
}

const COLORS = ["#0f766e", "#2563eb", "#9333ea", "#d97706", "#db2777", "#4b5563", "#16a34a", "#0891b2"];

export function ExpenseBreakdownChart({ data }: { data: ChartDatum[] }) {
  if (data.length === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">No expenses yet.</p>;
  }
  return (
    <div className="h-64 w-full" data-testid="chart-categories" role="img" aria-label="Expenses by category">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2} isAnimationActive={false}>
            {data.map((d, i) => <Cell key={d.name} fill={COLORS[i % COLORS.length]} />)}
          </Pie>
          <Tooltip formatter={(_v, _n, item) => (item.payload as ChartDatum).label} />
          <Legend verticalAlign="bottom" height={48} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MoneyOverviewChart({ data }: { data: ChartDatum[] }) {
  return (
    <div className="h-64 w-full" data-testid="chart-overview" role="img" aria-label="Expected, collected, spent and group cash">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 12 }} />
          <YAxis width={56} tick={{ fontSize: 11 }} tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <Tooltip formatter={(_v, _n, item) => (item.payload as ChartDatum).label} />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((d, i) => <Cell key={d.name} fill={COLORS[i % COLORS.length]} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
