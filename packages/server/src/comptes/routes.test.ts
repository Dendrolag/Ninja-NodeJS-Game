/**
 * Tests des routes HTTP des comptes, avec un service factice.
 *
 * Ces tests verifient la TRADUCTION: codes HTTP, en-tetes, corps, adresse du
 * demandeur, controle d'acces du navigateur. Ce que le service decide (mot de
 * passe, session, limites) est verifie contre une vraie base, dans
 * tests/base/authentification.test.ts.
 */

import type {
  CodeDeSecoursEmis,
  DefisDeLaSemaine,
  FicheJoueur,
  ListeDAmis,
  MaProgression,
  ProfilDuCompte,
  ReponseRefusee,
  SessionInscrite,
  SessionOuverte,
} from '@neon-ninja/shared';
import { ROUTES_COMPTES, adresseDeLaFiche } from '@neon-ninja/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { OptionsServeur, ServeurMonte } from '../serveur.js';
import { demarrerServeur } from '../serveur.js';
import type { MotifDeRefus, ReponseDeCompte, ServiceDeComptes } from './annuaire.js';

const JETON = 'J'.repeat(43);

const SESSION: SessionOuverte = { jeton: JETON, compte: { pseudo: 'Alice', niveau: 1 } };

const CODE: CodeDeSecoursEmis = { codeDeSecours: 'K7QM-3X9D-TP4W-8HNE' };

const SESSION_INSCRITE: SessionInscrite = { ...SESSION, ...CODE };

const PROGRESSION: MaProgression = {
  pseudo: 'Alice',
  niveau: 3,
  xpTotale: 2500,
  pieces: 40,
  pointsLigue: 12,
  inscritLe: '2026-09-11T10:00:00.000Z',
};

const STATISTIQUES: ProfilDuCompte['statistiques'] = {
  partiesJouees: 1,
  partiesAPlusieurs: 1,
  victoires: 1,
  modePrefere: 'classique',
  parMode: [
    { mode: 'classique', partiesJouees: 1, partiesAPlusieurs: 1, victoires: 1, meilleurScore: 30 },
  ],
};

const FICHE: FicheJoueur = {
  pseudo: 'Léa B.',
  inscritLe: '2026-09-11T10:00:00.000Z',
  niveau: 3,
  palier: 'bronze',
  statistiques: STATISTIQUES,
  relation: 'ami',
  succes: [],
  ensemble: { partiesEnsemble: 3, devant: 2, derriere: 1 },
};

const DEFIS: DefisDeLaSemaine = {
  semaine: '2026-10-05',
  finLe: '2026-10-11T22:00:00.000Z',
  defis: [{ id: 'trois-cartes', actuel: 1, seuil: 3, xp: 300, accompli: false }],
};

const AMIS: ListeDAmis = {
  amis: [{ pseudo: 'Bob', niveau: 2 }],
  recues: [{ pseudo: 'Léa B.', niveau: 4 }],
  envoyees: [],
  bloques: [],
};

const PROFIL: ProfilDuCompte = {
  ...PROGRESSION,
  statistiques: STATISTIQUES,
  dernieresParties: [
    {
      mode: 'classique',
      carte: 'map1',
      modeMiroir: false,
      placement: 1,
      nombreJoueurs: 3,
      points: 30,
      xpGagnee: 150,
      piecesGagnees: 15,
      variationPointsLigue: 20,
      termineeLe: '2026-09-11T12:00:00.000Z',
    },
  ],
  codeDeSecours: true,
  succes: [],
};

let serveur: ServeurMonte | undefined;

afterEach(async () => {
  await serveur?.fermer();
  serveur = undefined;
  vi.restoreAllMocks();
});

/** Monte un serveur et rend son adresse. */
async function monter(options: OptionsServeur): Promise<string> {
  serveur = await demarrerServeur(0, options);
  const adresse = serveur.http.address();

  if (typeof adresse !== 'object' || adresse === null) {
    throw new Error("Le serveur de test n'a pas d'adresse.");
  }

  return `http://127.0.0.1:${String(adresse.port)}`;
}

/** Une reponse acceptee du service. */
function acceptee<T>(valeur: T): ReponseDeCompte<T> {
  return { acceptee: true, valeur };
}

