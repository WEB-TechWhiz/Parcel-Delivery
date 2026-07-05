'use client';

import { useState, FormEvent } from 'react';
import {
  Search,
  MapPin,
  Clock,
  Package,
  AlertCircle,
  CheckCircle,
} from 'lucide-react';

interface TrackingEvent {
  timestamp: string;
  event: string;
  location: string;
  status: string;
}

interface TrackingData {
  orderNumber: string;
  status: string;
  currentLocation: string;
  estimatedDelivery: string;
  events: TrackingEvent[];
}

const MOCK_TRACKING: Record<string, TrackingData> = {
  'ORD-001001': {
    orderNumber: 'ORD-001001',
    status: 'DELIVERED',
    currentLocation: 'Jakarta',
    estimatedDelivery: 'Delivered on 2024-07-05',
    events: [
      {
        timestamp: '2024-07-05 14:30',
        event: 'Delivered',
        location: 'Jakarta',
        status: 'DELIVERED',
      },
      {
        timestamp: '2024-07-05 10:15',
        event: 'Out for Delivery',
        location: 'Jakarta',
        status: 'OUT_FOR_DELIVERY',
      },
      {
        timestamp: '2024-07-04 18:45',
        event: 'Arrived at Warehouse',
        location: 'Jakarta Distribution Center',
        status: 'ARRIVED_WAREHOUSE',
      },
      {
        timestamp: '2024-07-03 09:20',
        event: 'In Transit',
        location: 'Bandung',
        status: 'IN_TRANSIT',
      },
      {
        timestamp: '2024-07-02 16:00',
        event: 'Picked Up',
        location: 'Bandung',
        status: 'PICKED_UP',
      },
    ],
  },
  'ORD-001002': {
    orderNumber: 'ORD-001002',
    status: 'IN_TRANSIT',
    currentLocation: 'Surabaya',
    estimatedDelivery: 'Est. 2024-07-07',
    events: [
      {
        timestamp: '2024-07-05 11:00',
        event: 'In Transit',
        location: 'Surabaya',
        status: 'IN_TRANSIT',
      },
      {
        timestamp: '2024-07-04 14:30',
        event: 'Departed Warehouse',
        location: 'Bandung Distribution Center',
        status: 'DISPATCHED',
      },
      {
        timestamp: '2024-07-03 10:00',
        event: 'Sorted',
        location: 'Bandung Distribution Center',
        status: 'SORTED',
      },
      {
        timestamp: '2024-07-02 17:45',
        event: 'Picked Up',
        location: 'Bandung',
        status: 'PICKED_UP',
      },
    ],
  },
  'ORD-001003': {
    orderNumber: 'ORD-001003',
    status: 'OUT_FOR_DELIVERY',
    currentLocation: 'Yogyakarta',
    estimatedDelivery: 'Est. today',
    events: [
      {
        timestamp: '2024-07-05 08:30',
        event: 'Out for Delivery',
        location: 'Yogyakarta',
        status: 'OUT_FOR_DELIVERY',
      },
      {
        timestamp: '2024-07-04 19:00',
        event: 'Arrived at Warehouse',
        location: 'Yogyakarta Distribution Center',
        status: 'ARRIVED_WAREHOUSE',
      },
      {
        timestamp: '2024-07-03 12:15',
        event: 'In Transit',
        location: 'Surabaya',
        status: 'IN_TRANSIT',
      },
    ],
  },
};

export default function TrackingPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<TrackingData | null>(null);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const tracking = MOCK_TRACKING[searchQuery.toUpperCase()];
    if (tracking) {
      setSelectedOrder(tracking);
    } else {
      setSelectedOrder(null);
    }
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      DELIVERED: 'text-green-600',
      OUT_FOR_DELIVERY: 'text-blue-600',
      IN_TRANSIT: 'text-blue-600',
      ARRIVED_WAREHOUSE: 'text-indigo-600',
      PICKED_UP: 'text-amber-600',
      SORTED: 'text-slate-600',
      DISPATCHED: 'text-blue-600',
    };
    return colors[status] || 'text-slate-600';
  };

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Track Delivery</h1>
        <p className="text-slate-600">
          Monitor your order status in real-time
        </p>
      </div>

      <div className="card mb-8">
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              type="text"
              placeholder="Enter order number (e.g., ORD-001001)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input pl-10 w-full"
            />
          </div>
          <button type="submit" className="btn-primary">
            Track
          </button>
        </form>
      </div>

      {selectedOrder ? (
        <div className="space-y-6">
          <div className="card">
            <div className="flex items-start justify-between mb-6">
              <div>
                <h2 className="text-2xl font-bold mb-2">
                  {selectedOrder.orderNumber}
                </h2>
                <p className="text-slate-600 flex items-center gap-2">
                  <MapPin className="w-4 h-4" />
                  {selectedOrder.currentLocation}
                </p>
              </div>
              <div className="text-right">
                <span
                  className={`badge ${
                    selectedOrder.status === 'DELIVERED'
                      ? 'badge-success'
                      : selectedOrder.status === 'OUT_FOR_DELIVERY'
                      ? 'badge-info'
                      : 'badge-warning'
                  }`}
                >
                  {selectedOrder.status.replace(/_/g, ' ')}
                </span>
                <p className="text-sm text-slate-600 mt-3">
                  {selectedOrder.estimatedDelivery}
                </p>
              </div>
            </div>

            <div className="relative">
              <div className="space-y-8 relative">
                {selectedOrder.events.map((event, index) => (
                  <div key={index} className="flex gap-4 relative">
                    <div className="flex flex-col items-center">
                      <div
                        className={`w-4 h-4 rounded-full border-2 ${
                          index === 0
                            ? 'bg-green-500 border-green-500'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                      {index < selectedOrder.events.length - 1 && (
                        <div className="w-0.5 h-20 bg-slate-200 mt-2" />
                      )}
                    </div>

                    <div className="pb-4">
                      <p className="font-semibold text-lg">
                        {event.event}
                      </p>
                      <p className={`text-sm font-medium ${getStatusColor(event.status)}`}>
                        {event.status.replace(/_/g, ' ')}
                      </p>
                      <p className="text-sm text-slate-600 mt-1">
                        {event.location}
                      </p>
                      <p className="text-xs text-slate-500 mt-2 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {event.timestamp}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : searchQuery ? (
        <div className="card text-center py-12">
          <AlertCircle className="w-12 h-12 text-slate-400 mx-auto mb-4" />
          <p className="text-slate-600 mb-2">Order not found</p>
          <p className="text-sm text-slate-500">
            Please check the order number and try again
          </p>
        </div>
      ) : (
        <div className="card text-center py-12">
          <Package className="w-12 h-12 text-slate-400 mx-auto mb-4" />
          <p className="text-slate-600 mb-2">Enter an order number to track</p>
          <p className="text-sm text-slate-500">
            Available orders: ORD-001001, ORD-001002, ORD-001003
          </p>
        </div>
      )}
    </div>
  );
}
