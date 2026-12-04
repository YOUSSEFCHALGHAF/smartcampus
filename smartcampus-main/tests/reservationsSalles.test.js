// SMARTC-18 réserver une salle · SMARTC-19 modifier / annuler · SMARTC-21 check-in par QR code
const { app, request, utilisateur, dansJours } = require('./helpers');
const { sequelize, User, Salle, ReservationSalle, MouvementPoints, Notification } = require('../src/models');
const { traiterNoShows } = require('../src/services/reservationSalleService');

let yasmine, amine, salma, salle;
beforeAll(async () => {
  await sequelize.sync({ force: true });
  yasmine = await utilisateur('Yasmine');
  amine = await utilisateur('Amine');
  salma = await utilisateur('Salma', { role: 'ENSEIGNANT' });
  salle = await Salle.create({ nom: 'A101', batiment: 'Bloc A', capacite: 6 });
});
beforeEach(async () => {
  await ReservationSalle.destroy({ where: {} });
  await MouvementPoints.destroy({ where: {} });
  await Notification.destroy({ where: {} });
  await User.update({ soldePoints: 20, interditSallesJusquA: null, suspenduJusquA: null }, { where: {} });
});
afterAll(() => sequelize.close());

const creneau = (jours, heure, minutes = 60) => {
  const debut = dansJours(jours, heure);
  return { debut: debut.toISOString(), fin: new Date(debut.getTime() + minutes * 60000).toISOString() };
};
const reserver = (u, c, salleId = salle.id) => request(app).post(`/api/salles/${salleId}/reservations`).set(u.auth).send(c);
const minutes = (n) => new Date(Date.now() + n * 60000);
/** Réservation créée directement en base (pour placer un créneau qui commence maintenant) */
const resaEnBase = (u, debut, fin, extra = {}) =>
  ReservationSalle.create({ salleId: salle.id, userId: u.user.id, debut, fin, codeCheckin: `code-${Math.random()}`, ...extra });

describe('Sécurité - plafond de réservations actives pour les autres rôles', () => {
  test('un enseignant ne peut pas avoir plus de 5 réservations actives', async () => {
    for (let i = 0; i < 5; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      expect((await reserver(salma, creneau(3, `${String(8 + i).padStart(2, '0')}:00`))).status).toBe(201);
    }
    const res = await reserver(salma, creneau(3, '14:00'));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/5 réservations/);
  });
});

describe('SMARTC-18 CA1 - créneau libre de 30 min à 4 h : réservé en moins de 2 s avec un QR code', () => {
  test('réservation confirmée, QR code et lien de check-in', async () => {
    const t0 = Date.now();
    const res = await reserver(yasmine, creneau(1, '10:00'));
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(res.status).toBe(201);
    expect(res.body.reservation.statut).toBe('CONFIRMEE');
    expect(res.body.reservation.qrCode).toMatch(/^data:image\/png;base64,/);
    expect(res.body.reservation.lienCheckin).toMatch(/\/checkin\.html\?code=[a-f0-9]{32}$/);
  });

  test.each([[15], [300]])('durée de %i minutes : 400 (RG-SPA-01)', async (duree) => {
    const res = await reserver(yasmine, creneau(1, '10:00', duree));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/30 minutes et 4 heures/);
  });

  test('créneau passé, dates manquantes ou salle inconnue : refus', async () => {
    expect((await reserver(yasmine, { debut: minutes(-60).toISOString(), fin: minutes(-30).toISOString() })).status).toBe(400);
    expect((await reserver(yasmine, {})).status).toBe(400);
    expect((await reserver(yasmine, creneau(1, '10:00'), 9999)).status).toBe(404);
  });
});

describe('SMARTC-18 CA2 - limites étudiantes', () => {
  test('3e réservation active d\'un étudiant refusée (RG-SPA-02)', async () => {
    expect((await reserver(yasmine, creneau(1, '08:00'))).status).toBe(201);
    expect((await reserver(yasmine, creneau(1, '10:00'))).status).toBe(201);
    const res = await reserver(yasmine, creneau(1, '14:00'));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/2 réservations/);
  });

  test('sécurité : 3 demandes simultanées sur 3 salles différentes, seules 2 passent', async () => {
    const autres = await Promise.all([
      Salle.create({ nom: 'Q1', batiment: 'Bloc Q', capacite: 4 }),
      Salle.create({ nom: 'Q2', batiment: 'Bloc Q', capacite: 4 }),
    ]);
    const statuts = await Promise.all([
      reserver(yasmine, creneau(1, '08:00')),
      reserver(yasmine, creneau(1, '10:00'), autres[0].id),
      reserver(yasmine, creneau(1, '12:00'), autres[1].id),
    ]).then((r) => r.map((x) => x.status).sort());
    expect(statuts).toEqual([201, 201, 409]);
    expect(await ReservationSalle.count({ where: { userId: yasmine.user.id } })).toBe(2);
  });

  test('étudiant : 7 jours maximum ; enseignant : jusqu\'à 30 jours (RG-SPA-05)', async () => {
    expect((await reserver(yasmine, creneau(9, '10:00'))).status).toBe(400);
    expect((await reserver(salma, creneau(20, '10:00'))).status).toBe(201);
    expect((await reserver(salma, creneau(35, '10:00'))).status).toBe(400);
  });

  test('l\'enseignant n\'a pas de limite de 2 réservations', async () => {
    for (const h of ['08:00', '10:00', '14:00']) {
      // eslint-disable-next-line no-await-in-loop
      expect((await reserver(salma, creneau(2, h))).status).toBe(201);
    }
  });
});

