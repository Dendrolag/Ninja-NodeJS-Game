import { describe, expect, it } from 'vitest';

import { adresseDuClient, cleDAdresse } from './adresses.js';

describe('adresseDuClient', () => {
  it("rend l'adresse directe sans mandataire de confiance, quel que soit l'en-tete", () => {
    expect(adresseDuClient('203.0.113.7', '6.6.6.6', 0)).toBe('203.0.113.7');
  });

  it("rend l'adresse directe sans en-tete", () => {
    expect(adresseDuClient('203.0.113.7', undefined, 1)).toBe('203.0.113.7');
  });

  it("croit le seul mandataire de confiance, comme Caddy qui remplace l'en-tete", () => {
    expect(adresseDuClient('127.0.0.1', '198.51.100.4', 1)).toBe('198.51.100.4');
  });

  it("ne croit jamais une adresse que le client a ecrite lui-meme a gauche de l'en-tete", () => {
    // Le client a envoye « 6.6.6.6 »; le mandataire a ajoute la vraie adresse a droite.
    expect(adresseDuClient('127.0.0.1', '6.6.6.6, 198.51.100.4', 1)).toBe('198.51.100.4');
  });

  it('compte les mandataires de droite a gauche, comme Express avec trust proxy a 3', () => {
    // Render: deux relais en 10., puis un mandataire local vu en ::1.
    expect(adresseDuClient('::1', '6.6.6.6, 198.51.100.4, 10.0.0.2, 10.0.0.3', 3)).toBe(
      '198.51.100.4',
    );
  });

  it("rend l'adresse la plus lointaine quand l'en-tete est plus court que les mandataires", () => {
    expect(adresseDuClient('::1', '10.0.0.3', 3)).toBe('10.0.0.3');
  });

  it("lit un en-tete repete comme un seul, dans l'ordre", () => {
    expect(adresseDuClient('127.0.0.1', ['6.6.6.6', '198.51.100.4'], 1)).toBe('198.51.100.4');
  });

  it('ignore les morceaux vides', () => {
    expect(adresseDuClient('127.0.0.1', '198.51.100.4, ,', 1)).toBe('198.51.100.4');
  });

  it('ne rend rien pour une connexion sans adresse', () => {
    expect(adresseDuClient(undefined, '198.51.100.4', 1)).toBeUndefined();
  });
});

describe('cleDAdresse', () => {
  it('garde une adresse IPv4 telle quelle', () => {
    expect(cleDAdresse('198.51.100.4')).toBe('198.51.100.4');
  });

  it('ramene une adresse IPv4 ecrite a la mode IPv6 a son adresse IPv4', () => {
    expect(cleDAdresse('::ffff:198.51.100.4')).toBe('198.51.100.4');
    expect(cleDAdresse('::FFFF:198.51.100.4')).toBe('198.51.100.4');
  });

  it('ramene toutes les adresses IPv6 d un meme reseau de 64 bits a une seule cle', () => {
    const cle = cleDAdresse('2001:db8:1:2:aaaa:bbbb:cccc:dddd');

    expect(cle).toBe('2001:db8:1:2::/64');
    expect(cleDAdresse('2001:0DB8:0001:0002::1')).toBe(cle);
    expect(cleDAdresse('2001:db8:1:2:ffff:ffff:ffff:ffff')).toBe(cle);
    expect(cleDAdresse('2001:db8:1:2::1%eth0')).toBe(cle);
  });

  it('distingue deux reseaux de 64 bits voisins', () => {
    expect(cleDAdresse('2001:db8:1:3::1')).not.toBe(cleDAdresse('2001:db8:1:2::1'));
  });

  it('developpe les zeros compresses avant le prefixe', () => {
    expect(cleDAdresse('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(cleDAdresse('::1')).toBe('0:0:0:0::/64');
    expect(cleDAdresse('::')).toBe('0:0:0:0::/64');
  });

  it('compte pour deux groupes une adresse IPv4 en fin d adresse IPv6', () => {
    expect(cleDAdresse('::a:b:c:d:1.2.3.4')).toBe('0:0:a:b::/64');
    expect(cleDAdresse('64:ff9b::198.51.100.4')).toBe('64:ff9b:0:0::/64');
  });

  it("rend tel quel un texte qui n'est pas une adresse", () => {
    expect(cleDAdresse('inconnue')).toBe('inconnue');
  });
});
