"use client";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Td } from "@/components/AdminShell";
import { Alert, Button, Pill } from "@/components/ui";
import { dateTime } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import type { Vendeur } from "@/lib/types";

type Row = Vendeur & { profiles: { full_name: string; phone: string } | null };

export default function Vendeurs() {
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const sb = supabase();
    const [{ data }, { data: o }] = await Promise.all([
      sb.from("vendeurs").select("*, profiles(full_name, phone)").order("validated").order("created_at", { ascending: false }),
      sb.from("orders").select("vendeur_id").gte("created_at", new Date(Date.now() - 7 * 864e5).toISOString()),
    ]);
    setRows((data as Row[]) ?? []);
    const c: Record<string, number> = {};
    for (const r of (o as { vendeur_id: string }[]) ?? []) c[r.vendeur_id] = (c[r.vendeur_id] ?? 0) + 1;
    setCounts(c);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(v: Row) {
    setError("");
    const { error } = await supabase().rpc("staff_validate_vendeur", { p_vendeur: v.id, p_validated: !v.validated });
    if (error) return setError(errMsg(error));
    load();
  }

  return (
    <AdminShell title="Commerçants">
      {() => (
        <>
          <Alert>{error}</Alert>
          <Table head={["Commerce", "Contact", "Collecte", "Commandes 7 j", "Statut", ""]}>
            {rows.map((v) => (
              <tr key={v.id}>
                <Td><b>{v.business_name}</b><div className="text-xs text-neutral-500">inscrit {dateTime(v.created_at)}</div></Td>
                <Td>{v.profiles?.full_name}<div className="text-xs">{v.profiles?.phone}</div></Td>
                <Td>{v.pickup_address}<div className="text-xs text-neutral-500">{v.pickup_landmark} · {v.zone}</div></Td>
                <Td>{counts[v.id] ?? 0}</Td>
                <Td>{v.validated ? <Pill tone="good">Actif</Pill> : <Pill tone="warn">À valider</Pill>}</Td>
                <Td><Button variant={v.validated ? "danger" : "primary"} className="min-h-0 py-2 text-sm" onClick={() => toggle(v)}>{v.validated ? "Suspendre" : "Valider"}</Button></Td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </AdminShell>
  );
}
