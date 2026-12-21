import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "LA CENTRALE — Pilote",
  description: "Réseau professionnel de livreurs indépendants — pilote Abidjan",
  applicationName: "LA CENTRALE",
};

export const viewport: Viewport = {
  themeColor: "#0b5d3b",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">
        {/* Toutes les pages sont des composants client qui lisent l'URL : elles sont rendues au chargement. */}
        <Suspense fallback={<div className="p-8 text-center text-neutral-500">Chargement…</div>}>{children}</Suspense>
      </body>
    </html>
  );
}
