'use client';

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

export interface RevenuePoint {
  month: string;
  installation: number;
  subscription: number;
}

/**
 * Monthly revenue, split by what it is: one-time installation charges
 * against recurring subscription. Stacked because the two add up to the
 * month's total, which is the figure the founder cares about.
 * Values arrive in rupees, already converted from paise server-side.
 */
export function RevenueChart({ data }: { data: RevenuePoint[] }) {
  if (data.length === 0) {
    return (
      <p className="px-5 py-10 text-center text-[13.5px] text-muted">
        Revenue appears here once the first payment is recorded.
      </p>
    );
  }

  return (
    <div className="h-64 w-full px-2 py-4">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 4 }}>
          <CartesianGrid vertical={false} stroke="#E4E7EC" />
          <XAxis
            dataKey="month"
            tick={{ fontSize: 12, fill: '#475467' }}
            axisLine={{ stroke: '#E4E7EC' }}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 12, fill: '#475467' }}
            axisLine={false}
            tickLine={false}
            width={56}
            tickFormatter={(v: number) => `₹${v.toLocaleString('en-IN')}`}
          />
          <Tooltip
            formatter={(value, name) => [
              `₹${Number(value ?? 0).toLocaleString('en-IN')}`,
              name === 'installation' ? 'Installation' : 'Subscription',
            ]}
            contentStyle={{
              borderRadius: 8,
              border: '1px solid #E4E7EC',
              fontSize: 13,
              boxShadow: '0 4px 8px -2px rgba(16,24,40,.1)',
            }}
          />
          <Bar dataKey="subscription" stackId="r" fill="#1D4ED8" radius={[0, 0, 0, 0]} />
          <Bar dataKey="installation" stackId="r" fill="#0B1F3A" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      <div className="mt-2 flex items-center justify-center gap-5 text-[12.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-brand-600" /> Subscription
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-navy-900" /> Installation
        </span>
      </div>
    </div>
  );
}
