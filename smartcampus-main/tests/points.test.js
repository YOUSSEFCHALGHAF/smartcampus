// SMARTC-20 [BF-GAM-01] Gagner des points verts automatiquement : un test (au moins) par critère
const { app, request, utilisateur, conducteur } = require('./helpers');
const { sequelize, User, Trajet, Reservation, MouvementPoints } = require('../src/models');
const pointsService = require('../src/services/pointsService');

let karim, yasmine, amine;
beforeAll(async () => {
  await sequelize.sync({ force: true });
  karim = await conducteur('Karim');
  yasmine = await utilisateur('Yasmine');
  amine = await utilisateur('Amine');
});
beforeEach(async () => {
  await Reservation.destroy({ where: {} });
  await Trajet.destroy({ where: {} });
  await MouvementPoints.destroy({ where: {} });
  await User.update({ soldePoints: 0 }, { where: {} });
});
afterAll(() => sequelize.close());

/** Trajet terminé il y a `heures` heures avec les passagers donnés (réservations confirmées) */
async function trajetTermine(passagers, heures = 2) {
  const t = await Trajet.create({
    conducteurId: karim.user.id, depart: 'Ariana', arrivee: 'Campus',
    dateDepart: new Date(Date.now() - heures * 3600000), dureeMinutes: 60,
    placesTotal: 3, placesDisponibles: 3 - passagers.length,
  });
  const resas = [];
  for (const p of passagers) {
    // eslint-disable-next-line no-await-in-loop
    resas.push(await Reservation.create({ trajetId: t.id, passagerId: p.user.id, statut: 'CONFIRMEE' }));
  }
  return { t, resas };
}
const confirmer = (u, id) => request(app).post(`/api/reservations/${id}/confirmer-trajet`).set(u.auth);
const solde = async (u) => (await User.findByPk(u.user.id)).soldePoints;

describe('CA1 - trajet terminé et confirmé : +20 par passager au conducteur, +15 au passager', () => {
  test('deux passagers confirment : conducteur 40, passagers 15 chacun', async () => {
    const { t, resas } = await trajetTermine([yasmine, amine]);
    const res = await confirmer(yasmine, resas[0].id);
    expect(res.status).toBe(200);
    expect(res.body.gains).toEqual({ passager: 15, conducteur: 20 });
    await confirmer(amine, resas[1].id);

    expect(await solde(yasmine)).toBe(15);
    expect(await solde(amine)).toBe(15);
    expect(await solde(karim)).toBe(40);
    expect((await Trajet.findByPk(t.id)).statut).toBe('TERMINE');
    const { body } = await request(app).get('/api/points').set(karim.auth);
    expect(body.solde).toBe(40);
    expect(body.mouvements.map((m) => m.motif)).toEqual(['TRAJET_CONDUCTEUR', 'TRAJET_CONDUCTEUR']);
  });

  test('anti-fraude (RG-GAM-06) : pas de points avant la fin du trajet, ni deux fois, ni après 72 h', async () => {
    const enCours = await trajetTermine([yasmine], 0.5); // parti il y a 30 min, dure 60 min
    expect((await confirmer(yasmine, enCours.resas[0].id)).status).toBe(409);

    const fini = await trajetTermine([amine]);
    expect((await confirmer(amine, fini.resas[0].id)).status).toBe(200);
    expect((await confirmer(amine, fini.resas[0].id)).status).toBe(409);
    expect((await confirmer(yasmine, fini.resas[0].id)).status).toBe(404); // pas sa réservation

    const ancien = await trajetTermine([yasmine], 80);
    expect((await confirmer(yasmine, ancien.resas[0].id)).status).toBe(409);
  });

  test('sécurité : deux confirmations simultanées ne créditent les points qu\'une fois', async () => {
    const { resas } = await trajetTermine([yasmine]);
    const [a, b] = await Promise.all([confirmer(yasmine, resas[0].id), confirmer(yasmine, resas[0].id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await solde(yasmine)).toBe(15);
    expect(await solde(karim)).toBe(20);
    expect(await MouvementPoints.count({ where: { userId: yasmine.user.id } })).toBe(1);
  });

  test('sécurité : mouvements simultanés sur un même solde, aucun point perdu', async () => {
    await Promise.all(Array.from({ length: 6 }, (_, i) => pointsService.appliquer(yasmine.user.id, 'CHECKIN', `x${i}`)));
    expect(await solde(yasmine)).toBe(30);
  });

  test('une réservation non confirmée ne rapporte rien', async () => {
    const { resas } = await trajetTermine([yasmine]);
    await resas[0].update({ statut: 'ANNULEE' });
    expect((await confirmer(yasmine, resas[0].id)).status).toBe(409);
    expect(await solde(yasmine)).toBe(0);
  });
});

describe('CA2 - au plus 4 trajets récompensés par jour (RG-GAM-07)', () => {
  test('le 5e trajet de la journée ne rapporte pas de points', async () => {
    for (let i = 0; i < 5; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const { resas } = await trajetTermine([yasmine]);
      // eslint-disable-next-line no-await-in-loop
      const res = await confirmer(yasmine, resas[0].id);
      expect(res.status).toBe(200);
      if (i === 4) expect(res.body.gains.passager).toBeUndefined();
    }
    expect(await solde(yasmine)).toBe(60);
    expect(await solde(karim)).toBe(80);
  });
});

describe('CA3 - une pénalité ne fait jamais passer le solde sous zéro (RG-GAM-08)', () => {
  test('solde 5, pénalité -10 : solde 0, mouvement tracé', async () => {
    await User.update({ soldePoints: 5 }, { where: { id: yasmine.user.id } });
    const m = await pointsService.appliquer(yasmine.user.id, 'NO_SHOW', 'test');
    expect(m.points).toBe(-10);
    expect(m.pointsAppliques).toBe(-5);
    expect(await solde(yasmine)).toBe(0);
  });
});
