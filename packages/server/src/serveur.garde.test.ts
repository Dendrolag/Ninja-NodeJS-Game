/**
 * Tests de la garde a l'entree des connexions du jeu (audit de securite du 19 novembre
 * 2026), sur un vrai serveur et de vrais clients Socket.IO.
 *
 * Ce qu'ils protegent: une meme adresse ne tient pas plus de connexions que permis, et
 * retrouve sa place quand une se ferme; une page d'un autre site ne joint pas le jeu,
 * celle de l'origine autorisee si; l'adresse comptee est celle que le mandataire de
 * confiance a vue; un message geant ferme sa connexion au lieu d'etre lu.
 */

import { io as connecterClient } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';

import type { OptionsServeur, ServeurMonte } from './serveur.js';
import { TAILLE_MAXIMALE_D_UN_MESSAGE, demarrerServeur } from './serveur.js';

let serveur: ServeurMonte | undefined;
const clients: Socket[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.disconnect();
  }

  await serveur?.fermer();
  serveur = undefined;
});

/** Monte un serveur, et rend son adresse. */
async function monter(options: OptionsServeur): Promise<string> {
  serveur = await demarrerServeur(0, options);
  const adresse = serveur.http.address();

  if (typeof adresse !== 'object' || adresse === null) {
    throw new Error("Le serveur de test n'a pas d'adresse.");
  }

  return `http://127.0.0.1:${String(adresse.port)}`;
}

/** Ce qu'il advient d'une connexion: ouverte, ou refusee avec ce message. */
async function ouvrir(
  url: string,
  entetes: Record<string, string> = {},
): Promise<{ readonly client: Socket; readonly ouverte: boolean; readonly erreur?: string }> {
  const client = connecterClient(url, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    extraHeaders: entetes,
  });
  clients.push(client);

  return new Promise((resoudre) => {
    client.once('connect', () => {
      resoudre({ client, ouverte: true });
    });
    client.once('connect_error', (erreur) => {
      resoudre({ client, ouverte: false, erreur: erreur.message });
    });
  });
}

/** Attend que le serveur ait vu se fermer toutes les connexions sauf celles-ci. */
async function attendreLesFermetures(restantes: number): Promise<void> {
  for (let essai = 0; essai < 100; essai += 1) {
    if (serveur?.io.engine.clientsCount === restantes) {
      return;
    }

    await new Promise((resoudre) => setTimeout(resoudre, 10));
  }

  throw new Error('Le serveur n a pas vu les connexions se fermer.');
}

describe('la garde des connexions', () => {
  it("refuse une connexion de trop depuis la meme adresse, puis l'admet quand une place se libere", async () => {
    const url = await monter({
      limitesDeConnexion: { simultanees: 2, ouvertures: { parSeconde: 100, rafale: 100 } },
    });

    const premiere = await ouvrir(url);
    const seconde = await ouvrir(url);
    const troisieme = await ouvrir(url);

    expect(premiere.ouverte).toBe(true);
    expect(seconde.ouverte).toBe(true);
    expect(troisieme.ouverte).toBe(false);

    premiere.client.disconnect();
    await attendreLesFermetures(1);

    expect((await ouvrir(url)).ouverte).toBe(true);
  });

  it('refuse des ouvertures trop rapides depuis la meme adresse', async () => {
    const url = await monter({
      limitesDeConnexion: { simultanees: 100, ouvertures: { parSeconde: 1 / 60, rafale: 2 } },
    });

    expect((await ouvrir(url)).ouverte).toBe(true);
    expect((await ouvrir(url)).ouverte).toBe(true);
    expect((await ouvrir(url)).ouverte).toBe(false);
  });

  it("compte l'adresse que le mandataire de confiance a vue, pas celle du mandataire", async () => {
    const url = await monter({
      mandatairesDeConfiance: 1,
      limitesDeConnexion: { simultanees: 1, ouvertures: { parSeconde: 100, rafale: 100 } },
    });

    // Deux joueurs derriere le meme mandataire: deux adresses, deux places.
    expect((await ouvrir(url, { 'X-Forwarded-For': '198.51.100.1' })).ouverte).toBe(true);
    expect((await ouvrir(url, { 'X-Forwarded-For': '198.51.100.2' })).ouverte).toBe(true);
    // Le premier, de nouveau: sa place est prise.
    expect((await ouvrir(url, { 'X-Forwarded-For': '198.51.100.1' })).ouverte).toBe(false);
    // Une adresse inventee a gauche par le client ne lui donne pas une place de plus.
    expect((await ouvrir(url, { 'X-Forwarded-For': '203.0.113.9, 198.51.100.1' })).ouverte).toBe(
      false,
    );
  });

  it('compte un reseau IPv6 de 64 bits comme une seule adresse', async () => {
    const url = await monter({
      mandatairesDeConfiance: 1,
      limitesDeConnexion: { simultanees: 1, ouvertures: { parSeconde: 100, rafale: 100 } },
    });

    expect((await ouvrir(url, { 'X-Forwarded-For': '2001:db8:1:2::1' })).ouverte).toBe(true);
    expect((await ouvrir(url, { 'X-Forwarded-For': '2001:db8:1:2::2' })).ouverte).toBe(false);
  });
});

describe("l'origine des connexions", () => {
  it("refuse la page d'un autre site quand des origines sont autorisees", async () => {
    const url = await monter({ originesAutorisees: ['https://ninja.exemple.fr'] });

    expect((await ouvrir(url, { Origin: 'https://ailleurs.exemple' })).ouverte).toBe(false);
  });

  it("admet la page de l'origine autorisee, et un client sans origine", async () => {
    const url = await monter({ originesAutorisees: ['https://ninja.exemple.fr'] });

    expect((await ouvrir(url, { Origin: 'https://ninja.exemple.fr' })).ouverte).toBe(true);
    expect((await ouvrir(url)).ouverte).toBe(true);
  });
});

describe('la taille des messages', () => {
  it('ferme la connexion qui envoie un message plus gros que permis', async () => {
    const url = await monter({});
    const { client, ouverte } = await ouvrir(url);
    expect(ouverte).toBe(true);

    const fermee = new Promise<string>((resoudre) => {
      client.once('disconnect', (raison) => {
        resoudre(raison);
      });
    });

    client.emit('chat', { texte: 'x'.repeat(TAILLE_MAXIMALE_D_UN_MESSAGE + 1) });

    expect(await fermee).toBe('transport close');
  });
});