/** Un service dont chaque methode peut etre remplacee, et dont les appels sont notes. */
function serviceFactice(remplacements: Partial<ServiceDeComptes> = {}): ServiceDeComptes {
  return {
    inscrire: vi.fn(async () => acceptee(SESSION_INSCRITE)),
    connecter: vi.fn(async () => acceptee(SESSION)),
    deconnecter: vi.fn(async () => undefined),
    maProgression: vi.fn(async () => acceptee(PROGRESSION)),
    profil: vi.fn(async () => acceptee(PROFIL)),
    ficheJoueur: vi.fn(async () => acceptee(FICHE)),
    amis: vi.fn(async () => acceptee(AMIS)),
    gesteDAmitie: vi.fn(async () =>
      acceptee({ pseudo: 'Léa B.', relation: 'ami' as const, amis: AMIS }),
    ),
    choisirUnTitre: vi.fn(async () => acceptee({ titre: 'premier-pas' as const })),
    defis: vi.fn(async () => acceptee(DEFIS)),
    changerMotDePasse: vi.fn(async () => acceptee(CODE)),
    nouveauCodeDeSecours: vi.fn(async () => acceptee(CODE)),
    reinitialiser: vi.fn(async () => acceptee(SESSION_INSCRITE)),
    compteDeSession: vi.fn(async () => undefined),
    identiteDe: vi.fn(async () => undefined),
    pseudoDeCompte: vi.fn(async () => false),
    enregistrerFinDePartie: vi.fn(async () => []),
    surSessionsFermees: vi.fn(() => () => undefined),
    amisDe: vi.fn(async () => []),
    surAmitiesChangees: vi.fn(() => () => undefined),
    ...remplacements,
  };
}

/** Une reponse refusee du service, pour ce motif. */
function refusDuService(motif: MotifDeRefus) {
  return vi.fn(async () => ({
    acceptee: false as const,
    motif,
    erreurs: [{ champ: motif, motif: 'refuse' }],
  }));
}

/** Ce qu'une requete a rendu. */
interface Reponse {
  readonly statut: number;
  readonly corps: unknown;
  readonly entetes: Headers;
}

