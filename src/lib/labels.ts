export type OrderStatus =
  | "en_attente_client" | "confirmee" | "affectee" | "acceptee" | "collectee"
  | "livree" | "echec" | "retournee" | "annulee" | "cloturee";

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: Tone }> = {
  en_attente_client: { label: "En attente du client", tone: "warn" },
  confirmee: { label: "Confirmée", tone: "info" },
  affectee: { label: "Proposée au livreur", tone: "info" },
  acceptee: { label: "Acceptée", tone: "info" },
  collectee: { label: "En livraison", tone: "brand" },
  livree: { label: "Livrée", tone: "good" },
  echec: { label: "Échec, à replanifier", tone: "bad" },
  retournee: { label: "Retournée au vendeur", tone: "neutral" },
  annulee: { label: "Annulée", tone: "neutral" },
  cloturee: { label: "Clôturée", tone: "good" },
};

export type LivreurStatus = "en_attente" | "complement" | "verifie" | "suspendu" | "refuse";
export const LIVREUR_STATUS: Record<LivreurStatus, { label: string; tone: Tone }> = {
  en_attente: { label: "Vérification en cours", tone: "warn" },
  complement: { label: "Complément demandé", tone: "warn" },
  verifie: { label: "Vérifié", tone: "good" },
  suspendu: { label: "Suspendu", tone: "bad" },
  refuse: { label: "Refusé", tone: "bad" },
};

export const PAYMENT_METHODS: Record<string, string> = {
  especes: "Espèces",
  wave: "Wave",
  orange_money: "Orange Money",
  mtn_momo: "MTN MoMo",
  moov_money: "Moov Money",
  autre: "Autre",
};

export const PAYMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  declare: { label: "Encaissé, à reverser", tone: "warn" },
  reverse: { label: "Reversé, à vérifier", tone: "info" },
  ecart: { label: "Écart", tone: "bad" },
  valide: { label: "Validé", tone: "good" },
};

export const FAIL_REASONS = [
  "Client absent",
  "Client injoignable",
  "Adresse erronée",
  "Colis refusé par le client",
  "Paiement non disponible",
  "Panne ou incident livreur",
];

export const EVENT_LABELS: Record<string, string> = {
  creee: "Commande créée",
  confirmee_client: "Confirmée par le client",
  modifiee_client: "Modifiée par le client",
  affectee: "Proposée au livreur",
  acceptee: "Acceptée par le livreur",
  refusee: "Refusée par le livreur",
  proposition_expiree: "Proposition expirée (pas de réponse)",
  aucun_livreur: "Aucun livreur disponible",
  avis_client: "Avis du client",
  collectee: "Colis collecté",
  nouvelle_presentation: "Nouvelle présentation",
  livree: "Livrée",
  echec: "Échec de livraison",
  retournee: "Retourné au vendeur",
  annulee: "Annulée",
  encaissement_declare: "Encaissement déclaré",
  reversement_declare: "Reversement déclaré",
  paiement_valide: "Paiement validé",
  paiement_ecart: "Écart de paiement",
  paiement_declare: "Paiement remis à vérifier",
  paiement_reverse: "Paiement reversé",
  cloturee: "Clôturée",
  replanifiee: "Replanifiée",
  ticket_ouvert: "Ticket ouvert",
  signalement_client: "Signalement du client",
};

export type Tone = "good" | "bad" | "warn" | "info" | "brand" | "neutral";

export function fcfa(n: number | null | undefined): string {
  return `${(n ?? 0).toLocaleString("fr-FR")} FCFA`;
}

export function dateTime(s: string | null | undefined): string {
  if (!s) return "";
  return new Date(s).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Abidjan" });
}

export const SLOTS = ["8h – 10h", "10h – 12h", "12h – 14h", "14h – 16h", "16h – 18h", "18h – 20h"];

export const DISPATCH_MODES: Record<string, { label: string; hint: string }> = {
  manuel: { label: "Manuel", hint: "L'agent choisit le livreur dans la liste." },
  semi: { label: "Semi-automatique", hint: "L'algorithme propose les meilleurs livreurs, l'agent valide d'un clic." },
  auto: { label: "Automatique", hint: "La mission part seule au meilleur livreur dès la confirmation du client, puis au suivant en cas de refus ou sans réponse." },
};

export const COMMUNES = ["Abobo", "Adjamé", "Anyama", "Attécoubé", "Bingerville", "Cocody", "Koumassi", "Marcory", "Plateau", "Port-Bouët", "Songon", "Treichville", "Yopougon"];

export type HomeStatus = "a_declarer" | "en_cours" | "valide" | "a_revoir";
export const HOME_STATUS: Record<HomeStatus, { label: string; tone: Tone }> = {
  a_declarer: { label: "Domicile à déclarer", tone: "warn" },
  en_cours: { label: "Domicile en vérification", tone: "info" },
  valide: { label: "Domicile vérifié", tone: "good" },
  a_revoir: { label: "Domicile à revoir", tone: "bad" },
};
export const HOME_CHECK_STATUS: Record<string, { label: string; tone: Tone }> = {
  prevu: { label: "Prévu", tone: "neutral" },
  envoye: { label: "Ouvert", tone: "info" },
  reussi: { label: "Réussi", tone: "good" },
  hors_zone: { label: "Hors zone", tone: "bad" },
  manque: { label: "Manqué", tone: "warn" },
  annule: { label: "Annulé", tone: "neutral" },
};
