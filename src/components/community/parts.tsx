"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/ui";
import { avatarUrl, displayName, initials, type Member } from "@/lib/community";
import { supabase } from "@/lib/supabase";

export function Avatar({ m, size = 40 }: { m: Pick<Member, "name" | "photo" | "staff">; size?: number }) {
  if (m.staff) return <LogoMark size={size} className="shrink-0 rounded-full" />;
  const url = avatarUrl(m);
  const style = { width: size, height: size, fontSize: size * 0.38 };
  return url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={url} alt="" style={style} className="shrink-0 rounded-full object-cover ring-2 ring-white" />
    : <span style={style} className="flex shrink-0 items-center justify-center rounded-full bg-brand font-bold text-white ring-2 ring-white">{initials(m.name)}</span>;
}

export function MemberName({ m, link = true }: { m: Member; link?: boolean }) {
  const name = <span className="font-semibold">{displayName(m)}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {link && !m.staff ? <Link href={`/livreur/communaute/profil/${m.id}`} className="hover:underline">{name}</Link> : name}
      {m.staff && <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Officiel</span>}
    </span>
  );
}

/** Navigation de la communauté, avec la pastille des messages non lus. */
export function CommunityNav() {
  const path = usePathname();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const get = () => supabase().rpc("community_badges").then(({ data }) => setUnread((data as { unread_dm?: number } | null)?.unread_dm ?? 0));
    get();
    const t = setInterval(get, 30000);
    return () => clearInterval(t);
  }, [path]);
  const tabs: [string, string, string][] = [
    ["/livreur/communaute", "🏠", "Fil"],
    ["/livreur/communaute/membres", "👥", "Membres"],
    ["/livreur/messages", "✉️", "Messages"],
    ["/livreur/communaute/profil/moi", "🙂", "Mon profil"],
  ];
  return (
    <nav className="sticky bottom-0 z-20 mt-4 grid grid-cols-4 border-t border-black/10 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      {tabs.map(([href, icon, label]) => {
        const active = href === "/livreur/communaute" ? path === href : path.startsWith(href);
        return (
          <Link key={href} href={href} className={`relative flex flex-col items-center py-2 text-xs ${active ? "font-bold text-brand" : "text-neutral-600"}`}>
            <span className="text-lg leading-5">{icon}</span>{label}
            {label === "Messages" && unread > 0 && <span className="absolute right-[calc(50%-22px)] top-1 rounded-full bg-accent px-1.5 text-[10px] font-bold text-white">{unread}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