/** Envoie une requete et lit sa reponse. */
async function requete(
  url: string,
  chemin: string,
  options: {
    readonly methode?: string;
    readonly corps?: string;
    readonly entetes?: Record<string, string>;
  } = {},
): Promise<Reponse> {
  const reponse = await fetch(`${url}${chemin}`, {
    method: options.methode ?? 'POST',
    headers: {
      ...(options.corps === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...options.entetes,
    },
    ...(options.corps === undefined ? {} : { body: options.corps }),
  });
  const texte = await reponse.text();

  return {
    statut: reponse.status,
    corps: texte === '' ? undefined : (JSON.parse(texte) as unknown),
    entetes: reponse.headers,
  };
}

/** Le premier motif d'un refus. */
function premierChamp(corps: unknown): string | undefined {
  return (corps as ReponseRefusee).erreurs[0]?.champ;
}

describe('un serveur sans comptes', () => {
  it('repond que les comptes sont indisponibles, sur chaque route', async () => {
    const url = await monter({});

    const inscription = await requete(url, ROUTES_COMPTES.inscription, { corps: '{}' });
    const moi = await requete(url, ROUTES_COMPTES.moi, { methode: 'GET' });
    const reinitialisation = await requete(url, ROUTES_COMPTES.reinitialisation, { corps: '{}' });

    expect(inscription.statut).toBe(503);
    expect(premierChamp(inscription.corps)).toBe('comptes');
    expect(moi.statut).toBe(503);
    expect(reinitialisation.statut).toBe(503);
  });
});

describe('inscription et connexion', () => {
  it('rend 201 et la session a une inscription acceptee, en passant le corps au service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const reponse = await requete(url, ROUTES_COMPTES.inscription, {
      corps: JSON.stringify({ pseudo: 'Alice', motDePasse: 'secret123' }),
    });

    expect(reponse.statut).toBe(201);
    expect(reponse.corps).toEqual(SESSION_INSCRITE);
    expect(reponse.entetes.get('cache-control')).toBe('no-store');
    expect(service.inscrire).toHaveBeenCalledWith(
      { pseudo: 'Alice', motDePasse: 'secret123' },
      expect.any(String),
    );
  });

  it('rend 200 et la session a une connexion acceptee', async () => {
    const url = await monter({ comptes: serviceFactice() });

    const reponse = await requete(url, ROUTES_COMPTES.connexion, { corps: '{}' });

    expect(reponse.statut).toBe(200);
    expect(reponse.corps).toEqual(SESSION);
  });

  it('traduit chaque motif de refus en son code', async () => {
    const refus = (motif: 'demandeInvalide' | 'pseudoPris' | 'identifiantsIncorrects') =>
      vi.fn(async () => ({
        acceptee: false as const,
        motif,
        erreurs: [{ champ: motif, motif: 'refuse' }],
      }));

    const url = await monter({
      comptes: serviceFactice({
        inscrire: refus('pseudoPris'),
        connecter: refus('identifiantsIncorrects'),
      }),
    });

    const inscription = await requete(url, ROUTES_COMPTES.inscription, { corps: '{}' });
    const connexion = await requete(url, ROUTES_COMPTES.connexion, { corps: '{}' });

    expect([inscription.statut, premierChamp(inscription.corps)]).toEqual([409, 'pseudoPris']);
    expect([connexion.statut, premierChamp(connexion.corps)]).toEqual([
      401,
      'identifiantsIncorrects',
    ]);

    await serveur?.fermer();
    const autre = await monter({ comptes: serviceFactice({ inscrire: refus('demandeInvalide') }) });
    expect((await requete(autre, ROUTES_COMPTES.inscription, { corps: '{}' })).statut).toBe(400);
  });

  it('dit dans combien de secondes reessayer apres trop de tentatives', async () => {
    const url = await monter({
      comptes: serviceFactice({
        connecter: vi.fn(async () => ({
          acceptee: false as const,
          motif: 'tropDeTentatives' as const,
          erreurs: [{ champ: 'tentatives', motif: 'Trop de tentatives.' }],
          reessayerDansMs: 42_100,
        })),
      }),
    });

    const reponse = await requete(url, ROUTES_COMPTES.connexion, { corps: '{}' });

    expect(reponse.statut).toBe(429);
    expect(reponse.entetes.get('retry-after')).toBe('43');
  });

  it('refuse un corps illisible ou trop gros sans deranger le service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const illisible = await requete(url, ROUTES_COMPTES.connexion, { corps: '{pas du json' });
    const tropGros = await requete(url, ROUTES_COMPTES.inscription, {
      corps: JSON.stringify({ pseudo: 'Alice', motDePasse: 'a'.repeat(10_000) }),
    });

    expect(illisible.statut).toBe(400);
    expect(tropGros.statut).toBe(413);
    expect(service.connecter).not.toHaveBeenCalled();
    expect(service.inscrire).not.toHaveBeenCalled();
  });

  it('cache le detail d une panne au demandeur, et la journalise', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const url = await monter({
      comptes: serviceFactice({
        inscrire: vi.fn(async () => {
          throw new Error('detail interne de la base');
        }),
      }),
    });

    const reponse = await requete(url, ROUTES_COMPTES.inscription, { corps: '{}' });

    expect(reponse.statut).toBe(500);
    expect(JSON.stringify(reponse.corps)).not.toContain('detail interne');
    expect(journal).toHaveBeenCalled();
  });

  it('repond en JSON a une adresse inconnue des comptes', async () => {
    const url = await monter({ comptes: serviceFactice() });

    const reponse = await requete(url, '/api/comptes/inconnue', { methode: 'GET' });

    expect(reponse.statut).toBe(404);
    expect(premierChamp(reponse.corps)).toBe('route');
  });
});

