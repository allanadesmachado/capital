"use client";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { brl } from "@/lib/finance";

export const PALETTE = ["#1f4d3a", "#a8873a", "#5b7c99", "#b5654a", "#7a6a9b", "#4f8a74", "#c2a35d", "#8a8a90", "#3e5e7e", "#9c5b72"];
const axis = { fontSize: 11, fill: "#8a8a90" };
const short = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : `${Math.round(v)}`);
const monthLabel = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return new Date(y, mm - 1, 1).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
};
const tip = { contentStyle: { borderRadius: 12, border: "1px solid #e4e0d6", fontSize: 12, background: "#fffdf9" }, formatter: (v: unknown) => brl(Number(v)) };

export function IncomeExpenseChart({ data }: { data: { month: string; income: number; expense: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} barGap={2}>
        <CartesianGrid vertical={false} stroke="#efece4" />
        <XAxis dataKey="month" tickFormatter={monthLabel} tick={axis} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={short} tick={axis} axisLine={false} tickLine={false} width={40} />
        <Tooltip {...tip} labelFormatter={(l) => monthLabel(String(l))} cursor={{ fill: "#efece4" }} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="income" name="Receitas" fill="#1f4d3a" radius={[4, 4, 0, 0]} />
        <Bar dataKey="expense" name="Despesas" fill="#c9b98f" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LineSeries({ data, keys, height = 200, percent = false }: { data: object[]; keys: { key: string; name: string; color: string; dashed?: boolean }[]; height?: number; percent?: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data}>
        <CartesianGrid vertical={false} stroke="#efece4" />
        <XAxis dataKey="month" tickFormatter={(m) => (typeof m === "string" ? monthLabel(m) : String(m))} tick={axis} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={(v) => (percent ? `${Math.round(v * 100)}%` : short(v))} tick={axis} axisLine={false} tickLine={false} width={40} />
        <Tooltip contentStyle={tip.contentStyle} formatter={(v) => (percent ? `${(Number(v) * 100).toFixed(1).replace(".", ",")}%` : brl(Number(v)))} labelFormatter={(l) => (typeof l === "string" ? monthLabel(l) : `Mês ${l}`)} />
        {keys.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
        {keys.map((k) => <Line key={k.key} dataKey={k.key} name={k.name} stroke={k.color} strokeWidth={2} dot={false} strokeDasharray={k.dashed ? "4 4" : undefined} connectNulls />)}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function AreaSeries({ data, dataKey, name, height = 200 }: { data: object[]; dataKey: string; name: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data}>
        <defs>
          <linearGradient id="g-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1f4d3a" stopOpacity={0.25} />
            <stop offset="100%" stopColor="#1f4d3a" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#efece4" />
        <XAxis dataKey="month" tickFormatter={monthLabel} tick={axis} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={short} tick={axis} axisLine={false} tickLine={false} width={44} />
        <Tooltip {...tip} labelFormatter={(l) => monthLabel(String(l))} />
        <Area dataKey={dataKey} name={name} stroke="#1f4d3a" strokeWidth={2} fill="url(#g-area)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, height = 200 }: { data: { name: string; value: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none">
          {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
        </Pie>
        <Tooltip {...tip} />
      </PieChart>
    </ResponsiveContainer>
  );
}

/** Barras horizontais simples (sem recharts) para rankings de categoria. */
export function CategoryBars({ items, max = 8 }: { items: { name: string; total: number; share: number }[]; max?: number }) {
  const top = items.slice(0, max);
  const peak = Math.max(...top.map((i) => i.total), 1);
  return (
    <div className="space-y-2.5">
      {top.map((i, k) => (
        <div key={i.name}>
          <div className="flex justify-between text-[13px]">
            <span>{i.name}</span>
            <span className="num text-ink-2">{brl(i.total)} <span className="text-ink-3">· {Math.round(i.share * 100)}%</span></span>
          </div>
          <div className="h-1.5 rounded-full bg-paper-2 mt-1 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(i.total / peak) * 100}%`, background: PALETTE[k % PALETTE.length] }} />
          </div>
        </div>
      ))}
    </div>
  );
}
