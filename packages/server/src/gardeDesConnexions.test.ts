import { LIMITES_CONNEXIONS } from '@neon-ninja/shared';
import { describe, expect, it } from 'vitest';

import {
  GardeDesConnexions,
  MOTIF_OUVERTURES_TROP_RAPIDES,
  MOTIF_TROP_DE_CONNEXIONS,
  origineAdmise,
} from './gardeDesConnexions.js';
import { creerHorlogeManuelle } from './horloge.js';

const LIMITES = { simultanees: 2, ouvertures: { parSeconde: 1, rafale: 3 } };

describe('GardeDesConnexions', () => {
  it("admet les connexions d'une adresse jusqu'a son plafond, puis refuse", () => {
    const garde = new GardeDesConnexions(LIMITES, creerHorlogeManuelle());

    for (let rang = 0; rang < LIMITES.simultanees; rang += 1) {
      expect(garde.admettre('a')).toEqual({ admise: true });
      garde.ouverte('a');
    }

    expect(garde.admettre('a')).toEqual({ admise: false, motif: MOTIF_TROP_DE_CONNEXIONS });
  });

  it("rend sa place a une adresse des qu'une de ses connexions se ferme", () => {
    const garde = new GardeDesConnexions(LIMITES, creerHorlogeManuelle());
    garde.ouverte('a');
    garde.ouverte('a');

    garde.fermee('a');

    expect(garde.admettre('a')).toEqual({ admise: true });
  });

  it('ne confond pas deux adresses', () => {
    const garde = new GardeDesConnexions(LIMITES, creerHorlogeManuelle());
    garde.ouverte('a');
    garde.ouverte('a');

    expect(garde.admettre('b')).toEqual({ admise: true });
  });

  it('refuse des ouvertures trop rapides, meme toutes refermees, puis les admet de nouveau', () => {
    const horloge = creerHorlogeManuelle();
    const garde = new GardeDesConnexions(LIMITES, horloge);

    for (let rang = 0; rang < LIMITES.ouvertures.rafale; rang += 1) {
      expect(garde.admettre('a').admise).toBe(true);
    }

    expect(garde.admettre('a')).toEqual({ admise: false, motif: MOTIF_OUVERTURES_TROP_RAPIDES });

    horloge.avancerDe(1000);

    expect(garde.admettre('a').admise).toBe(true);
  });

  it('ne consomme aucune ouverture pour une adresse deja pleine', () => {
    const garde = new GardeDesConnexions(
      { simultanees: 1, ouvertures: { parSeconde: 1 / 60, rafale: 2 } },
      creerHorlogeManuelle(),
    );
    expect(garde.admettre('a').admise).toBe(true);
    garde.ouverte('a');

    for (let rang = 0; rang < 10; rang += 1) {
      expect(garde.admettre('a').admise).toBe(false);
    }

    garde.fermee('a');

    expect(garde.admettre('a').admise).toBe(true);
  });

  it('oublie une adresse dont toutes les connexions sont fermees', () => {
    const garde = new GardeDesConnexions(LIMITES, creerHorlogeManuelle());
    garde.ouverte('a');
    garde.fermee('a');
    garde.fermee('a');

    expect(garde.nombreDAdresses).toBe(0);
  });

  it('laisse une soiree entre amis revenir ensemble apres un redemarrage', () => {
    const garde = new GardeDesConnexions(LIMITES_CONNEXIONS, creerHorlogeManuelle());

    for (let rang = 0; rang < LIMITES_CONNEXIONS.simultanees; rang += 1) {
      expect(garde.admettre('box').admise).toBe(true);
      garde.ouverte('box');
    }
  });
});

describe('origineAdmise', () => {
  const ORIGINES = ['https://ninja.exemple.fr'];

  it('admet tout sans origines autorisees', () => {
    expect(origineAdmise('https://ailleurs.exemple', 'jeu.exemple.fr', [])).toBe(true);
  });

  it("admet un client sans origine, qui n'est pas un navigateur", () => {
    expect(origineAdmise(undefined, 'jeu.exemple.fr', ORIGINES)).toBe(true);
  });

  it('admet une origine autorisee', () => {
    expect(origineAdmise('https://ninja.exemple.fr', 'jeu.exemple.fr', ORIGINES)).toBe(true);
  });

  it('admet la page servie par ce serveur lui-meme', () => {
    expect(origineAdmise('https://jeu.exemple.fr', 'jeu.exemple.fr', ORIGINES)).toBe(true);
  });

  it("refuse la page d'un autre site", () => {
    expect(origineAdmise('https://ailleurs.exemple', 'jeu.exemple.fr', ORIGINES)).toBe(false);
  });

  it('refuse une origine illisible, ou opaque', () => {
    expect(origineAdmise('pas une origine', 'jeu.exemple.fr', ORIGINES)).toBe(false);
    expect(origineAdmise('null', 'jeu.exemple.fr', ORIGINES)).toBe(false);
  });

  it('refuse une origine sans hote a comparer', () => {
    expect(origineAdmise('https://ailleurs.exemple', undefined, ORIGINES)).toBe(false);
  });
});