describe('routes reservees a une session', () => {
  it('refusent une demande sans jeton, ou avec un jeton mal forme, sans deranger le service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const sansJeton = await requete(url, ROUTES_COMPTES.moi, { methode: 'GET' });
    const malForme = await requete(url, ROUTES_COMPTES.moi, {
      methode: 'GET',
      entetes: { Authorization: 'Bearer trop-court' },
    });
    const autreForme = await requete(url, ROUTES_COMPTES.deconnexion, {
      entetes: { Authorization: `Basic ${JETON}` },
    });

    for (const reponse of [sansJeton, malForme, autreForme]) {
      expect(reponse.statut).toBe(401);
      expect(reponse.entetes.get('www-authenticate')).toBe('Bearer');
    }
    expect(service.maProgression).not.toHaveBeenCalled();
    expect(service.deconnecter).not.toHaveBeenCalled();
  });

  it('rendent la progression et ferment la session de qui presente son jeton', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });
    const entetes = { Authorization: `Bearer ${JETON}` };

    const moi = await requete(url, ROUTES_COMPTES.moi, { methode: 'GET', entetes });
    const deconnexion = await requete(url, ROUTES_COMPTES.deconnexion, { entetes });

    expect([moi.statut, moi.corps]).toEqual([200, PROGRESSION]);
    expect(service.maProgression).toHaveBeenCalledWith(JETON);
    expect(deconnexion.statut).toBe(204);
    expect(service.deconnecter).toHaveBeenCalledWith(JETON);
  });

  it('rendent le profil a qui presente son jeton, et le refusent sans deranger le service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const profil = await requete(url, ROUTES_COMPTES.profil, {
      methode: 'GET',
      entetes: { Authorization: `Bearer ${JETON}` },
    });
    const sansJeton = await requete(url, ROUTES_COMPTES.profil, { methode: 'GET' });

    expect([profil.statut, profil.corps]).toEqual([200, PROFIL]);
    expect(profil.entetes.get('cache-control')).toBe('no-store');
    expect(sansJeton.statut).toBe(401);
    expect(service.profil).toHaveBeenCalledTimes(1);
    expect(service.profil).toHaveBeenCalledWith(JETON);
  });

  it('rendent les defis de la semaine a qui presente son jeton (etape 3.10)', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const defis = await requete(url, ROUTES_COMPTES.defis, {
      methode: 'GET',
      entetes: { Authorization: `Bearer ${JETON}` },
    });
    const sansJeton = await requete(url, ROUTES_COMPTES.defis, { methode: 'GET' });

    expect([defis.statut, defis.corps]).toEqual([200, DEFIS]);
    expect(defis.entetes.get('cache-control')).toBe('no-store');
    expect(sansJeton.statut).toBe(401);
    expect(service.defis).toHaveBeenCalledTimes(1);
    expect(service.defis).toHaveBeenCalledWith(JETON);
  });

  it('traduisent une session absente en 401', async () => {
    const url = await monter({
      comptes: serviceFactice({
        maProgression: vi.fn(async () => ({
          acceptee: false as const,
          motif: 'sessionAbsente' as const,
          erreurs: [{ champ: 'session', motif: 'Session absente.' }],
        })),
      }),
    });

    const reponse = await requete(url, ROUTES_COMPTES.moi, {
      methode: 'GET',
      entetes: { Authorization: `Bearer ${JETON}` },
    });

    expect(reponse.statut).toBe(401);
    expect(reponse.entetes.get('www-authenticate')).toBe('Bearer');
  });
});

