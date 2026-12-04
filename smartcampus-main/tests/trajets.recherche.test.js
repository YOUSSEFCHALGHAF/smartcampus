// SMARTC-9 [BF-MOB-02] Rechercher un trajet : un test (au moins) par critère
const { app, request, utilisateur, conducteur, dansJours, jourIso } = require('./helpers');
const { sequelize, Trajet } = require('../src/models');

let karim, amine, yasmine;
beforeAll(async () => {
  await sequelize.sync({ force: true });
  karim = await conducteur('Karim');
  amine = await conducteur('Amine');
  yasmine = await utilisateur('Yasmine');
});
beforeEach(() => Trajet.destroy({ where: {} }));
afterAll(() => sequelize.close());

function trajet(conducteurUser, heure, extra = {}) {
  return Trajet.create({
    conducteurId: conducteurUser.user.id,
    depart: 'Ariana Centre',
    arrivee: 'Campus Polytech',
    dateDepart: dansJours(1, heure),
    placesTotal: 3,
    placesDisponibles: 3,
    ...extra,
  });
}

const demain = () => jourIso(dansJours(1));
const chercher = (auth, query) => request(app).get('/api/trajets').query(query).set(auth);

describe('CA1 - trajets ouverts avec au moins une place, triés par heure', () => {
  test('résultats triés par heure, avec heure, places restantes et conducteur', async () => {
    await trajet(amine, '09:00', { placesDisponibles: 1 });
    await trajet(karim, '07:45');
    await trajet(karim, '08:15');

    const res = await chercher(yasmine.auth, { depart: 'ariana', arrivee: 'polytech', date: demain() });
    expect(res.status).toBe(200);
    const heures = res.body.trajets.map((t) => new Date(t.dateDepart).getHours() * 60 + new Date(t.dateDepart).getMinutes());
    expect(heures).toEqual([465, 495, 540]);
    expect(res.body.trajets[2]).toMatchObject({ placesDisponibles: 1, conducteur: { prenom: 'Amine', noteMoyenne: null } });
    expect(res.body.suggestion).toBeNull();
  });

  test('exclut les trajets complets, annulés, passés et ceux de l\'utilisateur lui-même', async () => {
    await trajet(karim, '08:00', { placesDisponibles: 0 });
    await trajet(karim, '08:00', { statut: 'ANNULE' });
    await Trajet.create({ conducteurId: karim.user.id, depart: 'Ariana', arrivee: 'Campus Polytech', dateDepart: new Date(Date.now() - 3600000), placesTotal: 2, placesDisponibles: 2 });
    await trajet(amine, '08:00');

    const res = await chercher(amine.auth, { depart: 'ariana' });
    expect(res.body.trajets).toHaveLength(0);
    const pourYasmine = await chercher(yasmine.auth, { depart: 'ariana' });
    expect(pourYasmine.body.trajets).toHaveLength(1);
  });

  test('filtre par heure : ±30 minutes autour de l\'heure demandée', async () => {
    await trajet(karim, '07:40');
    await trajet(karim, '08:20');
    await trajet(karim, '09:15');
    const res = await chercher(yasmine.auth, { depart: 'ariana', date: demain(), heure: '08:00' });
    expect(res.body.trajets).toHaveLength(2);
  });

  test('recherche insensible à la casse, sur une partie du nom', async () => {
    await trajet(karim, '08:00');
    const res = await chercher(yasmine.auth, { arrivee: 'CAMPUS' });
    expect(res.body.trajets).toHaveLength(1);
    const joker = await chercher(yasmine.auth, { arrivee: '%' });
    expect(joker.body.trajets).toHaveLength(1); // le joker est ignoré, pas d'injection
  });
});

describe('CA2 - aucun trajet : proposition d\'élargir l\'horaire de ±1 heure', () => {
  test('rien à ±30 min : suggestion, puis résultat avec tolérance 60', async () => {
    await trajet(karim, '08:50');
    const res = await chercher(yasmine.auth, { depart: 'ariana', date: demain(), heure: '08:00' });
    expect(res.body.trajets).toHaveLength(0);
    expect(res.body.suggestion).toMatchObject({ tolerance: 60 });
    expect(res.body.suggestion.message).toMatch(/±1 heure/);

    const elargie = await chercher(yasmine.auth, { depart: 'ariana', date: demain(), heure: '08:00', tolerance: 60 });
    expect(elargie.body.trajets).toHaveLength(1);
  });

  test('déjà à ±1 heure sans résultat : simple message', async () => {
    const res = await chercher(yasmine.auth, { depart: 'ariana', date: demain(), heure: '08:00', tolerance: 60 });
    expect(res.body.suggestion.tolerance).toBeUndefined();
    expect(res.body.suggestion.message).toMatch(/Aucun trajet/);
  });
});

describe('CA3 - réponse en moins de 2 secondes', () => {
  test('300 trajets en base : recherche < 2 s', async () => {
    const lignes = Array.from({ length: 300 }, (_, i) => ({
      conducteurId: i % 2 ? karim.user.id : amine.user.id,
      depart: i % 3 ? 'Ariana Centre' : 'La Marsa',
      arrivee: 'Campus Polytech',
      dateDepart: dansJours(1 + (i % 5), `0${6 + (i % 4)}:${String(i % 60).padStart(2, '0')}`),
      placesTotal: 3,
      placesDisponibles: 3,
    }));
    await Trajet.bulkCreate(lignes);
    const debut = Date.now();
    const res = await chercher(yasmine.auth, { depart: 'ariana', arrivee: 'campus' });
    expect(res.status).toBe(200);
    expect(Date.now() - debut).toBeLessThan(2000);
    expect(res.body.trajets.length).toBeGreaterThan(0);
  });
});

describe('Validations', () => {
  test.each([
    [{}, /au moins un lieu/],
    [{ depart: 'a', date: '10/12/2026' }, /Date invalide/],
    [{ depart: 'a', date: demain(), heure: '25:00' }, /Heure invalide/],
    [{ depart: 'a', heure: '08:00' }, /Indiquez la date/],
  ])('%o : 400', async (query, message) => {
    const res = await chercher(yasmine.auth, query);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
  });
});
