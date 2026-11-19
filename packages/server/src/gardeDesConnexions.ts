/**
 * La garde a l'entree des connexions du jeu (audit de securite du 19 novembre 2026).
 *
 * POURQUOI ELLE EXISTE. Les limites de debit de la couche reseau (LIMITES_DEBIT) se
 * tiennent par connexion: elles protegent le serveur d'une connexion bavarde, pas d'un
 * client qui en ouvre des centaines. Chacune pourrait creer sa partie et la lancer seule,
 * et chaque ouverture qui presente un jeton de compte interroge la base. La garde borne
 * donc, par adresse, les connexions ouvertes en meme temps et le rythme des ouvertures
 * (LIMITES_CONNEXIONS, dans le paquet partage).
 *
 * ELLE DECIDE AVANT TOUT LE RESTE. serveur.ts la consulte dans allowRequest d'Engine.IO,
 * a la toute premiere requete d'une connexion: une connexion refusee n'atteint ni
 * l'identification de son compte, ni la base, ni la couche jeu. Elle compte les
 * connexions d'Engine.IO, celles qui tiennent reellement une prise reseau, et les oublie a
 * leur fermeture, quelle qu'en soit la raison.
 *
 * ELLE CONTROLE AUSSI L'ORIGINE. Le controle d'acces du navigateur ne s'applique qu'aux
 * requetes HTTP: une page de n'importe quel site peut ouvrir une WebSocket vers le jeu.
 * Elle n'y gagne aucun compte (le jeton de session n'est jamais un cookie), mais elle
 * ferait jouer, ou ouvrir des connexions, chaque visiteur a son insu. Une page d'une
 * origine qui n'est pas autorisee est donc refusee. Un client sans origine, qui n'est pas
 * un navigateur, passe: il pourrait de toute facon s'en inventer une.
 *
 * AUCUN ETAT GLOBAL: une garde par serveur.
 */

import type { LimitesDeConnexion } from '@neon-ninja/shared';

import { LimiteurDeTentatives } from './comptes/limiteur.js';
import type { Horloge } from './horloge.js';

/** Le verdict de la garde pour une connexion qui s'ouvre. */
export type VerdictDEntree =
  { readonly admise: true } | { readonly admise: false; readonly motif: string };

/** Le motif d'une adresse qui tient deja toutes les connexions permises. */
export const MOTIF_TROP_DE_CONNEXIONS = 'Trop de connexions ouvertes depuis cette adresse.';

/** Le motif d'une adresse qui ouvre des connexions trop vite. */
export const MOTIF_OUVERTURES_TROP_RAPIDES = 'Trop de connexions ouvertes coup sur coup.';

/** Les connexions ouvertes et le rythme des ouvertures, par adresse. */
export class GardeDesConnexions {
  private readonly ouvertes = new Map<string, number>();
  private readonly ouvertures: LimiteurDeTentatives;

  constructor(
    private readonly limites: LimitesDeConnexion,
    horloge: Horloge,
  ) {
    this.ouvertures = new LimiteurDeTentatives(limites.ouvertures, horloge);
  }

  /** Le nombre d'adresses qui tiennent au moins une connexion. Pour les tests. */
  get nombreDAdresses(): number {
    return this.ouvertes.size;
  }

  /**
   * Une connexion peut-elle s'ouvrir depuis cette adresse.
   *
   * Le plafond passe avant le rythme: une adresse deja pleine est refusee sans consommer
   * d'ouverture, et retrouve son droit des qu'une de ses connexions se ferme.
   */
  admettre(cle: string): VerdictDEntree {
    if ((this.ouvertes.get(cle) ?? 0) >= this.limites.simultanees) {
      return { admise: false, motif: MOTIF_TROP_DE_CONNEXIONS };
    }

    return this.ouvertures.tenter(cle).accepte
      ? { admise: true }
      : { admise: false, motif: MOTIF_OUVERTURES_TROP_RAPIDES };
  }

  /** Une connexion admise vient de s'ouvrir depuis cette adresse. */
  ouverte(cle: string): void {
    this.ouvertes.set(cle, (this.ouvertes.get(cle) ?? 0) + 1);
  }

  /** Une connexion de cette adresse vient de se fermer. */
  fermee(cle: string): void {
    const restantes = (this.ouvertes.get(cle) ?? 0) - 1;

    if (restantes > 0) {
      this.ouvertes.set(cle, restantes);
    } else {
      this.ouvertes.delete(cle);
    }
  }
}

/**
 * Une connexion de cette origine est-elle admise.
 *
 * Sans origines autorisees, comme en developpement et dans les tests, le serveur sert
 * sa propre page: tout est admis. Sinon, sont admis un client sans origine, une origine
 * autorisee, et la page que ce serveur servirait lui-meme, a son propre hote.
 *
 * @param origine L'en-tete Origin de la requete.
 * @param hote L'en-tete Host de la requete.
 */
export function origineAdmise(
  origine: string | undefined,
  hote: string | undefined,
  originesAutorisees: readonly string[],
): boolean {
  if (originesAutorisees.length === 0 || origine === undefined) {
    return true;
  }

  if (originesAutorisees.includes(origine)) {
    return true;
  }

  try {
    return hote !== undefined && new URL(origine).host === hote;
  } catch {
    return false;
  }
}
