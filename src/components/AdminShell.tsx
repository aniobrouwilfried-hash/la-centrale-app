"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { Loading, Logo } from "@/components/ui";
import { STAFF_ROLES, useProfile, type Profile, type Role } from "@/lib/session";

const NAV: { href: string; label: string; roles?: Role[] }[] = [
  { href: "/admin", label: "Tableau de bord" },
  { href: "/admin/commandes", label: "Commandes" },
  { href: "/admin/livreurs", label: "Livreurs" },
  { href: "/admin/vendeurs", label: "Commerçants" },
  { href: "/admin/tickets", label: "Support" },
  { href: "/admin/finance", label: "Finance" },
  { href: "/admin/forum", label: "Communauté" },
  { href: "/admin/utilisateurs", label: "Utilisateurs", roles: ["admin"] },
  { href: "/admin/reglages", label: "Réglages", roles: ["admin"] },
  { href: "/admin/journal", label: "Journal", roles: ["admin"] },
];

export function AdminShell({ title, children, actions }: { title: string; children: (p: Profile) => ReactNode; actions?: ReactNode }) {
  const { profile, signOut } = useProfile(STAFF_ROLES);
  const path = usePathname();
  // Tâche de fond de l'affectation (délais de réponse, mode automatique) tant qu'un écran d'équipe est ouvert.
  useEffect(() => {
    if (!profile) return;
    const tick = () => { supabase().rpc("dispatch_tick").then(() => {}); };
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, [profile]);
  if (!profile) return <Loading />;
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-black/5 bg-white md:w-56 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-4 py-4 md:block">
          <Logo small />
          <p className="text-xs text-neutral-500 md:mt-1">Back-office · {profile.role}</p>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible">
          {NAV.filter((n) => !n.roles || n.roles.includes(profile.role)).map((n) => {
            const active = n.href === "/admin" ? path === "/admin" : path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${active ? "bg-brand text-white" : "text-neutral-700 hover:bg-neutral-100"}`}>
                {n.label}
              </Link>
            );
          })}
          <button onClick={signOut} className="whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-neutral-500 hover:bg-neutral-100">Déconnexion</button>
        </nav>
      </aside>
      <main className="flex-1 space-y-4 p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{title}</h1>
          {actions}
        </div>
        {children(profile)}
      </main>
    </div>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
      <table className="w-full text-left text-sm">
        <thead className="bg-neutral-50 text-xs uppercase text-neutral-500">
          <tr>{head.map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <td className={`px-3 py-2 align-top ${className}`}>{children}</td>;
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)}
          className={`rounded-full px-3 py-1.5 text-sm font-semibold ${value === k ? "bg-brand text-white" : "bg-white text-neutral-700 ring-1 ring-black/10"}`}>{l}</button>
      ))}
    </div>
  );
}
