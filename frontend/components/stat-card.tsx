import { LucideIcon, TrendingUp, TrendingDown } from 'lucide-react';

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  trend?: string;
  trendUp?: boolean;
}

export function StatCard({
  icon: Icon,
  label,
  value,
  trend,
  trendUp = true,
}: StatCardProps) {
  return (
    <div className="card">
      <div className="flex items-start justify-between mb-4">
        <div className="bg-blue-100 rounded-lg p-3">
          <Icon className="w-6 h-6 text-primary" />
        </div>
        {trend && (
          <div
            className={`flex items-center gap-1 text-sm font-medium ${
              trendUp ? 'text-green-600' : 'text-red-600'
            }`}
          >
            {trendUp ? (
              <TrendingUp className="w-4 h-4" />
            ) : (
              <TrendingDown className="w-4 h-4" />
            )}
            {trend}
          </div>
        )}
      </div>
      <p className="text-slate-600 text-sm font-medium mb-2">{label}</p>
      <p className="text-3xl font-bold">{value}</p>
    </div>
  );
}
