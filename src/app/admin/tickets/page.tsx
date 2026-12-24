"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Tabs, Td } from "@/components/AdminShell";
import { Alert, Button, Card, Field, Pill, Select, Textarea } from "@/components/ui";
import { dateTime } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import { usePolling } from "@/lib/session";
import type { Ticket } from "@/lib/types";

type Row = Ticket & { orders: { ref: string } | null; opener: { full_name: string } | null };
/** Back-office seulement : le nom de l'agent est précisé quand le ticket a été ouvert par l'équipe. */
const openerName = (t: Row) => (t.opened_by_label === "LA CENTRALE" && t.opener ? `LA CENTRALE (${t.opener.full_name})` : t.opened_by_label);
const PRIO_TONE = { P1: "bad", P2: "warn", P3: "info", P4: "neutral" } as const;

export default function Tickets() {
  const [filter, setFilter] = useState<"ouverts" | "resolus">("ouverts");
  const [rows, setRows] = useState<Row[]>([]);
  const [sel, setSel] = useState<Row | null>(null);
  const [form, setForm] = useState({ status: "en_cours", priority: "P3", resolution: "" });
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    let q = supabase().from("tickets").select("*, orders(ref), opener:profiles!tickets_opened_by_fkey(full_name)").order("priority").order("created_at").limit(300);
    q = filter === "ouverts" ? q.neq("status", "resolu") : q.eq("status", "resolu");
    const { data } = await q;
    setRows((data as Row[]) ?? []);
  }, [filter]);
  useEffect(() => { load(); }, [load]);
  usePolling(load, 30000);

  async function save() {
    if (!sel) return;
    setError("");
    const { error } = await supabase().rpc("staff_update_ticket", { p_ticket: sel.id, p_status: form.status, p_priority: form.priority, p_resolution: form.resolution });
    if (error) return setError(errMsg(error));
    setSel(null); load();
  }

  return (
    <AdminShell title="Support" actions={<Tabs value={filter} onChange={setFilter} options={[["ouverts", "Ouverts"], ["resolus", "Résolus"]]} />}>
      {() => (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <Table head={["Priorité", "Ouvert", "Par", "Commande", "Description", "Statut"]}>
            {rows.map((t) => (
              <tr key={t.id} onClick={() => { setSel(t); setForm({ status: t.status === "ouvert" ? "en_cours" : t.status, priority: t.priority, resolution: t.resolution }); }} className="cursor-pointer hover:bg-neutral-50">
                <Td><Pill tone={PRIO_TONE[t.priority]}>{t.priority}</Pill></Td>
                <Td>{dateTime(t.created_at)}</Td>
                <Td>{openerName(t)}</Td>
                <Td>{t.order_id ? <Link className="text-brand underline" href={`/admin/commandes/${t.order_id}`} onClick={(e) => e.stopPropagation()}>{t.orders?.ref}</Link> : "—"}</Td>
                <Td className="max-w-md">{t.description}</Td>
                <Td>{t.status}</Td>
              </tr>
            ))}
          </Table>
          {sel && (
            <Card className="space-y-3 self-start">
              <p className="font-semibold">Ticket de {openerName(sel)}</p>
              <p className="text-sm">{sel.description}</p>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Statut"><Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="ouvert">Ouvert</option><option value="en_cours">En cours</option><option value="resolu">Résolu</option></Select></Field>
                <Field label="Priorité"><Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{["P1", "P2", "P3", "P4"].map((p) => <option key={p}>{p}</option>)}</Select></Field>
              </div>
              <Field label="Réponse / résolution (visible par le demandeur)"><Textarea rows={3} value={form.resolution} onChange={(e) => setForm({ ...form, resolution: e.target.value })} /></Field>
              <Alert>{error}</Alert>
              <Button className="w-full" onClick={save}>Enregistrer</Button>
            </Card>
          )}
        </div>
      )}
    </AdminShell>
  );
}
