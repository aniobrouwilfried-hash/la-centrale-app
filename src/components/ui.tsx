"use client";
import Link from "next/link";
import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import type { Tone } from "@/lib/labels";

const toneClass: Record<Tone, string> = {
  good: "bg-green-100 text-green-800",
  bad: "bg-red-100 text-red-800",
  warn: "bg-amber-100 text-amber-900",
  info: "bg-sky-100 text-sky-800",
  brand: "bg-brand-light text-brand-dark",
  neutral: "bg-neutral-200 text-neutral-700",
};

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${toneClass[tone]}`}>{children}</span>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "accent"; busy?: boolean };
export function Button({ variant = "primary", busy, className = "", children, disabled, ...rest }: BtnProps) {
  const v = {
    primary: "bg-brand text-white hover:bg-brand-dark",
    accent: "bg-accent text-white hover:brightness-95",
    secondary: "bg-white text-brand border border-brand hover:bg-brand-light",
    danger: "bg-white text-red-700 border border-red-300 hover:bg-red-50",
  }[variant];
  return (
    <button {...rest} disabled={disabled || busy}
      className={`min-h-12 rounded-xl px-4 py-3 font-semibold transition disabled:opacity-50 ${v} ${className}`}>
      {busy ? "Patientez…" : children}
    </button>
  );
}

export function LinkButton({ href, children, variant = "primary", className = "", external }: { href: string; children: ReactNode; variant?: "primary" | "secondary" | "accent"; className?: string; external?: boolean }) {
  const v = {
    primary: "bg-brand text-white",
    accent: "bg-accent text-white",
    secondary: "bg-white text-brand border border-brand",
  }[variant];
  const cls = `inline-flex min-h-12 items-center justify-center rounded-xl px-4 py-3 text-center font-semibold ${v} ${className}`;
  if (external) return <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{children}</a>;
  return <Link href={href} className={cls}>{children}</Link>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5 ${className}`}>{children}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-neutral-800">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

const inputCls = "w-full rounded-xl border border-neutral-300 bg-white px-3 py-3 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20";
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}

export function Alert({ tone = "bad", children }: { tone?: "bad" | "good" | "info"; children: ReactNode }) {
  if (!children) return null;
  const c = { bad: "bg-red-50 text-red-800 ring-red-200", good: "bg-green-50 text-green-800 ring-green-200", info: "bg-sky-50 text-sky-900 ring-sky-200" }[tone];
  return <div role={tone === "bad" ? "alert" : "status"} className={`rounded-xl p-3 text-sm ring-1 ${c}`}>{children}</div>;
}

export function Loading() {
  return <div className="p-8 text-center text-neutral-500">Chargement…</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500">{children}</div>;
}

/** Symbole La Centrale (charte graphique v1) : un C ouvert autour d'un point central, la route orange qui en sort. */
export function LogoMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#0B4F3C" />
      <path d="M44.5 19.5 A17.5 17.5 0 1 0 44.5 44.5" fill="none" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" />
      <circle cx="32" cy="32" r="6" fill="#F2780C" />
      <path d="M38 32 H52" stroke="#F2780C" strokeWidth="4" strokeLinecap="round" />
      <circle cx="52" cy="32" r="3.5" fill="#F2780C" />
    </svg>
  );
}

/** Logo complet. small : barre du haut ; par défaut : en-tête de page ; hero : accueil et connexion, avec la signature. */
export function Logo({ small, hero }: { small?: boolean; hero?: boolean }) {
  if (small) {
    return (
      <span className="inline-flex items-center gap-2" aria-label="La Centrale">
        <LogoMark size={28} />
        <span className="text-lg font-extrabold tracking-tight text-brand"><span className="text-accent">LA </span>CENTRALE</span>
      </span>
    );
  }
  const mark = hero ? 88 : 56;
  return (
    <span className="inline-flex flex-col items-center gap-2" aria-label="La Centrale, le réseau pro de la livraison">
      <span className="inline-flex items-center gap-3">
        <LogoMark size={mark} />
        <span className="flex flex-col items-start leading-none">
          <span className={`font-bold tracking-[0.32em] text-accent ${hero ? "text-base" : "text-xs"}`}>LA</span>
          <span className={`font-extrabold tracking-tight text-brand ${hero ? "text-5xl" : "text-3xl"}`}>CENTRALE</span>
        </span>
      </span>
      {hero && <span className="text-sm font-medium text-neutral-600">Le réseau pro de la livraison</span>}
    </span>
  );
}

export function TopBar({ title, right, back }: { title?: string; right?: ReactNode; back?: string }) {
  return (
    <header className="sticky top-0 z-10 border-b border-black/5 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          {back && <Link href={back} aria-label="Retour" className="-ml-1 rounded-lg px-2 py-1 text-xl text-brand">←</Link>}
          {title ? <h1 className="truncate text-lg font-bold">{title}</h1> : <Logo small />}
        </div>
        <div className="flex shrink-0 items-center gap-2">{right}</div>
      </div>
    </header>
  );
}

export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <main className={`mx-auto w-full ${wide ? "max-w-6xl" : "max-w-3xl"} flex-1 space-y-4 px-4 py-4`}>{children}</main>;
}
