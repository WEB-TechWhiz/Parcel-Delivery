'use client';

import { useState, FormEvent } from 'react';
import {
  Search,
  Filter,
  ChevronRight,
  MapPin,
  Phone,
  AlertCircle,
} from 'lucide-react';

const MOCK_ORDERS = [
  {
    id: '1',
    orderNumber: 'ORD-001001',
    status: 'DELIVERED',
    recipient: { name: 'John Doe', phone: '+62812****5678', city: 'Jakarta' },
    createdAt: '2024-07-01',
  },
  {
    id: '2',
    orderNumber: 'ORD-001002',
    status: 'IN_TRANSIT',
    recipient: { name: 'Jane Smith', phone: '+62812****1234', city: 'Bandung' },
    createdAt: '2024-07-02',
  },
  {
    id: '3',
    orderNumber: 'ORD-001003',
    status: 'OUT_FOR_DELIVERY',
    recipient: { name: 'Bob Wilson', phone: '+62812****9876', city: 'Surabaya' },
    createdAt: '2024-07-03',
  },
  {
    id: '4',
    orderNumber: 'ORD-001004',
    status: 'PENDING',
    recipient: { name: 'Alice Johnson', phone: '+62812****5432', city: 'Medan' },
    createdAt: '2024-07-04',
  },
  {
    id: '5',
    orderNumber: 'ORD-001005',
    status: 'FAILED_DELIVERY',
    recipient: { name: 'Charlie Brown', phone: '+62812****8765', city: 'Yogyakarta' },
    createdAt: '2024-07-05',
  },
];

const getStatusBadge = (status: string) => {
  const badges: Record<string, string> = {
    DELIVERED: 'badge-success',
    IN_TRANSIT: 'badge-info',
    OUT_FOR_DELIVERY: 'badge-info',
    PENDING: 'badge-warning',
    FAILED_DELIVERY: 'badge-danger',
  };
  return badges[status] || 'badge-info';
};

const getStatusLabel = (status: string) => {
  const labels: Record<string, string> = {
    DELIVERED: 'Delivered',
    IN_TRANSIT: 'In Transit',
    OUT_FOR_DELIVERY: 'Out for Delivery',
    PENDING: 'Pending',
    FAILED_DELIVERY: 'Failed Delivery',
  };
  return labels[status] || status;
};

export default function OrdersPage() {
  const [search, setSearch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');

  const filteredOrders = MOCK_ORDERS.filter((order) => {
    const matchesSearch =
      order.orderNumber.toLowerCase().includes(search.toLowerCase()) ||
      order.recipient.name.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = !selectedStatus || order.status === selectedStatus;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Orders</h1>
        <p className="text-slate-600">Manage and track all your deliveries</p>
      </div>

      <div className="card mb-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by order number or recipient name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input pl-10 w-full"
            />
          </div>
          <div className="flex gap-2">
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="input"
            >
              <option value="">All Status</option>
              <option value="PENDING">Pending</option>
              <option value="IN_TRANSIT">In Transit</option>
              <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
              <option value="DELIVERED">Delivered</option>
              <option value="FAILED_DELIVERY">Failed Delivery</option>
            </select>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {filteredOrders.map((order) => (
          <div
            key={order.id}
            className="card hover:shadow-md transition-shadow cursor-pointer group"
          >
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <h3 className="font-bold text-lg">{order.orderNumber}</h3>
                  <span className={`badge ${getStatusBadge(order.status)}`}>
                    {getStatusLabel(order.status)}
                  </span>
                </div>
                <p className="text-foreground font-medium mb-3">
                  {order.recipient.name}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm text-slate-600">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4" />
                    <span>{order.recipient.city}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-4 h-4" />
                    <span>{order.recipient.phone}</span>
                  </div>
                </div>
              </div>
              <div className="text-right ml-4">
                <p className="text-sm text-slate-600 mb-4">
                  {new Date(order.createdAt).toLocaleDateString()}
                </p>
                <ChevronRight className="w-6 h-6 text-slate-400 group-hover:translate-x-1 transition-transform" />
              </div>
            </div>
          </div>
        ))}
      </div>

      {filteredOrders.length === 0 && (
        <div className="card text-center py-12">
          <AlertCircle className="w-12 h-12 text-slate-400 mx-auto mb-4" />
          <p className="text-slate-600 mb-2">No orders found</p>
          <p className="text-sm text-slate-500">
            Try adjusting your search filters
          </p>
        </div>
      )}
    </div>
  );
}
