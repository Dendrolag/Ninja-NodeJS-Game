/**
 * Le montage du serveur: un serveur HTTP, Socket.IO dessus, et la couche jeu.
 *
 * C'est le seul fichier du paquet qui ouvre un port. Il assemble, il ne decide
 * rien: la validation est dans @neon-ninja/shared, les parties dans GameRoom et
 * RoomManager, le routage dans ServeurSocket, le jeu dans @neon-ninja/sim, et le
 * service des fichiers dans fichiers.ts.
 *
 * EXPRESS REPOND AUX REQUETES HTTP, SOCKET.IO AUX CONNEXIONS DU JEU. Les deux
 * partagent le meme serveur HTTP et le meme port: Socket.IO intercepte ses propres
 * adresses avant qu'Express ne les voie. Express n'est arrive qu'a l'etape 4.3,
 * quand il y a eu une page a servir; jusque-la, le module http de Node suffisait,
 * et une dependance sans usage est une dependance que personne ne surveille
 * (faille S5 de l'audit). Depuis l'etape 3.2, Express repond aussi aux routes des
 * comptes, et Socket.IO identifie le compte d'une connexion a son ouverture.
 */

import { createServer } from 'node:http';
import type { IncomingMessage, Server as ServeurHttp } from 'node:http';
import type { Socket } from 'node:net';

import type {
  EvenementsClientVersServeur,
  EvenementsServeurVersClient,
  LimitesDeConnexion,
} from '@neon-ninja/shared';
import type { DefaultEventsMap } from 'socket.io';
import { Server } from 'socket.io';

import { adresseDuClient, cleDAdresse } from './adresses.js';
import type { ServiceDeComptes } from './comptes/annuaire.js';
import { routesDesComptes } from './comptes/routes.js';
import type { ActiviteDuServeur, DossiersServis } from './fichiers.js';
import { applicationWeb } from './fichiers.js';
import { GardeDesConnexions, origineAdmise } from './gardeDesConnexions.js';
import type { Horloge } from './horloge.js';
import { horlogeSysteme } from './horloge.js';
import { ecouterSurUnPortPermis } from './portsPermis.js';
import { RoomManager } from './RoomManager.js';
import type { DonneesDeConnexion, ServeurTypee } from './ServeurSocket.js';
import { ServeurSocket } from './ServeurSocket.js';
import type { ServeurDesMetriques } from './surveillance/routeDesMetriques.js';
import { ouvrirLaRouteDesMetriques } from './surveillance/routeDesMetriques.js';
import type { SurveillanceDuJeu } from './surveillance/surveillanceDuJeu.js';
import type { SourceDeTerrain } from './terrain.js';

/** Port par defaut du serveur de jeu. */
export const PORT_PAR_DEFAUT = 3000;

/**
 * Combien de temps une reponse HTTP en cours peut finir de partir, a l'arret du
 * serveur, avant que sa connexion ne soit fermee (etape 2.6).
 *
 * Cinq secondes: une requete des comptes attend la base, rarement plus d'une seconde,
 * et l'hebergeur laisse bien davantage a un serveur pour s'eteindre.
 */
export const DELAI_DE_GRACE_A_L_ARRET_MS = 5000;

/**
 * Taille maximale d'un message montant de Socket.IO, en octets (audit de securite du 19
 * novembre 2026).
 *
 * Socket.IO en accepte un million par defaut, et lit chaque message en entier avant que la
 * couche jeu ne le refuse: un client pouvait faire lire au serveur un mega-octet par
 * message. Le plus gros message legitime, une creation de partie avec tous ses reglages,
 * tient en quelques kilo-octets, et le bulletin de la surveillance en un
 * (TAILLE_MAXIMALE_DU_BULLETIN). Trente-deux laissent la marge aux messages qu'une
 * connexion en attente d'une WebSocket envoie groupes dans une seule requete. Au-dela, la
 * connexion est fermee.
 */
export const TAILLE_MAXIMALE_D_UN_MESSAGE = 32 * 1024;

/** Attend que ces promesses aboutissent, mais jamais plus longtemps que ce delai. */
async function attendreAuPlus(promesses: readonly Promise<void>[], delaiMs: number): Promise<void> {
  if (promesses.length === 0) {
    return;
  }

  let minuterie: NodeJS.Timeout | undefined;

  await Promise.race([
    Promise.all(promesses),
    new Promise<void>((resoudre) => {
      minuterie = setTimeout(resoudre, delaiMs);
    }),
  ]);

  clearTimeout(minuterie);
}