describe('fiche d un joueur (etape 3.5)', () => {
  const entetes = { Authorization: `Bearer ${JETON}` };

  it('rend la fiche a qui presente son jeton, en passant le pseudo relu au service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const reponse = await requete(url, adresseDeLaFiche('Léa B.'), { methode: 'GET', entetes });

    expect([reponse.statut, reponse.corps]).toEqual([200, FICHE]);
    expect(reponse.entetes.get('cache-control')).toBe('no-store');
    expect(service.ficheJoueur).toHaveBeenCalledWith(JETON, 'Léa B.');
  });

  it('ne sort pas de sa route pour un pseudo fait de points', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const reponse = await requete(url, adresseDeLaFiche('..'), { methode: 'GET', entetes });

    expect(reponse.statut).toBe(200);
    expect(service.ficheJoueur).toHaveBeenCalledWith(JETON, '..');
  });

  it('laisse au service un pseudo absent ou repete, qu il refusera', async () => {
    const service = serviceFactice({ ficheJoueur: refusDuService('demandeInvalide') });
    const url = await monter({ comptes: service });

    const absent = await requete(url, ROUTES_COMPTES.joueur, { methode: 'GET', entetes });
    const repete = await requete(url, `${ROUTES_COMPTES.joueur}?pseudo=a&pseudo=b`, {
      methode: 'GET',
      entetes,
    });

    expect([absent.statut, repete.statut]).toEqual([400, 400]);
    expect(service.ficheJoueur).toHaveBeenNthCalledWith(1, JETON, undefined);
    expect(service.ficheJoueur).toHaveBeenNthCalledWith(2, JETON, ['a', 'b']);
  });

  it('refuse sans jeton, sans deranger le service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const reponse = await requete(url, adresseDeLaFiche('Alice'), { methode: 'GET' });

    expect(reponse.statut).toBe(401);
    expect(reponse.entetes.get('www-authenticate')).toBe('Bearer');
    expect(service.ficheJoueur).not.toHaveBeenCalled();
  });

  it('traduit un pseudo sans compte en 404, et trop de lectures en 429', async () => {
    const url = await monter({
      comptes: serviceFactice({ ficheJoueur: refusDuService('joueurInconnu') }),
    });

    const inconnu = await requete(url, adresseDeLaFiche('Personne'), { methode: 'GET', entetes });

    expect([inconnu.statut, premierChamp(inconnu.corps)]).toEqual([404, 'joueurInconnu']);

    await serveur?.fermer();
    const autre = await monter({
      comptes: serviceFactice({ ficheJoueur: refusDuService('tropDeTentatives') }),
    });
    expect(
      (await requete(autre, adresseDeLaFiche('Alice'), { methode: 'GET', entetes })).statut,
    ).toBe(429);
  });

  it('repond que les comptes sont indisponibles sur un serveur sans base', async () => {
    const url = await monter({});

    expect(
      (await requete(url, adresseDeLaFiche('Alice'), { methode: 'GET', entetes })).statut,
    ).toBe(503);
  });
});

describe('amis (etape 3.6)', () => {
  const entetes = { Authorization: `Bearer ${JETON}` };

  it('rend la liste a qui presente son jeton', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const reponse = await requete(url, ROUTES_COMPTES.amis, { methode: 'GET', entetes });

    expect([reponse.statut, reponse.corps]).toEqual([200, AMIS]);
    expect(reponse.entetes.get('cache-control')).toBe('no-store');
    expect(service.amis).toHaveBeenCalledWith(JETON);
  });

  it('passe le geste au service, et rend la relation et la liste', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const reponse = await requete(url, ROUTES_COMPTES.amis, {
      corps: JSON.stringify({ geste: 'accepter', pseudo: 'Léa B.' }),
      entetes,
    });

    expect([reponse.statut, reponse.corps]).toEqual([
      200,
      { pseudo: 'Léa B.', relation: 'ami', amis: AMIS },
    ]);
    expect(service.gesteDAmitie).toHaveBeenCalledWith(JETON, {
      geste: 'accepter',
      pseudo: 'Léa B.',
    });
  });

  it('refusent sans jeton, sans deranger le service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const liste = await requete(url, ROUTES_COMPTES.amis, { methode: 'GET' });
    const geste = await requete(url, ROUTES_COMPTES.amis, { corps: '{}' });

    expect([liste.statut, geste.statut]).toEqual([401, 401]);
    expect(geste.entetes.get('www-authenticate')).toBe('Bearer');
    expect(service.amis).not.toHaveBeenCalled();
    expect(service.gesteDAmitie).not.toHaveBeenCalled();
  });

  it('traduisent chaque refus du geste en son code', async () => {
    const attendus = [
      ['demandeInvalide', 400],
      ['sessionAbsente', 401],
      ['joueurInconnu', 404],
      ['gesteImpossible', 409],
      ['tropDeTentatives', 429],
    ] as const;

    for (const [motif, statut] of attendus) {
      await serveur?.fermer();
      const url = await monter({
        comptes: serviceFactice({ gesteDAmitie: refusDuService(motif) }),
      });

      const reponse = await requete(url, ROUTES_COMPTES.amis, { corps: '{}', entetes });

      expect([motif, reponse.statut]).toEqual([motif, statut]);
    }
  });

  it('repondent que les comptes sont indisponibles sur un serveur sans base', async () => {
    const url = await monter({});

    expect((await requete(url, ROUTES_COMPTES.amis, { methode: 'GET', entetes })).statut).toBe(503);
    expect((await requete(url, ROUTES_COMPTES.amis, { corps: '{}', entetes })).statut).toBe(503);
  });
});

