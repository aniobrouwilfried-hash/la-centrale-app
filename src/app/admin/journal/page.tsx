"use client";
import { useEffect, useState } from "react";
import { AdminShell, Table, Td } from "@/components/AdminShell";
import { dateTime } from "@/lib/labels";
import { supabase } from "@/lib/supabase";

type Row = { id: number; at: string; action: string; target: string; detail: string; profiles: { full_name: string } | null };

export default function Journal() {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    supabase().from("audit_log").select("*, profiles(full_name)").order("id", { ascending: false }).limit(500).then(({ data }) => setRows((data as Row[]) ?? []));
  }, []);
  return (
    <AdminShell title="Journal des actions sensibles">
      {() => (
        <Table head={["Date", "Par", "Action", "Cible", "Détail"]}>
          {rows.map((r) => (
            <tr key={r.id}><Td>{dateTime(r.at)}</Td><Td>{r.profiles?.full_name}</Td><Td>{r.action}</Td><Td className="font-mono text-xs">{r.target}</Td><Td>{r.detail}</Td></tr>
          ))}
        </Table>
      )}
    </AdminShell>
  );
}