/** Ce qu'il faut pour monter un serveur. */
export interface OptionsServeur {
  /**
   * Origines autorisees a se connecter, pour le controle d'acces du navigateur.
   *
   * Le legacy acceptait toutes les origines (son cors valait '*'), ce qui
   * permettait a n'importe quelle page de piloter une partie au nom de qui la
   * visitait. Ici la liste est explicite, et vide par defaut: le client servi par
   * la meme origine n'a rien a declarer. En production, la page est servie par
   * Vercel, dont l'origine est declaree ici (etape 5.3).
   */
  readonly originesAutorisees?: readonly string[];
  /** Horloge du serveur. Celle du systeme par defaut. */
  readonly horloge?: Horloge;
  /**
   * D'ou viennent les murs des cartes.
   *
   * SANS MUR PAR DEFAUT, ET C'EST UN CHOIX. Decoder une image de collision est
   * une lecture de disque de plusieurs centaines de millisecondes: la faire sans
   * qu'on l'ait demandee alourdirait chaque montage de serveur, y compris les
   * dizaines que font les tests, qui verifient des messages et pas des murs. Le
   * serveur reel la demande dans principal.ts, en fournissant un
   * ChargeurDeTerrain.
   */
  readonly terrains?: SourceDeTerrain;
  /**
   * Les dossiers de la page et des ressources a servir.
   *
   * AUCUN FICHIER PAR DEFAUT, pour la meme raison que les murs: seuls le serveur
   * de developpement, et le scenario de bout en bout qui le reproduit, ont une
   * page a servir.
   */
  readonly fichiers?: DossiersServis;
  /**
   * Les comptes (etape 3.2): inscription, connexion, et identification des
   * connexions reseau.
   *
   * SANS COMPTES PAR DEFAUT, et le jeu tourne quand meme: tout le monde joue en
   * invite, les routes des comptes repondent qu'ils sont indisponibles, et une
   * connexion reseau qui presente un jeton est refusee. C'est le cas des tests et
   * des scenarios de bout en bout. Le serveur reel les branche dans principal.ts
   * quand DATABASE_URL est definie.
   */
  readonly comptes?: ServiceDeComptes;
  /**
   * Nombre de mandataires places devant le serveur, dont on croit l'en-tete
   * X-Forwarded-For pour connaitre l'adresse d'un joueur. Zero par defaut.
   *
   * Utile aux limites de tentatives de connexion: derriere le mandataire d'un
   * hebergeur, sans ce reglage, tous les joueurs auraient la meme adresse. Le
   * poser sans mandataire reel permettrait au contraire a un client de s'inventer
   * une adresse.
   */
  readonly mandatairesDeConfiance?: number;
  /**
   * Les connexions du jeu permises a une meme adresse: en meme temps, et coup sur coup
   * (audit de securite du 19 novembre 2026, voir gardeDesConnexions.ts).
   *
   * SANS LIMITE PAR DEFAUT, comme les murs et les comptes: les tests, le harnais de
   * charge et les scenarios de bout en bout ouvrent toutes leurs connexions depuis la meme
   * machine. Le serveur reel pose LIMITES_CONNEXIONS dans principal.ts.
   */
  readonly limitesDeConnexion?: LimitesDeConnexion;
  /**
   * La version du jeu que ce serveur fait tourner: le commit dont il est construit
   * (etape 5.3). Une page construite d'un autre commit se voit refuser le lien, et
   * la route de sante la donne. Absente par defaut: aucun controle, comme en
   * developpement et dans les tests. Voir version.ts dans le paquet partage.
   */
  readonly version?: string;
  /**
   * Comment tirer la graine de chaque partie. Au hasard par defaut (RoomManager). Un scenario
   * de bout en bout fixe la sienne pour savoir d'avance qui tient quel role (etape 7.22): le
   * tirage d'Among Ninjas suit la graine et l'ordre d'arrivee des joueurs.
   */
  readonly genererGraine?: () => number;
  /**
   * La surveillance de la production (etape 5.15). Absente par defaut: rien n'est mesure de
   * plus, et aucun port de metriques n'est ouvert. principal.ts la cree quand
   * PORT_DES_METRIQUES est pose.
   */
  readonly surveillance?: SurveillanceDuJeu;
  /**
   * L'adresse sur laquelle ecouter (audit de securite du 19 novembre 2026). Toutes les
   * interfaces par defaut, comme l'attend un hebergeur qui joint le serveur par son
   * reseau, Render par exemple. Sur la machine Oracle, 127.0.0.1: seul Caddy, sur la
   * machine meme, doit pouvoir le joindre, et un serveur joint sans lui croirait un
   * X-Forwarded-For ecrit par n'importe qui.
   */
  readonly adresseDEcoute?: string;
  /**
   * Le port de la route /metriques, sur 127.0.0.1 seulement (etape 5.15). Lu seulement avec
   * la surveillance. Zero laisse le systeme choisir, pour les tests.
   */
  readonly portDesMetriques?: number;
}

