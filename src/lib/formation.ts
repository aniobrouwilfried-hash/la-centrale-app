/**
 * Contenus de formation du pilote express.
 * À FAIRE RELIRE avant diffusion : module « Bases du droit » par un juriste ivoirien,
 * module « Sécurité routière » par un formateur agréé.
 */
export type Question = { q: string; choices: string[]; answer: number; why: string };
export type Module = { slug: string; title: string; minutes: number; intro: string; sections: { title: string; points: string[] }[]; quiz: Question[] };

export const MODULES: Module[] = [
  {
    slug: "securite-routiere",
    title: "Sécurité routière à moto",
    minutes: 8,
    intro: "Votre premier outil de travail, c'est vous. Une livraison n'a jamais assez de valeur pour risquer un accident.",
    sections: [
      { title: "Avant de partir", points: [
        "Casque attaché à chaque trajet, même court. Un casque non attaché ne protège pas.",
        "Vérifiez freins, pneus, phares, clignotants et rétroviseurs chaque matin.",
        "Gardez sur vous permis, carte grise et attestation d'assurance du véhicule.",
        "Portez des vêtements couvrants et visibles ; un gilet réfléchissant la nuit.",
      ] },
      { title: "Sur la route", points: [
        "Respectez feux, sens interdits et limitations de vitesse, même quand le client attend.",
        "Ne téléphonez pas en roulant : arrêtez-vous en lieu sûr pour appeler ou lire la mission.",
        "Gardez vos distances et méfiez-vous des angles morts des gbakas, taxis et camions.",
        "Pas de passager ni de chargement qui dépasse ou gêne la conduite.",
        "Sous la pluie, ralentissez : la chaussée glisse et les freinages s'allongent.",
      ] },
      { title: "En cas d'accident", points: [
        "Protégez-vous et protégez les autres : mettez-vous à l'abri, balisez si possible.",
        "Appelez les secours si quelqu'un est blessé, puis le support LA CENTRALE (urgence P1).",
        "Signalez dans l'application les colis sous votre garde : ils seront réaffectés.",
        "Prenez des photos et notez les témoins : ils serviront pour l'assurance.",
      ] },
    ],
    quiz: [
      { q: "Le client est pressé et le feu est rouge. Que faites-vous ?", choices: ["Je passe si personne ne vient", "J'attends le vert", "Je prends le trottoir"], answer: 1, why: "Aucune livraison ne justifie de griller un feu. Prévenez plutôt le client d'un léger retard." },
      { q: "Quand pouvez-vous lire une nouvelle mission ?", choices: ["En roulant doucement", "À un feu rouge", "Arrêté en lieu sûr"], answer: 2, why: "Même à un feu, l'attention doit rester sur la route." },
      { q: "Votre casque doit être :", choices: ["Porté sur le bras", "Attaché sur la tête", "Posé, juste à côté"], answer: 1, why: "Un casque non attaché s'arrache au premier choc." },
      { q: "Après un accident avec blessé, votre priorité est :", choices: ["Livrer le colis", "Appeler les secours", "Quitter les lieux"], answer: 1, why: "Les personnes d'abord. Le support gère ensuite les colis." },
      { q: "Sous la pluie, vous devez :", choices: ["Ralentir et augmenter les distances", "Rouler plus vite pour arriver avant l'averse", "Rien changer"], answer: 0, why: "La distance de freinage augmente fortement sur route mouillée." },
    ],
  },
  {
    slug: "bases-du-droit",
    title: "Bases du droit pour le livreur",
    minutes: 7,
    intro: "Comprendre vos responsabilités vous protège. Ce module donne des repères généraux ; il ne remplace pas un avis juridique.",
    sections: [
      { title: "Votre statut", points: [
        "Pendant le pilote, vous êtes un livreur indépendant : vous choisissez d'accepter ou non une mission.",
        "LA CENTRALE vous met en relation avec des commerçants et organise la mission ; elle ne vous emploie pas.",
        "Votre véhicule doit être en règle : immatriculation, assurance et documents à jour.",
      ] },
      { title: "La garde du colis", points: [
        "Dès que vous validez la collecte, le colis est sous votre garde jusqu'à sa remise.",
        "Vous devez le transporter avec soin, sans l'ouvrir, et le remettre uniquement contre le code du client.",
        "En cas de perte, de vol ou de dommage, déclarez-le immédiatement : chaque cas est examiné selon les preuves.",
      ] },
      { title: "L'argent encaissé", points: [
        "L'argent encaissé pour un commerçant ne vous appartient pas : il doit lui être reversé rapidement.",
        "Conserver ou utiliser cet argent est une faute grave, pouvant entraîner suspension et poursuites.",
      ] },
      { title: "Les données personnelles", points: [
        "Le nom, le téléphone et l'adresse du client servent uniquement à la livraison.",
        "Ne les partagez pas, ne les gardez pas après la mission et ne recontactez pas le client pour autre chose.",
      ] },
    ],
    quiz: [
      { q: "Pendant le pilote, le livreur est :", choices: ["Salarié de LA CENTRALE", "Indépendant", "Salarié du commerçant"], answer: 1, why: "Vous restez indépendant et libre d'accepter les missions." },
      { q: "À partir de quand êtes-vous responsable du colis ?", choices: ["Dès la création de la commande", "Dès la validation de la collecte", "Seulement à la remise"], answer: 1, why: "La collecte validée transfère la garde du colis." },
      { q: "L'argent encaissé pour le commerçant :", choices: ["Peut servir d'avance sur mes gains", "Doit être reversé au commerçant", "Reste à LA CENTRALE"], answer: 1, why: "Il appartient au commerçant." },
      { q: "Un client vous plaît, vous gardez son numéro pour l'appeler plus tard :", choices: ["C'est permis", "C'est interdit", "Seulement s'il est d'accord par WhatsApp"], answer: 1, why: "Ses coordonnées ne servent qu'à la livraison." },
      { q: "Vous pouvez remettre le colis sans le code du client :", choices: ["Oui si c'est bien son adresse", "Non, jamais", "Oui si un voisin le prend"], answer: 1, why: "Le code est la preuve de remise : sans code, contactez le support." },
    ],
  },
  {
    slug: "relation-client",
    title: "Relation client",
    minutes: 6,
    intro: "Le client juge LA CENTRALE et le commerçant à travers vous. Une bonne attitude fait revenir les clients.",
    sections: [
      { title: "Avant d'arriver", points: [
        "Appelez ou écrivez au client 10 à 15 minutes avant, en vous présentant avec votre prénom et LA CENTRALE.",
        "Si vous êtes en retard, prévenez avant le début du créneau, pas après.",
      ] },
      { title: "À la remise", points: [
        "Saluez, présentez votre badge si on vous le demande et restez courtois même si le client est mécontent.",
        "Demandez le code de réception, vérifiez le paiement, puis remettez le colis.",
        "Ne discutez pas le prix de l'article : en cas de désaccord, appelez le commerçant ou le support.",
      ] },
      { title: "Situations difficiles", points: [
        "Client absent : attendez quelques minutes, appelez au moins deux fois, puis enregistrez l'échec dans l'application.",
        "Client agressif : ne répondez pas à l'agressivité, éloignez-vous, signalez au support.",
        "Colis refusé : ne forcez pas, notez le motif et gardez le colis sous votre garde.",
      ] },
    ],
    quiz: [
      { q: "Quand prévenir un client de votre retard ?", choices: ["Avant le début du créneau", "En arrivant", "Ce n'est pas utile"], answer: 0, why: "Prévenir tôt laisse au client le temps de s'organiser." },
      { q: "Le client conteste le prix de l'article :", choices: ["Je négocie une remise", "J'appelle le commerçant ou le support", "Je repars sans rien dire"], answer: 1, why: "Le prix est l'affaire du commerçant." },
      { q: "Client absent, que faire en premier ?", choices: ["Laisser le colis au gardien", "L'appeler au moins deux fois", "Repartir tout de suite"], answer: 1, why: "Les tentatives d'appel sont la preuve de votre bonne foi." },
      { q: "Un client vous insulte :", choices: ["Je réponds sur le même ton", "Je m'éloigne et je signale", "Je garde le colis en punition"], answer: 1, why: "Votre sécurité et votre image passent avant tout." },
      { q: "Comment vous présenter au client ?", choices: ["Prénom + LA CENTRALE", "Juste « livreur »", "Pas besoin"], answer: 0, why: "Le client sait qui vient et peut vérifier votre badge." },
    ],
  },
  {
    slug: "procedures",
    title: "Procédures LA CENTRALE",
    minutes: 6,
    intro: "Les procédures rendent chaque livraison traçable et vous protègent en cas de litige.",
    sections: [
      { title: "Le badge", points: [
        "Votre badge numérique prouve votre vérification. Le commerçant ou le client peut le scanner.",
        "Ne prêtez jamais votre compte ou votre badge : une autre personne livrerait sous votre nom.",
      ] },
      { title: "Les deux codes", points: [
        "Code de collecte : donné par le commerçant quand il vous remet le colis. Vous le saisissez pour valider la collecte.",
        "Code de réception : donné par le client quand il a le colis en main. Vous le saisissez pour valider la livraison.",
        "Sans code, pas de validation : appelez le support plutôt que de contourner.",
      ] },
      { title: "Les exceptions", points: [
        "Tout problème s'enregistre dans l'application : client absent, injoignable, adresse erronée, refus, panne.",
        "Après un échec, le colis reste sous votre garde jusqu'à une nouvelle présentation ou un retour au commerçant.",
        "Le retour au commerçant se valide avec son code de collecte.",
      ] },
    ],
    quiz: [
      { q: "Le code de réception vous est donné par :", choices: ["Le commerçant", "Le client", "Le support"], answer: 1, why: "Le client le donne quand il a reçu le colis." },
      { q: "Un ami veut livrer à votre place avec votre compte :", choices: ["C'est possible s'il est fiable", "C'est interdit", "Seulement le week-end"], answer: 1, why: "Le compte et le badge sont personnels." },
      { q: "Après un échec de livraison, le colis :", choices: ["Est laissé chez un voisin", "Reste sous votre garde", "Est jeté"], answer: 1, why: "La garde ne change qu'avec une nouvelle remise ou un retour validé." },
      { q: "Comment valider le retour d'un colis au commerçant ?", choices: ["Avec son code de collecte", "Avec une photo", "Sans rien"], answer: 0, why: "Le code du commerçant prouve qu'il a récupéré le colis." },
      { q: "Le client a perdu son code :", choices: ["Je remets le colis quand même", "J'appelle le support", "J'invente un code"], answer: 1, why: "Le support vérifie l'identité et vous guide." },
    ],
  },
  {
    slug: "argent",
    title: "Gérer l'argent encaissé",
    minutes: 5,
    intro: "Des encaissements clairs, c'est moins de litiges et plus de confiance des commerçants.",
    sections: [
      { title: "Encaisser", points: [
        "Encaissez exactement le montant affiché dans la mission, en espèces ou mobile money.",
        "En mobile money, vérifiez la réception sur votre téléphone avant de remettre le colis. Une capture d'écran du client ne suffit pas.",
        "Déclarez l'encaissement dans l'application juste après la livraison, avec la référence de transaction.",
      ] },
      { title: "Reverser", points: [
        "Reversez au commerçant le jour même, de préférence par mobile money pour garder une trace.",
        "Indiquez la référence du reversement dans l'application : l'équipe finance la vérifie.",
      ] },
      { title: "Bonnes habitudes", points: [
        "Séparez l'argent des clients de votre argent personnel (une poche ou un portefeuille dédié).",
        "Ne transportez pas de grosses sommes : reversez au fil de la journée.",
      ] },
    ],
    quiz: [
      { q: "Le client montre une capture d'écran de paiement Wave :", choices: ["C'est suffisant", "Je vérifie la réception sur mon téléphone", "Je lui demande de payer en espèces en plus"], answer: 1, why: "Une capture peut être fausse : seule la réception compte." },
      { q: "Quand reverser au commerçant ?", choices: ["En fin de mois", "Le jour même", "Quand il le demande"], answer: 1, why: "Un reversement rapide évite les litiges." },
      { q: "Que noter dans l'application après un reversement ?", choices: ["Rien", "La référence de la transaction", "Le nom du client"], answer: 1, why: "La référence permet à la finance de vérifier." },
      { q: "Le montant à encaisser est :", choices: ["Celui affiché dans la mission", "Celui que propose le client", "Arrondi au-dessus"], answer: 0, why: "Le montant est fixé par le commerçant à la création." },
      { q: "Bonne pratique avec l'argent des clients :", choices: ["Le mélanger à mon argent", "Le garder à part", "Le laisser à la maison"], answer: 1, why: "Séparer évite les erreurs de compte." },
    ],
  },
];

/** Points de score qualité rapportés par chaque module (même barème que la table training_modules). */
export const MODULE_POINTS: Record<string, number> = {
  "securite-routiere": 7,
  procedures: 6,
  "relation-client": 5,
  argent: 4,
  "bases-du-droit": 3,
};