describe('SMARTC-18 CA3 - conflit de créneau : seule la première est validée, la seconde reçoit des créneaux proches', () => {
  test('deux demandes simultanées sur le même créneau', async () => {
    const c = creneau(1, '10:00');
    const [r1, r2] = await Promise.all([reserver(yasmine, c), reserver(amine, c)]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const perdant = r1.status === 409 ? r1 : r2;
    expect(perdant.body.creneauxProches.length).toBeGreaterThan(0);
    expect(await ReservationSalle.count()).toBe(1);
  });

  test('chevauchement partiel refusé, créneau voisin accepté', async () => {
    await reserver(yasmine, creneau(1, '10:00', 90));
    expect((await reserver(amine, creneau(1, '11:00'))).status).toBe(409);
    expect((await reserver(amine, creneau(1, '11:30'))).status).toBe(201);
  });
});

describe('SMARTC-19 CA1 - modifier le créneau avant le début', () => {
  test('nouveau créneau vérifié, l\'ancien est libéré', async () => {
    const { body } = await reserver(yasmine, creneau(1, '10:00'));
    const res = await request(app).patch(`/api/reservations-salles/${body.reservation.id}`).set(yasmine.auth).send(creneau(1, '14:00'));
    expect(res.status).toBe(200);
    expect(new Date(res.body.reservation.debut).getHours()).toBe(14);
    expect((await reserver(amine, creneau(1, '10:00'))).status).toBe(201); // l'ancien créneau est libre
  });

  test('vers un créneau déjà pris : 409 ; réservation d\'un autre : 404', async () => {
    await reserver(amine, creneau(1, '16:00'));
    const { body } = await reserver(yasmine, creneau(1, '10:00'));
    expect((await request(app).patch(`/api/reservations-salles/${body.reservation.id}`).set(yasmine.auth).send(creneau(1, '16:00'))).status).toBe(409);
    expect((await request(app).patch(`/api/reservations-salles/${body.reservation.id}`).set(amine.auth).send(creneau(1, '18:00'))).status).toBe(404);
  });
});

describe('SMARTC-19 CA2 - annuler avant le début : salle libérée immédiatement', () => {
  test('annulation puis le créneau est de nouveau réservable', async () => {
    const { body } = await reserver(yasmine, creneau(1, '10:00'));
    const res = await request(app).patch(`/api/reservations-salles/${body.reservation.id}/annuler`).set(yasmine.auth);
    expect(res.status).toBe(200);
    expect((await reserver(amine, creneau(1, '10:00'))).status).toBe(201);
  });
});

describe('SMARTC-19 CA3 - créneau commencé : seule la libération anticipée est possible', () => {
  test('modifier et annuler refusés, libérer accepté', async () => {
    const r = await resaEnBase(yasmine, minutes(-20), minutes(40), { statut: 'EN_COURS' });
    expect((await request(app).patch(`/api/reservations-salles/${r.id}`).set(yasmine.auth).send(creneau(1, '10:00'))).status).toBe(409);
    expect((await request(app).patch(`/api/reservations-salles/${r.id}/annuler`).set(yasmine.auth)).status).toBe(409);
    const res = await request(app).patch(`/api/reservations-salles/${r.id}/liberer`).set(yasmine.auth);
    expect(res.status).toBe(200);
    await r.reload();
    expect(r.statut).toBe('TERMINEE');
    expect(r.fin.getTime()).toBeLessThanOrEqual(Date.now());
  });

  test('sécurité : sans check-in, « libérer » est refusé (pas de contournement du no-show)', async () => {
    const r = await resaEnBase(yasmine, minutes(-5), minutes(55)); // CONFIRMEE, commencée, pas de check-in
    const res = await request(app).patch(`/api/reservations-salles/${r.id}/liberer`).set(yasmine.auth);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/check-in/);
    await r.reload();
    expect(r.statut).toBe('CONFIRMEE');
  });

  test('libérer un créneau pas encore commencé : 409', async () => {
    const { body } = await reserver(yasmine, creneau(1, '10:00'));
    expect((await request(app).patch(`/api/reservations-salles/${body.reservation.id}/liberer`).set(yasmine.auth)).status).toBe(409);
  });
});

