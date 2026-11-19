/**
 * Les adresses des joueurs: laquelle croire derriere des mandataires, et sous quelle cle
 * les limiter (audit de securite du 19 novembre 2026).
 *
 * L'ADRESSE D'UNE CONNEXION DU JEU. Express sait lire la vraie adresse d'un joueur dans
 * l'en-tete X-Forwarded-For pour ses routes (trust proxy, voir serveur.ts), mais la
 * connexion de Socket.IO ne passe pas par Express: elle ne voit que le dernier mandataire,
 * Caddy sur la machine Oracle, le relais de Render ailleurs. adresseDuClient applique la
 * meme regle qu'Express a ces connexions: croire les n derniers mandataires, et rien au-dela.
 *
 * LA CLE D'UNE ADRESSE. Une adresse IPv4 designe en general une box, donc un foyer. Une
 * adresse IPv6 non: un abonne recoit un reseau entier de 2^64 adresses, et peut en changer
 * a chaque requete. Limiter par adresse IPv6 complete ne limiterait donc rien. cleDAdresse
 * ramene une adresse IPv6 a son prefixe de 64 bits, la taille du reseau d'un abonne, et une
 * adresse IPv4 ecrite a la mode IPv6 (::ffff:1.2.3.4) a son adresse IPv4: sans cela, un
 * meme client aurait deux cles selon la pile reseau qui le recoit.
 *
 * Ce fichier ne lit rien et n'ecrit rien: il transforme du texte.
 */

import { isIPv4, isIPv6 } from 'node:net';

/** Le prefixe d'une adresse IPv4 ecrite a la mode IPv6. */
const PREFIXE_IPV4_EN_IPV6 = '::ffff:';

/** Le nombre de groupes de seize bits gardes d'une adresse IPv6: 64 bits. */
const GROUPES_DU_PREFIXE = 4;

/**
 * L'adresse du client, a la maniere d'Express avec « trust proxy » a n.
 *
 * Les adresses vues, de la plus proche a la plus lointaine, sont celle de la connexion,
 * puis celles de X-Forwarded-For lues de droite a gauche: chaque mandataire ajoute a droite
 * l'adresse de qui lui parle. Les n premieres sont celles de mandataires de confiance; la
 * suivante est le client. Une adresse plus lointaine encore a ete ecrite par le client
 * lui-meme, et n'est jamais crue.
 *
 * @param directe L'adresse de la connexion TCP, celle du dernier mandataire s'il y en a.
 * @param entete L'en-tete X-Forwarded-For, tel que recu, eventuellement repete.
 * @param mandataires Le nombre de mandataires de confiance, zero sans mandataire.
 * @returns L'adresse du client, ou undefined si la connexion n'en a pas.
 */
export function adresseDuClient(
  directe: string | undefined,
  entete: string | readonly string[] | undefined,
  mandataires: number,
): string | undefined {
  if (directe === undefined) {
    return undefined;
  }

  if (mandataires <= 0 || entete === undefined) {
    return directe;
  }

  const transmises = (typeof entete === 'string' ? [entete] : entete)
    .join(',')
    .split(',')
    .map((adresse) => adresse.trim())
    .filter((adresse) => adresse.length > 0)
    .reverse();
  const vues = [directe, ...transmises];

  return vues[Math.min(mandataires, vues.length - 1)];
}

/**
 * La cle sous laquelle limiter une adresse: l'adresse IPv4, ou le prefixe de 64 bits
 * d'une adresse IPv6. Un texte qui n'est pas une adresse est rendu tel quel: il ne peut
 * venir que d'un mandataire mal regle, et le confondre avec un autre serait pire.
 */
export function cleDAdresse(adresse: string): string {
  const sansZone = adresse.split('%')[0] ?? adresse;
  const minuscule = sansZone.toLowerCase();

  if (
    minuscule.startsWith(PREFIXE_IPV4_EN_IPV6) &&
    isIPv4(minuscule.slice(PREFIXE_IPV4_EN_IPV6.length))
  ) {
    return minuscule.slice(PREFIXE_IPV4_EN_IPV6.length);
  }

  if (!isIPv6(minuscule)) {
    return adresse;
  }

  return `${groupesIPv6(minuscule).slice(0, GROUPES_DU_PREFIXE).join(':')}::/64`;
}

/**
 * Les groupes d'une adresse IPv6 valide, developpes et sans zeros de tete.
 *
 * Une adresse qui finit par une adresse IPv4 (::ffff:1.2.3.4) porte ses deux derniers
 * groupes sous cette forme: elle compte pour deux, et reste ecrite ainsi. Elle est
 * toujours au-dela du prefixe.
 */
function groupesIPv6(adresse: string): string[] {
  const [gauche = '', droite] = adresse.split('::');
  const avant = gauche === '' ? [] : gauche.split(':');
  const apres = droite === undefined || droite === '' ? [] : droite.split(':');
  const occupes = [...avant, ...apres].reduce(
    (total, groupe) => total + (groupe.includes('.') ? 2 : 1),
    0,
  );
  const zeros = droite === undefined ? 0 : 8 - occupes;
  const groupes = [...avant, ...Array<string>(zeros).fill('0'), ...apres];

  return groupes.map((groupe) =>
    groupe.includes('.') ? groupe : Number.parseInt(groupe, 16).toString(16),
  );
}
