/** Normalise un numéro ivoirien (10 chiffres) et le transforme en identifiant de connexion. */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00225")) d = d.slice(5);
  else if (d.startsWith("225") && d.length === 13) d = d.slice(3);
  return d;
}

export function isValidPhone(raw: string): boolean {
  return /^0\d{9}$/.test(normalizePhone(raw));
}

/** Supabase exige un e-mail : on dérive un identifiant technique du numéro (jamais affiché). */
export function phoneToLogin(raw: string): string {
  return `${normalizePhone(raw)}@tel.lacentrale.app`;
}

/** Lien WhatsApp « click-to-chat » avec message pré-rempli. */
export function whatsappLink(phone: string, text: string): string {
  const d = normalizePhone(phone);
  const intl = d.length === 10 ? `225${d}` : d;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export function telLink(phone: string): string {
  return `tel:${normalizePhone(phone)}`;
}