describe('SMARTC-21 CA1 - check-in par QR dans les 15 minutes : +5 points', () => {
  test('check-in accepté une fois', async () => {
    const r = await resaEnBase(yasmine, minutes(-5), minutes(55));
    const res = await request(app).post('/api/reservations-salles/checkin').set(yasmine.auth).send({ code: r.codeCheckin });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/\+5 points/);
    await r.reload();
    expect(r.statut).toBe('EN_COURS');
    expect((await User.findByPk(yasmine.user.id)).soldePoints).toBe(25);
    expect((await request(app).post('/api/reservations-salles/checkin').set(yasmine.auth).send({ code: r.codeCheckin })).status).toBe(409);
  });

  test('QR d\'un autre, code inconnu, trop tôt : refus', async () => {
    const r = await resaEnBase(yasmine, minutes(-5), minutes(55));
    expect((await request(app).post('/api/reservations-salles/checkin').set(amine.auth).send({ code: r.codeCheckin })).status).toBe(404);
    expect((await request(app).post('/api/reservations-salles/checkin').set(yasmine.auth).send({ code: 'faux' })).status).toBe(404);
    const tot = await resaEnBase(amine, minutes(60), minutes(120));
    expect((await request(app).post('/api/reservations-salles/checkin').set(amine.auth).send({ code: tot.codeCheckin })).status).toBe(409);
  });

  test('sécurité : au plus 2 check-ins récompensés par jour (pas de cycle réserver / check-in / libérer)', async () => {
    const messages = [];
    for (let i = 0; i < 3; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const r = await resaEnBase(yasmine, minutes(-5), minutes(55));
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app).post('/api/reservations-salles/checkin').set(yasmine.auth).send({ code: r.codeCheckin });
      expect(res.status).toBe(200);
      messages.push(res.body.message);
      // eslint-disable-next-line no-await-in-loop
      await r.update({ statut: 'TERMINEE' });
    }
    expect(messages[2]).toMatch(/limite de 2 check-ins/);
    expect((await User.findByPk(yasmine.user.id)).soldePoints).toBe(30);
  });
});

describe('SMARTC-21 CA2 - pas de check-in après 15 minutes : réservation libérée, -10 points', () => {
  test('no-show traité et notifié', async () => {
    const r = await resaEnBase(yasmine, minutes(-20), minutes(40));
    expect(await traiterNoShows()).toBe(1);
    await r.reload();
    expect(r.statut).toBe('NO_SHOW');
    expect((await User.findByPk(yasmine.user.id)).soldePoints).toBe(10);
    expect(await Notification.count({ where: { userId: yasmine.user.id, titre: 'Réservation de salle libérée' } })).toBe(1);
    // le check-in n'est plus possible et la salle est de nouveau réservable
    expect((await request(app).post('/api/reservations-salles/checkin').set(yasmine.auth).send({ code: r.codeCheckin })).status).toBe(409);
  });

  test('une réservation avec check-in n\'est pas un no-show', async () => {
    await resaEnBase(yasmine, minutes(-30), minutes(30), { statut: 'EN_COURS' });
    expect(await traiterNoShows()).toBe(0);
  });
});

describe('SMARTC-21 CA3 - 3e no-show en 30 jours : plus de réservation de salle pendant 7 jours (RG-SPA-07)', () => {
  test('interdiction appliquée', async () => {
    for (let i = 0; i < 3; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await resaEnBase(amine, minutes(-20 - i), minutes(40));
    }
    await traiterNoShows();
    const user = await User.findByPk(amine.user.id);
    expect(user.interditSallesJusquA.getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 3600 * 1000);
    const res = await reserver(amine, creneau(1, '10:00'));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/3 absences/);
  });
});

describe('Mes réservations de salles', () => {
  test('liste avec QR code pour les réservations à venir', async () => {
    await reserver(yasmine, creneau(1, '10:00'));
    const res = await request(app).get('/api/reservations-salles/mes').set(yasmine.auth);
    expect(res.status).toBe(200);
    expect(res.body.reservations[0].salle.nom).toBe('A101');
    expect(res.body.reservations[0].qrCode).toMatch(/^data:image\/png/);
  });
});
