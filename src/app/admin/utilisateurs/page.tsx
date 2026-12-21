"use client";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Td } from "@/components/AdminShell";
import { Alert, Button, Input, Select } from "@/components/ui";
import { dateTime } from "@/lib/labels";
import { errMsg, supabase } from "@/lib/supabase";
import type { Profile, Role } from "@/lib/session";

const ROLES: [Role, string][] = [["admin", "Administrateur"], ["dispatch", "Dispatch / coordinateur"], ["support", "Support"], ["finance", "Finance"], ["vendeur", "Commerçant"], ["livreur", "Livreur"]];

export default function Utilisateurs() {
  const [rows, setRows] = useState<(Profile & { created_at: string })[]>([]);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Record<string, Role>>({});
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data } = await supabase().from("profiles").select("*").order("created_at", { ascending: false }).limit(1000);
    setRows((data as (Profile & { created_at: string })[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(p: Profile, active: boolean) {
    setError("");
    const { error } = await supabase().rpc("staff_set_role", { p_user: p.id, p_role: edit[p.id] ?? p.role, p_active: active });
    if (error) return setError(errMsg(error));
    load();
  }

  const shown = rows.filter((r) => !q || `${r.full_name} ${r.phone}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <AdminShell title="Utilisateurs" actions={<Input placeholder="Rechercher nom ou téléphone" value={q} onChange={(e) => setQ(e.target.value)} className="w-72 py-2" />}>
      {() => (
        <>
          <Alert tone="info">Pour donner un accès au back-office : la personne s&apos;inscrit comme commerçant ou livreur, puis vous changez son rôle ici. Un changement de rôle ne déplace pas les données déjà créées.</Alert>
          <Alert>{error}</Alert>
          <Table head={["Nom", "Téléphone", "Inscrit", "Rôle", "Actif", ""]}>
            {shown.map((p) => (
              <tr key={p.id}>
                <Td><b>{p.full_name}</b></Td>
                <Td>{p.phone}</Td>
                <Td>{dateTime(p.created_at)}</Td>
                <Td><Select className="py-1.5" value={edit[p.id] ?? p.role} onChange={(e) => setEdit({ ...edit, [p.id]: e.target.value as Role })}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Td>
                <Td>{p.active ? "Oui" : "Non"}</Td>
                <Td className="space-x-1 whitespace-nowrap">
                  <Button className="min-h-0 py-1.5 text-sm" onClick={() => save(p, p.active)}>Enregistrer</Button>
                  <Button variant="danger" className="min-h-0 py-1.5 text-sm" onClick={() => save(p, !p.active)}>{p.active ? "Désactiver" : "Réactiver"}</Button>
                </Td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </AdminShell>
  );
}