/** Un serveur monte, pret a ecouter. */
export interface ServeurMonte {
  /** Le serveur HTTP, sur lequel Socket.IO est attache. */
  readonly http: ServeurHttp;
  /** Le serveur Socket.IO. */
  readonly io: ServeurTypee;
  /** La couche jeu: ses parties, ses connexions. */
  readonly jeu: ServeurSocket;
  /** La route des metriques, quand elle est ouverte (etape 5.15). */
  readonly metriques?: ServeurDesMetriques;
  /**
   * Arrete tout: les parties, puis les enregistrements de fin de partie en cours,
   * Socket.IO, et le serveur HTTP.
   */
  fermer(): Promise<void>;
}

/**
 * Monte un serveur complet, sans le faire ecouter.
 *
 * Separer le montage de l'ecoute n'est pas une coquetterie: c'est ce qui permet
 * aux tests d'ouvrir un port libre, de jouer une partie entiere et de tout
 * refermer, sans jamais dependre d'un numero de port fixe.
 */
export function creerServeur(options: OptionsServeur = {}): ServeurMonte {
  const origines = options.originesAutorisees ?? [];
  const mandataires = options.mandatairesDeConfiance ?? 0;

  // La route de sante lit l'activite de la couche jeu, qui ne peut naitre qu'une
  // fois le serveur HTTP monte sur l'application: elle la lit donc a chaque
  // question, jamais au montage. Aucune question ne peut arriver avant la fin de
  // cette fonction: le serveur n'ecoute pas encore.
  const application = applicationWeb(
    options.fichiers,
    routesDesComptes(options.comptes, origines),
    () => activiteDe(jeu, options.version),
    origines,
  );

  if (mandataires > 0) {
    application.set('trust proxy', mandataires);
  }

  const http = createServer(application);

  // Ce que l'arret doit connaitre du serveur HTTP (etape 2.6): les connexions ouvertes,
  // et les reponses qui n'ont pas fini de partir. Voir fermer().
  const connexionsOuvertes = new Set<Socket>();
  const reponsesEnCours = new Set<Promise<void>>();

  http.on('connection', (connexion) => {
    connexionsOuvertes.add(connexion);
    connexion.once('close', () => {
      connexionsOuvertes.delete(connexion);
    });
  });

  http.on('request', (_requete, reponse) => {
    const partie = new Promise<void>((resoudre) => {
      reponse.once('close', () => {
        resoudre();
      });
    });

    reponsesEnCours.add(partie);
    void partie.then(() => {
      reponsesEnCours.delete(partie);
    });
  });

  const garde =
    options.limitesDeConnexion === undefined
      ? undefined
      : new GardeDesConnexions(options.limitesDeConnexion, options.horloge ?? horlogeSysteme);
  // L'adresse d'une connexion du jeu, sous sa cle de limite: celle que les mandataires de
  // confiance ont vue (adresses.ts).
  const cleDeLaConnexion = (requete: IncomingMessage): string =>
    cleDAdresse(
      adresseDuClient(
        requete.socket.remoteAddress,
        requete.headers['x-forwarded-for'],
        mandataires,
      ) ?? 'inconnue',
    );

  const io: ServeurTypee = new Server<
    EvenementsClientVersServeur,
    EvenementsServeurVersClient,
    DefaultEventsMap,
    DonneesDeConnexion
  >(http, {
    cors: { origin: [...origines] },
    maxHttpBufferSize: TAILLE_MAXIMALE_D_UN_MESSAGE,
    // La premiere requete d'une connexion, avant toute autre chose: son origine, puis la
    // garde de son adresse. Les requetes suivantes d'une connexion admise n'y repassent pas.
    allowRequest: (requete, decider) => {
      if (!origineAdmise(requete.headers.origin, requete.headers.host, origines)) {
        decider("Cette page n'est pas autorisee a joindre le jeu.", false);
        return;
      }

      const verdict = garde?.admettre(cleDeLaConnexion(requete)) ?? { admise: true };
      decider(verdict.admise ? null : verdict.motif, verdict.admise);
    },
  });

  // La garde compte les connexions d'Engine.IO, qui tiennent chacune une prise reseau, et
  // les oublie a leur fermeture, quelle qu'en soit la cause.
  if (garde !== undefined) {
    io.engine.on(
      'connection',
      (connexion: {
        request: IncomingMessage;
        once: (evenement: 'close', ecouteur: () => void) => void;
      }) => {
        const cle = cleDeLaConnexion(connexion.request);
        garde.ouverte(cle);
        connexion.once('close', () => {
          garde.fermee(cle);
        });
      },
    );
  }

  const jeu = new ServeurSocket({
    io,
    ...(options.horloge === undefined ? {} : { horloge: options.horloge }),
    ...(options.genererGraine === undefined
      ? {}
      : {
          rooms: new RoomManager({
            ...(options.horloge === undefined ? {} : { horloge: options.horloge }),
            ...(options.surveillance === undefined ? {} : { observateur: options.surveillance }),
            genererGraine: options.genererGraine,
          }),
        }),
    ...(options.terrains === undefined ? {} : { terrains: options.terrains }),
    ...(options.comptes === undefined ? {} : { comptes: options.comptes }),
    ...(options.version === undefined ? {} : { version: options.version }),
    ...(options.surveillance === undefined ? {} : { surveillance: options.surveillance }),
  });

  return {
    http,
    io,
    jeu,
    fermer: async () => {
      options.surveillance?.arreter();
      jeu.fermer();
      // Plus aucune partie ne peut se terminer; celles qui viennent de le faire
      // finissent d'ecrire leurs resultats avant que la base ne soit refermee.
      await jeu.enregistrementsTermines();

      // LE SERVEUR CESSE D'ACCEPTER DES CONNEXIONS AVANT DE COUPER CELLES DU JEU. Depuis
      // l'etape 2.6, une page qui perd son lien le rouvre aussitot: elle ne doit pas
      // retrouver un serveur qui s'en va.
      const ecouteFermee = new Promise<void>((resoudre) => {
        http.close(() => {
          resoudre();
        });
      });

      // Socket.IO coupe aussitot les connexions du jeu, puis attend, lui aussi, que le
      // serveur HTTP ait ferme toutes les siennes: on ne l'attend donc pas ici.
      const jeuFerme = io.close();

      // PUIS CE QUI RESTE OUVERT EST FERME, une fois les reponses en cours parties, dans
      // la limite du delai de grace. Un navigateur ouvre des connexions d'avance, sans y
      // envoyer de requete, d'autant plus qu'une page rouvre souvent son lien: le
      // serveur HTTP attendrait qu'elles expirent, une minute, et l'arret d'une mise en
      // ligne avec lui (constate a l'etape 2.6).
      await attendreAuPlus([...reponsesEnCours], DELAI_DE_GRACE_A_L_ARRET_MS);

      for (const connexion of connexionsOuvertes) {
        connexion.destroy();
      }

      await Promise.all([jeuFerme, ecouteFermee]);
    },
  };
}

