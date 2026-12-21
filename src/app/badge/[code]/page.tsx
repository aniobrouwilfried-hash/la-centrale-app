"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCard } from "@/components/BadgeCard";
import { Alert, Loading, Logo } from "@/components/ui";
import { publicPhotoUrl, supabase } from "@/lib/supabase";
import type { LivreurStatus } from "@/lib/labels";

type Badge = { badge_code: string; first_name: string; photo_path: string | null; status: LivreurStatus; zone: string; vehicle_type: string; verified_at: string | null };

export default function VerifierBadge() {
  const { code } = useParams<{ code: string }>();
  const [badge, setBadge] = useState<Badge | null | undefined>(undefined);
  useEffect(() => {
    supabase().rpc("public_badge", { p_code: decodeURIComponent(code) }).then(({ data }) => setBadge(((data as Badge[]) ?? [])[0] ?? null));
  }, [code]);

  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-5 px-5 py-8">
      <div className="text-center"><Link href="/"><Logo /></Link><p className="mt-1 text-sm text-neutral-600">Vérification d&apos;un livreur</p></div>
      {badge === undefined ? <Loading /> : badge === null ? (
        <Alert>Badge inconnu : {decodeURIComponent(code)}. Ne remettez pas de colis et signalez-le à LA CENTRALE.</Alert>
      ) : (
        <>
          {badge.status === "verifie"
            ? <Alert tone="good">Ce livreur est vérifié et actif dans le réseau LA CENTRALE.</Alert>
            : <Alert>Ce livreur n&apos;est pas autorisé à effectuer des missions actuellement. Ne remettez pas de colis.</Alert>}
          <BadgeCard code={badge.badge_code} name={badge.first_name} photoUrl={publicPhotoUrl(badge.photo_path)} status={badge.status}
            zone={badge.zone} vehicle={badge.vehicle_type} verifiedAt={badge.verified_at} showQr={false} />
          <p className="text-center text-sm text-neutral-600">Comparez la photo avec la personne en face de vous.</p>
        </>
      )}
    </main>
  );
}