describe('titre (etape 3.9)', () => {
  const entetes = { Authorization: `Bearer ${JETON}` };

  it('passe le choix au service, et rend le titre porte', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const reponse = await requete(url, ROUTES_COMPTES.titre, {
      corps: JSON.stringify({ titre: 'premier-pas' }),
      entetes,
    });

    expect([reponse.statut, reponse.corps]).toEqual([200, { titre: 'premier-pas' }]);
    expect(reponse.entetes.get('cache-control')).toBe('no-store');
    expect(service.choisirUnTitre).toHaveBeenCalledWith(JETON, { titre: 'premier-pas' });
  });

  it('refuse sans jeton, sans deranger le service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const reponse = await requete(url, ROUTES_COMPTES.titre, { corps: '{"titre":null}' });

    expect(reponse.statut).toBe(401);
    expect(reponse.entetes.get('www-authenticate')).toBe('Bearer');
    expect(service.choisirUnTitre).not.toHaveBeenCalled();
  });

  it('traduit chaque refus du choix en son code', async () => {
    const attendus = [
      ['demandeInvalide', 400],
      ['sessionAbsente', 401],
      ['succesNonObtenu', 409],
    ] as const;

    for (const [motif, statut] of attendus) {
      await serveur?.fermer();
      const url = await monter({
        comptes: serviceFactice({ choisirUnTitre: refusDuService(motif) }),
      });

      const reponse = await requete(url, ROUTES_COMPTES.titre, { corps: '{}', entetes });

      expect([motif, reponse.statut]).toEqual([motif, statut]);
    }
  });

  it('repond que les comptes sont indisponibles sur un serveur sans base', async () => {
    const url = await monter({});

    expect((await requete(url, ROUTES_COMPTES.titre, { corps: '{}', entetes })).statut).toBe(503);
  });
});

describe('gestion du mot de passe (etape 3.4)', () => {
  const entetes = { Authorization: `Bearer ${JETON}` };

  it('changent le mot de passe et emettent un code pour qui presente son jeton', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const changement = await requete(url, ROUTES_COMPTES.motDePasse, {
      corps: JSON.stringify({ motDePasse: 'ancien', nouveauMotDePasse: 'nouveau123' }),
      entetes,
    });
    const code = await requete(url, ROUTES_COMPTES.codeDeSecours, {
      corps: JSON.stringify({ motDePasse: 'ancien' }),
      entetes,
    });

    expect([changement.statut, changement.corps]).toEqual([200, CODE]);
    expect(changement.entetes.get('cache-control')).toBe('no-store');
    expect(service.changerMotDePasse).toHaveBeenCalledWith(
      JETON,
      { motDePasse: 'ancien', nouveauMotDePasse: 'nouveau123' },
      expect.any(String),
    );
    expect([code.statut, code.corps]).toEqual([200, CODE]);
    expect(service.nouveauCodeDeSecours).toHaveBeenCalledWith(
      JETON,
      { motDePasse: 'ancien' },
      expect.any(String),
    );
  });

  it('refusent le changement et le code sans jeton, sans deranger le service', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    const changement = await requete(url, ROUTES_COMPTES.motDePasse, { corps: '{}' });
    const code = await requete(url, ROUTES_COMPTES.codeDeSecours, {
      corps: '{}',
      entetes: { Authorization: 'Bearer trop-court' },
    });

    for (const reponse of [changement, code]) {
      expect(reponse.statut).toBe(401);
      expect(reponse.entetes.get('www-authenticate')).toBe('Bearer');
    }
    expect(service.changerMotDePasse).not.toHaveBeenCalled();
    expect(service.nouveauCodeDeSecours).not.toHaveBeenCalled();
  });

  it('traduisent un mot de passe actuel faux en 403, sans demander de s authentifier', async () => {
    const url = await monter({
      comptes: serviceFactice({
        changerMotDePasse: refusDuService('motDePasseIncorrect'),
        nouveauCodeDeSecours: refusDuService('motDePasseIncorrect'),
      }),
    });

    const changement = await requete(url, ROUTES_COMPTES.motDePasse, { corps: '{}', entetes });
    const code = await requete(url, ROUTES_COMPTES.codeDeSecours, { corps: '{}', entetes });

    for (const reponse of [changement, code]) {
      expect(reponse.statut).toBe(403);
      expect(reponse.entetes.get('www-authenticate')).toBeNull();
    }
  });

  it('reinitialisent sans jeton, et rendent la session et le code', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });
    const demande = { pseudo: 'Alice', codeDeSecours: CODE.codeDeSecours, nouveauMotDePasse: 'x' };

    const reponse = await requete(url, ROUTES_COMPTES.reinitialisation, {
      corps: JSON.stringify(demande),
    });

    expect([reponse.statut, reponse.corps]).toEqual([200, SESSION_INSCRITE]);
    expect(service.reinitialiser).toHaveBeenCalledWith(demande, expect.any(String));
  });

  it('traduisent un code refuse en 401, et trop de tentatives en 429', async () => {
    const url = await monter({
      comptes: serviceFactice({ reinitialiser: refusDuService('identifiantsIncorrects') }),
    });

    const refus = await requete(url, ROUTES_COMPTES.reinitialisation, { corps: '{}' });

    expect([refus.statut, premierChamp(refus.corps)]).toEqual([401, 'identifiantsIncorrects']);

    await serveur?.fermer();
    const autre = await monter({
      comptes: serviceFactice({ reinitialiser: refusDuService('tropDeTentatives') }),
    });
    expect((await requete(autre, ROUTES_COMPTES.reinitialisation, { corps: '{}' })).statut).toBe(
      429,
    );
  });
});

