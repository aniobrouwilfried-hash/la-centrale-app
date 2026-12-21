"use client";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Tabs, Td } from "@/components/AdminShell";
import { Alert, Button, Card, Field, Input, Pill } from "@/components/ui";
import { LIVREUR_STATUS, dateTime, type LivreurStatus } from "@/lib/labels";
import { errMsg, publicPhotoUrl, supabase } from "@/lib/supabase";
import type { LivreurRow } from "@/lib/admin";

type F = "en_attente" | "verifie" | "autres" | "tous";

export default function Livreurs() {
  const [filter, setFilter] = useState<F>("en_attente");
  const [rows, setRows] = useState<LivreurRow[]>([]);
  const [sel, setSel] = useState<LivreurRow | null>(null);
  const [idUrl, setIdUrl] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    let q = supabase().from("livreurs").select("*, profiles!livreurs_id_fkey(full_name, phone)").order("created_at", { ascending: false });
    if (filter === "en_attente") q = q.in("status", ["en_attente", "complement"]);
    if (filter === "verifie") q = q.eq("status", "verifie");
    if (filter === "autres") q = q.in("status", ["suspendu", "refuse"]);
    const { data } = await q;
    setRows((data as LivreurRow[]) ?? []);
  }, [filter]);
  useEffect(() => { load(); }, [load]);

  async function open(l: LivreurRow) {
    setSel(l); setIdUrl(""); setNote(l.decision_note); setError("");
  }
  async function showId() {
    if (!sel?.id_doc_path) return;
    const sb = supabase();
    await sb.rpc("staff_log_id_view", { p_livreur: sel.id });
    const { data, error } = await sb.storage.from("pieces").createSignedUrl(sel.id_doc_path, 120);
    if (error) return setError(errMsg(error));
    setIdUrl(data.signedUrl);
  }
  async function decide(status: LivreurStatus) {
    if (!sel) return;
    if (status !== "verifie" && !note.trim()) return setError("Indiquez un motif : il sera visible par le livreur.");
    setBusy(true); setError("");
    const { error } = await supabase().rpc("staff_verify_livreur", { p_livreur: sel.id, p_status: status, p_note: note });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setSel(null); load();
  }

  return (
    <AdminShell title="Livreurs" actions={<Tabs value={filter} onChange={setFilter} options={[["en_attente", "À vérifier"], ["verifie", "Vérifiés"], ["autres", "Suspendus / refusés"], ["tous", "Tous"]]} />}>
      {() => (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <Table head={["Livreur", "Badge", "Zone", "Documents", "Statut", "Inscrit"]}>
            {rows.map((l) => (
              <tr key={l.id} onClick={() => open(l)} className="cursor-pointer hover:bg-neutral-50">
                <Td><b>{l.profiles?.full_name}</b><div className="text-xs text-neutral-500">{l.profiles?.phone}</div></Td>
                <Td className="font-mono">{l.badge_code}</Td>
                <Td>{l.zone}<div className="text-xs text-neutral-500">{l.vehicle_type} {l.plate}</div></Td>
                <Td>{l.photo_path ? "Photo ✓" : "Photo ✗"} · {l.id_doc_path ? "Pièce ✓" : "Pièce ✗"}</Td>
                <Td><Pill tone={LIVREUR_STATUS[l.status as LivreurStatus].tone}>{LIVREUR_STATUS[l.status as LivreurStatus].label}</Pill>{l.status === "verifie" && l.available && <div className="text-xs text-brand">en service</div>}</Td>
                <Td>{dateTime(l.created_at)}</Td>
              </tr>
            ))}
          </Table>
          {sel && (
            <Card className="space-y-3 self-start">
              <div className="flex gap-3">
                {sel.photo_path
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={publicPhotoUrl(sel.photo_path)!} alt="Photo" className="h-28 w-24 rounded-lg object-cover" />
                  : <div className="flex h-28 w-24 items-center justify-center rounded-lg bg-neutral-100 text-xs">Sans photo</div>}
                <div className="text-sm">
                  <p className="text-base font-bold">{sel.profiles?.full_name}</p>
                  <p>{sel.profiles?.phone}</p>
                  <p className="font-mono">{sel.badge_code}</p>
                  <p>{sel.zone} · {sel.vehicle_type} {sel.plate}</p>
                  <p className="text-neutral-500">Urgence : {sel.emergency_contact}</p>
                </div>
              </div>
              {sel.id_doc_path ? (idUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={idUrl} alt="Pièce d'identité" className="w-full rounded-lg ring-1 ring-black/10" />
                : <Button variant="secondary" className="w-full" onClick={showId}>Voir la pièce d&apos;identité (consultation journalisée)</Button>
              ) : <Alert tone="info">Pièce d&apos;identité non envoyée.</Alert>}
              <p className="text-xs text-neutral-500">Contrôlez : la photo correspond à la pièce, la pièce est lisible et valide, le nom correspond, le contact d&apos;urgence est joignable.</p>
              <Field label="Motif / note (visible par le livreur)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <Alert>{error}</Alert>
              <div className="grid grid-cols-2 gap-2">
                <Button busy={busy} onClick={() => decide("verifie")}>Valider</Button>
                <Button variant="secondary" busy={busy} onClick={() => decide("complement")}>Demander un complément</Button>
                <Button variant="danger" busy={busy} onClick={() => decide("suspendu")}>Suspendre</Button>
                <Button variant="danger" busy={busy} onClick={() => decide("refuse")}>Refuser</Button>
              </div>
            </Card>
          )}
        </div>
      )}
    </AdminShell>
  );
}
