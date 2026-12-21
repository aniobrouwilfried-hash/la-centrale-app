import { Pill } from "@/components/ui";
import { ORDER_STATUS, type OrderStatus } from "@/lib/labels";

export function OrderStatusPill({ status }: { status: OrderStatus }) {
  const s = ORDER_STATUS[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}
