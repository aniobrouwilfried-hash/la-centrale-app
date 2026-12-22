"use client";

export type Fix = { lat: number; lng: number; accuracy: number };

/**
 * Position la plus précise obtenue en `maxMs` millisecondes (s'arrête dès ± `goodM` mètres).
 * Utilise le GPS du téléphone (haute précision).
 */
export function bestPosition(maxMs = 20000, goodM = 25, onProgress?: (f: Fix) => void): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("Ce téléphone ne donne pas accès à la localisation."));
    let best: Fix | null = null;
    const done = () => {
      navigator.geolocation.clearWatch(id);
      clearTimeout(t);
      if (best) resolve(best);
      else reject(new Error("Position introuvable : activez la localisation (GPS) et autorisez-la pour LA CENTRALE."));
    };
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const f = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) };
        if (!best || f.accuracy < best.accuracy) { best = f; onProgress?.(f); }
        if (f.accuracy <= goodM) done();
      },
      (e) => {
        if (e.code === e.PERMISSION_DENIED) {
          navigator.geolocation.clearWatch(id); clearTimeout(t);
          reject(new Error("Localisation refusée : autorisez-la dans les réglages du navigateur pour LA CENTRALE."));
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: maxMs },
    );
    const t = setTimeout(done, maxMs);
  });
}
