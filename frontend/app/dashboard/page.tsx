'use client';

import { useAuthStore } from '@/lib/auth-store';
import {
  Package,
  TrendingUp,
  Clock,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { StatCard } from '@/components/stat-card';
import { QuickActions } from '@/components/quick-actions';

export default function DashboardPage() {
  const { user } = useAuthStore();

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-4xl font-bold mb-2">Welcome back, {user?.displayName}</h1>
        <p className="text-slate-600">
          Manage your parcel deliveries efficiently with our platform
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard
          icon={Package}
          label="Total Orders"
          value="1,284"
          trend="+12.5%"
          trendUp
        />
        <StatCard
          icon={CheckCircle}
          label="Delivered"
          value="968"
          trend="+8.2%"
          trendUp
        />
        <StatCard
          icon={Clock}
          label="In Transit"
          value="214"
          trend="+4.1%"
          trendUp
        />
        <StatCard
          icon={AlertCircle}
          label="Failed Deliveries"
          value="102"
          trend="-2.3%"
          trendUp={false}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <div className="card">
            <h2 className="text-xl font-bold mb-6">Recent Orders</h2>
            <div className="space-y-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="flex items-center justify-between p-4 bg-slate-50 rounded-lg border border-slate-200"
                >
                  <div>
                    <p className="font-semibold">Order #{1001 + i}</p>
                    <p className="text-sm text-slate-600">
                      Recipient: John Doe
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="font-medium">In Transit</p>
                      <p className="text-sm text-slate-600">Est. 2 days</p>
                    </div>
                    <span className="badge badge-info">PENDING</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div>
          <QuickActions />
        </div>
      </div>
    </div>
  );
}
