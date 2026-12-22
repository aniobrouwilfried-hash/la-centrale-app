"use client";
import { supabase } from "./supabase";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

export type PushState = "indisponible" | "a_installer" | "refuse" | "inactif" | "actif";

function isIos() {
  return typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
}
function isStandalone() {
  return typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
}

export async function pushState(): Promise<PushState> {
  if (typeof window === "undefined" || !KEY) return "indisponible";
  if (isIos() && !isStandalone()) return "a_installer";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "indisponible";
  if (Notification.permission === "denied") return "refuse";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "actif" : "inactif";
}

function urlB64ToUint8Array(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Demande l'autorisation, abonne le téléphone et l'enregistre. */
export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications refusées : autorisez-les dans les réglages du navigateur.");
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(KEY) }));
  const j = sub.toJSON();
  const { error } = await supabase().rpc("push_subscribe", { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth });
  if (error) throw error;
}

/** Réenregistre l'abonnement existant (sans redemander), à chaque ouverture. */
export async function refreshPush() {
  if ((await pushState()) !== "actif") return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const j = (await reg?.pushManager.getSubscription())?.toJSON();
  if (j?.endpoint) await supabase().rpc("push_subscribe", { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth });
}
