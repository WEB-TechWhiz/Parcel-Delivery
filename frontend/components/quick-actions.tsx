'use client';

import { useRouter } from 'next/navigation';
import {
  Plus,
  Eye,
  Upload,
  BarChart3,
} from 'lucide-react';

export function QuickActions() {
  const router = useRouter();

  const actions = [
    {
      icon: Plus,
      label: 'Create Order',
      description: 'Start a new delivery',
      action: () => router.push('/dashboard/orders/new'),
    },
    {
      icon: Eye,
      label: 'View Orders',
      description: 'See all deliveries',
      action: () => router.push('/dashboard/orders'),
    },
    {
      icon: Upload,
      label: 'Upload POD',
      description: 'Add proof of delivery',
      action: () => router.push('/dashboard/proof-of-delivery'),
    },
    {
      icon: BarChart3,
      label: 'Analytics',
      description: 'View insights',
      action: () => router.push('/dashboard/analytics'),
    },
  ];

  return (
    <div className="card">
      <h2 className="text-xl font-bold mb-6">Quick Actions</h2>
      <div className="space-y-3">
        {actions.map((action, index) => {
          const Icon = action.icon;
          return (
            <button
              key={index}
              onClick={action.action}
              className="w-full flex items-start gap-3 p-4 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors text-left border border-transparent hover:border-slate-300"
            >
              <Icon className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-sm">{action.label}</p>
                <p className="text-xs text-slate-600">{action.description}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
