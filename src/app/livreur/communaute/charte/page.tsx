import { Page, TopBar } from "@/components/ui";

const RULES: [string, string][] = [
  ["🤝 Respect", "Pas d'insulte, de moquerie, de propos sur l'ethnie, la religion ou la politique. On se dit vous ou tu, mais toujours avec respect."],
  ["🔒 Vie privée", "Aucun numéro de téléphone, adresse de client, photo de colis avec étiquette ou de pièce d'identité en public. Le numéro se partage en message privé, si vous le voulez."],
  ["✅ Infos vraies", "Une alerte route doit être réelle et récente. Confirmez celles des autres si elles sont toujours d'actualité : elles restent visibles plus longtemps."],
  ["🚫 Pas d'arnaque", "Pas de vente de comptes, de prêts d'argent, de jeux d'argent ni de propositions de travail hors LA CENTRALE sans accord de l'équipe."],
  ["🛵 Sécurité", "Ne publiez jamais en conduisant. Arrêtez-vous en lieu sûr."],
  ["🚩 Signaler", "Un message pose problème ? Signalez-le avec « ⋯ ». Après 3 signalements, il est masqué en attendant l'équipe. Vous pouvez aussi bloquer un membre."],
];

export default function Charte() {
  return (
    <>
      <TopBar back="/livreur/communaute" title="Charte" />
      <Page>
        <h1 className="text-xl font-bold">La charte de la communauté</h1>
        <p className="text-sm text-neutral-600">La communauté est un espace réservé aux livreurs vérifiés de LA CENTRALE et à l&apos;équipe. Pour qu&apos;elle reste utile et agréable :</p>
        {RULES.map(([t, d]) => (
          <div key={t} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <p className="font-semibold">{t}</p><p className="text-sm text-neutral-700">{d}</p>
          </div>
        ))}
        <p className="text-xs text-neutral-500">Le non-respect de la charte peut entraîner le masquage des messages puis la suspension de l&apos;accès à la communauté.</p>
      </Page>
    </>
  );
}
