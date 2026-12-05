'use client';

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

export interface HistoryPoint {
  exam: string;
  percentage: number | null;
  rank: number | null;
}

/**
 * A child's percentage across published examinations.
 *
 * Only this child's own figures are plotted. Nothing here is derived from
 * another student's record: the batch comparison on the page beside it
 * uses averages computed in the database and returned as single numbers.
 */
export function PerformanceChart({ data }: { data: HistoryPoint[] }) {
  if (data.length < 2) {
    return (
      <p className="px-4 py-8 text-center text-[13.5px] text-muted">
        A trend appears here once a second examination has been published.
      </p>
    );
  }

  return (
    <div className="h-56 w-full px-1 py-4">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 12, bottom: 0, left: -12 }}>
          <CartesianGrid vertical={false} stroke="#E4E7EC" />
          <XAxis
            dataKey="exam"
            tick={{ fontSize: 11, fill: '#475467' }}
            axisLine={{ stroke: '#E4E7EC' }}
            tickLine={false}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fontSize: 11, fill: '#475467' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${v}%`}
          />
          <Tooltip
            formatter={(value) => [`${Number(value ?? 0).toFixed(1)}%`, 'Percentage']}
            contentStyle={{
              borderRadius: 8,
              border: '1px solid #E4E7EC',
              fontSize: 13,
            }}
          />
          <Line
            type="monotone"
            dataKey="percentage"
            stroke="#1D4ED8"
            strokeWidth={2.5}
            dot={{ r: 4, fill: '#1D4ED8' }}
            activeDot={{ r: 5 }}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
