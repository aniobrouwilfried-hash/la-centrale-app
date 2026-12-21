"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Pill } from "@/components/ui";
import { LIVREUR_STATUS, type LivreurStatus } from "@/lib/labels";

/** Badge professionnel numérique : photo, prénom, numéro, statut, QR de vérification. */
export function BadgeCard({ code, name, photoUrl, status, zone, vehicle, verifiedAt, showQr = true }: {
  code: string; name: string; photoUrl: string | null; status: LivreurStatus; zone: string; vehicle: string; verifiedAt: string | null; showQr?: boolean;
}) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!showQr) return;
    const url = `${window.location.origin}/badge/${code}`;
    QRCode.toDataURL(url, { margin: 1, width: 320, color: { dark: "#0b5d3b", light: "#ffffff" } }).then(setQr);
  }, [code, showQr]);
  const st = LIVREUR_STATUS[status];
  const ok = status === "verifie";
  return (
    <div className="overflow-hidden rounded-3xl bg-white shadow-md ring-1 ring-black/5">
      <div className="flex items-center justify-between bg-brand px-5 py-3 text-white">
        <span className="font-extrabold tracking-tight">LA <span className="text-accent">CENTRALE</span></span>
        <span className="text-xs uppercase tracking-wider opacity-90">Livreur</span>
      </div>
      <div className="flex gap-4 p-5">
        <div className="h-28 w-24 shrink-0 overflow-hidden rounded-xl bg-neutral-100">
          {photoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={photoUrl} alt={`Photo de ${name}`} className="h-full w-full object-cover" />
            : <div className="flex h-full items-center justify-center text-xs text-neutral-400">Sans photo</div>}
        </div>
        <div className="min-w-0 space-y-1">
          <p className="text-xl font-bold">{name}</p>
          <p className="font-mono text-sm">{code}</p>
          <p className="text-sm text-neutral-600">{zone} · {vehicle}</p>
          <Pill tone={st.tone}>{st.label}</Pill>
          {ok && verifiedAt && <p className="text-xs text-neutral-500">Vérifié le {new Date(verifiedAt).toLocaleDateString("fr-FR")}</p>}
        </div>
      </div>
      {showQr && qr && (
        <div className="border-t border-neutral-100 p-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={`QR de vérification du badge ${code}`} className="mx-auto h-52 w-52" />
          <p className="mt-2 text-xs text-neutral-500">Scannez pour vérifier ce livreur</p>
        </div>
      )}
      <p className="border-t border-neutral-100 px-5 py-3 text-xs text-neutral-500">
        Ce badge atteste du niveau de contrôle réalisé par LA CENTRALE. Il ne garantit pas le comportement du livreur.
      </p>
    </div>
  );
}