describe('controle d acces du navigateur', () => {
  const ORIGINE = 'https://jeu.exemple.fr';

  it('autorise une origine de la liste, et elle seule', async () => {
    const url = await monter({ comptes: serviceFactice(), originesAutorisees: [ORIGINE] });

    const autorisee = await requete(url, ROUTES_COMPTES.connexion, {
      methode: 'OPTIONS',
      entetes: { Origin: ORIGINE, 'Access-Control-Request-Method': 'POST' },
    });
    const etrangere = await requete(url, ROUTES_COMPTES.connexion, {
      methode: 'OPTIONS',
      entetes: { Origin: 'https://ailleurs.exemple', 'Access-Control-Request-Method': 'POST' },
    });

    expect(autorisee.statut).toBe(204);
    expect(autorisee.entetes.get('access-control-allow-origin')).toBe(ORIGINE);
    expect(autorisee.entetes.get('access-control-allow-headers')).toContain('Authorization');
    expect(etrangere.entetes.get('access-control-allow-origin')).toBeNull();
  });

  it('n autorise jamais l envoi de cookies: la session est un jeton', async () => {
    const url = await monter({ comptes: serviceFactice(), originesAutorisees: [ORIGINE] });

    const reponse = await requete(url, ROUTES_COMPTES.connexion, {
      corps: '{}',
      entetes: { Origin: ORIGINE },
    });

    expect(reponse.entetes.get('access-control-allow-origin')).toBe(ORIGINE);
    expect(reponse.entetes.get('access-control-allow-credentials')).toBeNull();
  });
});

describe('adresse du demandeur', () => {
  it('ignore X-Forwarded-For sans mandataire de confiance', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service });

    await requete(url, ROUTES_COMPTES.connexion, {
      corps: '{}',
      entetes: { 'X-Forwarded-For': '203.0.113.7' },
    });

    expect(service.connecter).toHaveBeenCalledWith({}, expect.not.stringContaining('203.0.113.7'));
  });

  it('lit l adresse transmise par un mandataire de confiance', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service, mandatairesDeConfiance: 1 });

    await requete(url, ROUTES_COMPTES.connexion, {
      corps: '{}',
      entetes: { 'X-Forwarded-For': '203.0.113.7' },
    });

    expect(service.connecter).toHaveBeenCalledWith({}, '203.0.113.7');
  });

  it('rend une adresse IPv6 sous la cle de son reseau de 64 bits', async () => {
    const service = serviceFactice();
    const url = await monter({ comptes: service, mandatairesDeConfiance: 1 });

    await requete(url, ROUTES_COMPTES.connexion, {
      corps: '{}',
      entetes: { 'X-Forwarded-For': '2001:db8:1:2:aaaa:bbbb:cccc:dddd' },
    });

    expect(service.connecter).toHaveBeenCalledWith({}, '2001:db8:1:2::/64');
  });
});
