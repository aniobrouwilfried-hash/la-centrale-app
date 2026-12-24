"use client";
import { EVENT_LABELS, dateTime } from "@/lib/labels";

export type OrderEvent = { id: number; at: string; actor_label: string; type: string; note: string; profiles?: { full_name: string } | null };

export function Timeline({ events }: { events: OrderEvent[] }) {
  if (!events.length) return null;
  return (
    <ol className="space-y-3 border-l-2 border-brand-light pl-4">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-brand" />
          <p className="text-sm font-semibold">{EVENT_LABELS[e.type] ?? e.type.replaceAll("_", " ")}</p>
          <p className="text-xs text-neutral-500">{dateTime(e.at)} · {e.actor_label}{e.actor_label === "LA CENTRALE" && e.profiles ? ` (${e.profiles.full_name})` : ""}</p>
          {e.note && <p className="text-sm text-neutral-700">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}
