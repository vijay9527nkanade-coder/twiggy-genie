"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, PackageCheck, RefreshCw, Truck, Utensils, XCircle } from "lucide-react";
import type { OrderView } from "@/lib/types";

const STEPS = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "ACCEPTED", label: "Accepted", icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing", icon: Utensils },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Truck },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck },
] as const;

export function OrderTracker({
  orders,
  onRefresh,
  onCancel,
}: {
  orders: OrderView[];
  onRefresh: () => void;
  onCancel: (orderId: string) => Promise<void>;
}) {
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const hasActiveOrder = orders.some(
    (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
  );

  useEffect(() => {
    if (!hasActiveOrder) return;
    const timer = setInterval(onRefresh, 5000);
    return () => clearInterval(timer);
  }, [hasActiveOrder, onRefresh]);

  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center px-6">
        <PackageCheck className="w-12 h-12 text-[#d6cfc5] mb-3" />
        <p className="font-semibold text-[#1c1917]">No orders yet</p>
        <p className="text-sm text-[#6b6257] mt-1">
          Order with Genie or explore restaurants to track live status here.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-[#1c1917]">Live Order Tracking</h2>
          <p className="text-xs text-[#6b6257]">
            Simulated status updates every few seconds while orders are active.
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#e7e2da] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#faf8f5] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {orders.map((order) => {
        const activeIdx = STEPS.findIndex((s) => s.key === order.status);
        const isCancelled = order.status === "CANCELLED";

        return (
          <div
            key={order.id}
            className="rounded-2xl bg-white border border-[#e7e2da] p-5 shadow-xs space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#1c1917]">{order.restaurant_name}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      isCancelled
                        ? "bg-red-50 text-red-700 border border-red-200"
                        : order.status === "DELIVERED"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-orange-50 text-[#c2410c] border border-orange-200"
                    }`}
                  >
                    {order.status.replace(/_/g, " ")}
                  </span>
                </div>
                <p className="text-xs text-[#6b6257] mt-0.5 font-mono">
                  {order.order_number} · ₹{order.total} · ETA {order.eta_minutes} min
                </p>
              </div>
              {order.can_cancel && (
                <button
                  disabled={cancellingId === order.id}
                  onClick={async () => {
                    setCancellingId(order.id);
                    try {
                      await onCancel(order.id);
                    } finally {
                      setCancellingId(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  {cancellingId === order.id ? "Cancelling..." : "Cancel"}
                </button>
              )}
            </div>

            {!isCancelled && (
              <div className="grid grid-cols-5 gap-1.5 pt-1">
                {STEPS.map((step, idx) => {
                  const Icon = step.icon;
                  const done = idx <= activeIdx;
                  return (
                    <div key={step.key} className="flex flex-col items-center text-center gap-1">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center border transition ${
                          done
                            ? "bg-[#e85d04] border-[#e85d04] text-white"
                            : "bg-[#faf8f5] border-[#e7e2da] text-[#a8a29e]"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span
                        className={`text-[10px] font-semibold ${
                          done ? "text-[#1c1917]" : "text-[#a8a29e]"
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="border-t border-[#f3efe9] pt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#57534e]">
              {order.items.map((item) => (
                <span key={item.dish_id}>
                  {item.quantity}× {item.name} (₹{item.line_total})
                </span>
              ))}
            </div>

            <div className="text-[11px] text-[#78716c]">
              Deliver to: {order.delivery_address}
            </div>
          </div>
        );
      })}
    </div>
  );
}
