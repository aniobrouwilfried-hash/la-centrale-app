import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LA CENTRALE",
    short_name: "LA CENTRALE",
    description: "Réseau professionnel de livreurs indépendants",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f7f6",
    theme_color: "#0b5d3b",
    lang: "fr",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
