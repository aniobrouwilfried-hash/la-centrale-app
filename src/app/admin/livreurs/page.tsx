"use client";
import { useCallback, useEffect, useState } from "react";
import { AdminShell, Table, Tabs, Td } from "@/components/AdminShell";
import { Alert, Button, Card, Field, Input, Pill } from "@/components/ui";
import { HOME_CHECK_STATUS, HOME_STATUS, LIVREUR_STATUS, dateTime, type LivreurStatus } from "@/lib/labels";
import { docsComplete, docsOf, needsLicense } from "@/components/LivreurDocs";
import { errMsg, publicPhotoUrl, supabase } from "@/lib/supabase";
import type { LivreurRow } from "@/lib/admin";

type F = "en_attente" | "verifie" | "autres" | "tous";
type Home = { lat: number; lng: number; accuracy_m: number | null; declared_at: string; validated_at: string | null; max_spread_m: number | null };
type Check = { id: string; due_at: string; status: string; distance_m: number | null; accuracy_m: number | null; answered_at: string | null };
type DocKey = "id_doc_path" | "id_back_path" | "license_path";
const DOCS: [DocKey, string][] = [["id_doc_path", "CNI recto"], ["id_back_path", "CNI verso"], ["license_path", "Permis"]];

export default function Livreurs() {
  const [filter, setFilter] = useState<F>("en_attente");
  const [rows, setRows] = useState<LivreurRow[]>([]);
  const [sel, setSel] = useState<LivreurRow | null>(null);
  const [urls, setUrls] = useState<Partial<Record<DocKey, string>>>({});
  const [home, setHome] = useState<Home | null>(null);
  const [checks, setChecks] = useState<Check[]>([]);
  const [force, setForce] = useState(false);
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
    setSel(l); setUrls({}); setNote(l.decision_note); setError(""); setForce(false);
    const sb = supabase();
    const [{ data: h }, { data: c }] = await Promise.all([
      sb.from("livreur_homes").select("*").eq("livreur_id", l.id).maybeSingle(),
      sb.from("home_checks").select("id, due_at, status, distance_m, accuracy_m, answered_at").eq("livreur_id", l.id).neq("status", "annule").order("due_at", { ascending: false }).limit(12),
    ]);
    setHome(h as Home | null); setChecks((c as Check[]) ?? []);
  }
  async function restartHome() {
    if (!sel) return;
    setBusy(true); setError("");
    const { error } = await supabase().rpc("staff_restart_home", { p_livreur: sel.id });
    setBusy(false);
    if (error) return setError(errMsg(error));
    await load(); open({ ...sel, home_status: "en_cours" });
  }
  async function showDocs() {
    if (!sel) return;
    const sb = supabase();
    await sb.rpc("staff_log_id_view", { p_livreur: sel.id });
    const out: Partial<Record<DocKey, string>> = {};
    for (const [k] of DOCS) {
      const path = sel[k];
      if (!path) continue;
      const { data, error } = await sb.storage.from("pieces").createSignedUrl(path, 120);
      if (error) return setError(errMsg(error));
      out[k] = data.signedUrl;
    }
    setUrls(out);
  }
  async function decide(status: LivreurStatus) {
    if (!sel) return;
    if (status !== "verifie" && !note.trim()) return setError("Indiquez un motif : il sera visible par le livreur.");
    setBusy(true); setError("");
    const { error } = await supabase().rpc("staff_verify_livreur", { p_livreur: sel.id, p_status: status, p_note: note, p_force: status === "verifie" && force });
    setBusy(false);
    if (error) return setError(errMsg(error));
    setSel(null); load();
  }

  return (
    <AdminShell title="Livreurs" actions={<Tabs value={filter} onChange={setFilter} options={[["en_attente", "À vérifier"], ["verifie", "Vérifiés"], ["autres", "Suspendus / refusés"], ["tous", "Tous"]]} />}>
      {() => (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <Table head={["Livreur", "Badge", "Domicile", "Dossier", "Statut", "Inscrit"]}>
            {rows.map((l) => (
              <tr key={l.id} onClick={() => open(l)} className="cursor-pointer hover:bg-neutral-50">
                <Td><b>{l.profiles?.full_name}</b><div className="text-xs text-neutral-500">{l.profiles?.phone}</div></Td>
                <Td className="font-mono">{l.badge_code}</Td>
                <Td>{l.commune ? `${l.commune} · ${l.quartier}` : "—"}<div className="text-xs text-neutral-500">Zone {l.zone} · {l.vehicle_type} {l.plate}</div></Td>
                <Td>{docsComplete(docsOf(l)) ? "Pièces ✓" : "Pièces ✗"}<div><Pill tone={(HOME_STATUS[l.home_status] ?? HOME_STATUS.a_declarer).tone}>{(HOME_STATUS[l.home_status] ?? HOME_STATUS.a_declarer).label}</Pill></div></Td>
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
              <div className="space-y-2 rounded-xl bg-neutral-50 p-3 text-sm">
                <p className="font-semibold">Pièces</p>
                <p>{sel.id_doc_path ? "✅" : "❌"} CNI recto · {sel.id_back_path ? "✅" : "❌"} CNI verso · {sel.license_path ? "✅" : needsLicense(sel.vehicle_type) ? "❌" : "—"} Permis{needsLicense(sel.vehicle_type) ? "" : " (non exigé)"}</p>
                {Object.keys(urls).length > 0 ? DOCS.filter(([k]) => urls[k]).map(([k, label]) => (
                  <figure key={k}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={urls[k]} alt={label} className="w-full rounded-lg ring-1 ring-black/10" />
                    <figcaption className="text-xs text-neutral-500">{label}</figcaption>
                  </figure>
                )) : (sel.id_doc_path || sel.id_back_path || sel.license_path) && (
                  <Button variant="secondary" className="w-full" onClick={showDocs}>Voir les pièces (consultation journalisée)</Button>
                )}
              </div>
              <div className="space-y-2 rounded-xl bg-neutral-50 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">Domicile</p>
                  <Pill tone={(HOME_STATUS[sel.home_status] ?? HOME_STATUS.a_declarer).tone}>{(HOME_STATUS[sel.home_status] ?? HOME_STATUS.a_declarer).label}</Pill>
                </div>
                {home ? (
                  <>
                    <p>{sel.commune} · {sel.quartier} · déclaré le {dateTime(home.declared_at)} (± {home.accuracy_m ?? "?"} m)</p>
                    <a className="text-brand underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${home.lat}&mlon=${home.lng}#map=18/${home.lat}/${home.lng}`}>Voir sur la carte</a>
                    {home.max_spread_m != null && <p>Écart maximal entre les positions : {home.max_spread_m} m (limite 100 m)</p>}
                    {checks.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2">
                        <span>{dateTime(c.due_at)}{c.distance_m != null ? ` · ${c.distance_m} m (± ${c.accuracy_m ?? "?"} m)` : ""}</span>
                        <Pill tone={HOME_CHECK_STATUS[c.status].tone}>{HOME_CHECK_STATUS[c.status].label}</Pill>
                      </div>
                    ))}
                    {(sel.home_status === "a_revoir" || sel.home_status === "en_cours") && (
                      <Button variant="secondary" busy={busy} className="w-full" onClick={restartHome}>Relancer 3 nouveaux contrôles</Button>
                    )}
                  </>
                ) : <p className="text-neutral-600">Pas encore déclaré.</p>}
              </div>
              <Field label="Motif / note (visible par le livreur)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              {(!docsComplete(docsOf(sel)) || sel.home_status !== "valide") && (
                <label className="flex items-start gap-2 text-xs text-neutral-700">
                  <input type="checkbox" className="mt-0.5 h-4 w-4" checked={force} onChange={(e) => setForce(e.target.checked)} />
                  <span>Valider par dérogation malgré un dossier incomplet (motif obligatoire, enregistré dans le journal).</span>
                </label>
              )}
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
