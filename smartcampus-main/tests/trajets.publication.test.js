// SMARTC-8 [BF-MOB-01] Publier un trajet : un test (au moins) par critère
const { app, request, conducteur, dansJours, publier } = require('./helpers');
const { sequelize, Trajet } = require('../src/models');

let karim, passager;
beforeAll(async () => {
  await sequelize.sync({ force: true });
  karim = await conducteur('Karim');
  passager = await conducteur('Yasmine');
});
beforeEach(() => Trajet.destroy({ where: {} }));
afterAll(() => sequelize.close());

describe('CA1 - données valides : trajet « Ouvert » visible dans la recherche', () => {
  test('201, statut OUVERT, places disponibles = places proposées', async () => {
    const res = await publier(karim.auth, { places: 3, distanceKm: 18.5 });
    expect(res.status).toBe(201);
    expect(res.body.trajets).toHaveLength(1);
    expect(res.body.trajets[0]).toMatchObject({
      depart: 'Ariana',
      arrivee: 'Campus Polytech',
      statut: 'OUVERT',
      placesTotal: 3,
      placesDisponibles: 3,
      distanceKm: 18.5,
      conducteurId: karim.user.id,
    });
  });

  test('le trajet publié apparaît dans la recherche d\'un autre usager', async () => {
    await publier(karim.auth);
    const res = await request(app).get('/api/trajets').query({ depart: 'ariana' }).set(passager.auth);
    expect(res.body.trajets).toHaveLength(1);
    expect(res.body.trajets[0].conducteur.prenom).toBe('Karim');
  });
});

describe('CA2 - places hors 1-4 ou départ dans moins d\'une heure : refus', () => {
  test.each([0, 5, 2.5, 'deux'])('places = %p : 400', async (places) => {
    const res = await publier(karim.auth, { places });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/entre 1 et 4/);
  });

  test('départ dans 30 minutes : 400 (RG-MOB-03)', async () => {
    const bientot = new Date(Date.now() + 30 * 60 * 1000);
    const res = await publier(karim.auth, { dateDepart: bientot.toISOString() });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/1 heure/);
    expect(await Trajet.count()).toBe(0);
  });

  test('départ dans 2 heures : accepté', async () => {
    const res = await publier(karim.auth, { dateDepart: new Date(Date.now() + 2 * 3600 * 1000).toISOString() });
    expect(res.status).toBe(201);
  });
});

describe('CA3 - trajet régulier : une occurrence par jour choisi sur 4 semaines', () => {
  test('lundi, mercredi et vendredi : 12 occurrences, même heure, même groupe', async () => {
    const res = await publier(karim.auth, {
      regulier: true,
      jours: [1, 3, 5],
      dateDepart: dansJours(1, '07:30').toISOString(),
    });
    expect(res.status).toBe(201);
    const trajets = res.body.trajets;
    expect(trajets).toHaveLength(12);
    const groupes = new Set(trajets.map((t) => t.groupeId));
    expect(groupes.size).toBe(1);
    trajets.forEach((t) => {
      const d = new Date(t.dateDepart);
      expect([1, 3, 5]).toContain(d.getDay());
      expect(d.getHours()).toBe(7);
      expect(d.getMinutes()).toBe(30);
      expect(t.regulier).toBe(true);
    });
    // Toutes les occurrences sont dans les 4 semaines
    const derniere = Math.max(...trajets.map((t) => new Date(t.dateDepart).getTime()));
    expect(derniere - new Date(trajets[0].dateDepart).getTime()).toBeLessThan(28 * 24 * 3600 * 1000);
  });

  test('trajet régulier sans jour choisi : 400', async () => {
    const res = await publier(karim.auth, { regulier: true, jours: [] });
    expect(res.status).toBe(400);
  });

  test('jour invalide (8) : 400', async () => {
    const res = await publier(karim.auth, { regulier: true, jours: [8] });
    expect(res.status).toBe(400);
  });
});

describe('Validations complémentaires', () => {
  test.each([
    [{ depart: '' }, /obligatoires/],
    [{ arrivee: 'ariana' }, /différents/],
    [{ dateDepart: 'demain' }, /invalides/],
    [{ distanceKm: -3 }, /Distance/],
  ])('%o : 400', async (champs, message) => {
    const res = await publier(karim.auth, champs);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
  });

  test('« Mes trajets » liste les trajets publiés', async () => {
    await publier(karim.auth);
    const res = await request(app).get('/api/trajets/mes').set(karim.auth);
    expect(res.status).toBe(200);
    expect(res.body.trajets).toHaveLength(1);
    expect(res.body.trajets[0].reservations).toEqual([]);
  });

  test('détail d\'un trajet ; trajet inconnu : 404', async () => {
    const { body } = await publier(karim.auth);
    const res = await request(app).get(`/api/trajets/${body.trajets[0].id}`).set(passager.auth);
    expect(res.status).toBe(200);
    expect(res.body.conducteur.vehicule.marque).toBe('Peugeot');
    expect((await request(app).get('/api/trajets/9999').set(passager.auth)).status).toBe(404);
  });
});
