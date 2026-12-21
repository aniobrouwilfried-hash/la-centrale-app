"use client";
import { useEffect, useState } from "react";
import { BadgeCard } from "@/components/BadgeCard";
import { Loading, Page, TopBar } from "@/components/ui";
import { publicPhotoUrl, supabase } from "@/lib/supabase";
import { useProfile } from "@/lib/session";
import type { Livreur } from "@/lib/types";

export default function MonBadge() {
  const { profile } = useProfile(["livreur"]);
  const [me, setMe] = useState<Livreur | null>(null);
  useEffect(() => {
    if (profile) supabase().from("livreurs").select("*").eq("id", profile.id).single().then(({ data }) => setMe(data as Livreur));
  }, [profile]);
  return (
    <>
      <TopBar back="/livreur" title="Mon badge" />
      <Page>
        {!me || !profile ? <Loading /> : (
          <BadgeCard code={me.badge_code} name={profile.full_name} photoUrl={publicPhotoUrl(me.photo_path)} status={me.status}
            zone={me.zone} vehicle={me.vehicle_type} verifiedAt={me.verified_at} />
        )}
      </Page>
    </>
  );
}