/** L'activite d'un serveur, telle que la route de sante la rend. */
function activiteDe(
  jeu: ServeurSocket | undefined,
  version: string | undefined,
): ActiviteDuServeur {
  const parties = jeu?.rooms.toutesLesRooms ?? [];
  const battement = jeu?.resumeDuBattement();

  return {
    version,
    parties: parties.length,
    joueurs: parties.reduce((total, partie) => total + partie.joueurs.length, 0),
    connexions: jeu?.nombreDeConnexions ?? 0,
    ...(battement === undefined ? {} : { battement }),
  };
}

/**
 * Monte un serveur et le fait ecouter.
 *
 * @param port Port d'ecoute. Zero demande au systeme d'en choisir un libre, ce
 *             dont les tests se servent, et jamais un port que fetch refuse.
 */
export async function demarrerServeur(
  port: number = PORT_PAR_DEFAUT,
  options: OptionsServeur = {},
): Promise<ServeurMonte> {
  const serveur = creerServeur(options);

  await ecouterSurUnPortPermis(
    serveur.http,
    port,
    options.adresseDEcoute === undefined ? {} : { hote: options.adresseDEcoute },
  );

  const surveillance = options.surveillance;

  if (surveillance === undefined || options.portDesMetriques === undefined) {
    return serveur;
  }

  // La route des metriques n'ecoute que l'interface locale, sur son propre port (etape 5.15).
  const metriques = await ouvrirLaRouteDesMetriques(options.portDesMetriques, surveillance);
  surveillance.demarrer();

  return {
    ...serveur,
    metriques,
    fermer: async () => {
      await Promise.all([serveur.fermer(), metriques.fermer()]);
    },
  };
}
