// SMARTC-10 [BF-MOB-03] Réserver une place  +  SMARTC-11 [BF-MOB-04] Accepter ou refuser une demande
const { app, request, utilisateur, conducteur, dansJours } = require('./helpers');
const { sequelize, Trajet, Reservation, Notification } = require('../src/models');
const { expirerDemandesEchues } = require('../src/services/reservationService');

let karim, yasmine, amine, rania;
beforeAll(async () => {
  await sequelize.sync({ force: true });
  karim = await conducteur('Karim', { telephone: '+216 20 123 456' });
  yasmine = await utilisateur('Yasmine', { telephone: '+216 50 987 654' });
  amine = await utilisateur('Amine');
  rania = await utilisateur('Rania');
});
beforeEach(async () => {
  await Reservation.destroy({ where: {} });
  await Trajet.destroy({ where: {} });
  await Notification.destroy({ where: {} });
});
afterAll(() => sequelize.close());

function trajet(extra = {}) {
  return Trajet.create({
    conducteurId: karim.user.id,
    depart: 'Ariana',
    arrivee: 'Campus Polytech',
    dateDepart: dansJours(1, '08:00'),
    placesTotal: 2,
    placesDisponibles: 2,
    ...extra,
  });
}

const reserver = (auth, trajetId) => request(app).post(`/api/trajets/${trajetId}/reservations`).set(auth);
const accepter = (auth, id) => request(app).patch(`/api/reservations/${id}/accepter`).set(auth);
const refuser = (auth, id) => request(app).patch(`/api/reservations/${id}/refuser`).set(auth);
const notifsDe = (u) => Notification.findAll({ where: { userId: u.user.id }, order: [['id', 'ASC']] });

describe('SMARTC-10 CA1 - au moins 1 place libre : la demande est envoyée au conducteur', () => {
  test('201, demande EN_ATTENTE, le conducteur reçoit une notification DEMANDE', async () => {
    const t = await trajet();
    const res = await reserver(yasmine.auth, t.id);

    expect(res.status).toBe(201);
    expect(res.body.reservation).toMatchObject({ statut: 'EN_ATTENTE', passagerId: yasmine.user.id });
    const notifs = await notifsDe(karim);
    expect(notifs).toHaveLength(1);
    expect(notifs[0]).toMatchObject({ type: 'DEMANDE', lien: '/mes-trajets.html' });
    expect(notifs[0].message).toMatch(/Yasmine/);
    // La place n'est pas encore décomptée (le conducteur doit accepter)
    await t.reload();
    expect(t.placesDisponibles).toBe(2);
  });

  test('trajet complet, propre trajet, trajet inconnu ou double demande : refus', async () => {
    const complet = await trajet({ placesDisponibles: 0 });
    expect((await reserver(yasmine.auth, complet.id)).status).toBe(409);
    const t = await trajet({ dateDepart: dansJours(2, '08:00') });
    expect((await reserver(karim.auth, t.id)).status).toBe(400);
    expect((await reserver(yasmine.auth, 9999)).status).toBe(404);
    expect((await reserver(yasmine.auth, t.id)).status).toBe(201);
    const double = await reserver(yasmine.auth, t.id);
    expect(double.status).toBe(409);
    expect(double.body.message).toMatch(/déjà une demande/);
  });
});

describe('SMARTC-10 CA2 - déjà un trajet sur le même créneau : refus explicite (RG-MOB-04)', () => {
  test('deux trajets qui se chevauchent', async () => {
    const t1 = await trajet({ dateDepart: dansJours(1, '08:00') });
    const t2 = await Trajet.create({
      conducteurId: (await conducteur('Sami')).user.id,
      depart: 'La Marsa',
      arrivee: 'Campus Polytech',
      dateDepart: dansJours(1, '08:30'),
      placesTotal: 3,
      placesDisponibles: 3,
    });
    expect((await reserver(yasmine.auth, t1.id)).status).toBe(201);
    const res = await reserver(yasmine.auth, t2.id);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/déjà un trajet sur ce créneau/);
  });

  test('créneaux qui ne se chevauchent pas : accepté', async () => {
    const t1 = await trajet({ dateDepart: dansJours(1, '08:00') });
    const t2 = await trajet({ dateDepart: dansJours(1, '17:00') });
    expect((await reserver(yasmine.auth, t1.id)).status).toBe(201);
    expect((await reserver(yasmine.auth, t2.id)).status).toBe(201);
  });

  test('une demande refusée ne bloque plus le créneau', async () => {
    const t1 = await trajet();
    const { body } = await reserver(yasmine.auth, t1.id);
    await refuser(karim.auth, body.reservation.id);
    const t2 = await trajet({ dateDepart: dansJours(1, '08:15') });
    expect((await reserver(yasmine.auth, t2.id)).status).toBe(201);
  });
});

describe('SMARTC-10 CA3 / SMARTC-11 CA1 - acceptation : réservation confirmée, place décomptée, passager notifié', () => {
  test('confirmation et notification ACCEPTATION', async () => {
    const t = await trajet();
    const { body } = await reserver(yasmine.auth, t.id);

    const res = await accepter(karim.auth, body.reservation.id);
    expect(res.status).toBe(200);
    expect(res.body.reservation.statut).toBe('CONFIRMEE');
    expect(res.body.placesDisponibles).toBe(1);

    const notifs = await notifsDe(yasmine);
    expect(notifs.map((n) => n.type)).toEqual(['ACCEPTATION']);
  });

  test('le téléphone devient visible des deux côtés après confirmation (SMARTC-12 CA2)', async () => {
    const t = await trajet();
    const { body } = await reserver(yasmine.auth, t.id);
    let mes = await request(app).get('/api/reservations/mes').set(yasmine.auth);
    expect(mes.body.reservations[0].trajet.conducteur.telephone).toBeUndefined();

    await accepter(karim.auth, body.reservation.id);
    mes = await request(app).get('/api/reservations/mes').set(yasmine.auth);
    expect(mes.body.reservations[0].trajet.conducteur.telephone).toBe('+216 20 123 456');
    const cote = await request(app).get('/api/trajets/mes').set(karim.auth);
    expect(cote.body.trajets[0].reservations[0].passager.telephone).toBe('+216 50 987 654');
  });

  test('jamais plus de réservations confirmées que de places (RG-MOB-09)', async () => {
    const t = await trajet({ placesTotal: 1, placesDisponibles: 1 });
    const a = await reserver(yasmine.auth, t.id);
    const b = await reserver(amine.auth, t.id);
    const [r1, r2] = await Promise.all([
      accepter(karim.auth, a.body.reservation.id),
      accepter(karim.auth, b.body.reservation.id),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    await t.reload();
    expect(t.placesDisponibles).toBe(0);
    expect(await Reservation.count({ where: { trajetId: t.id, statut: 'CONFIRMEE' } })).toBe(1);
  });

  test('seul le conducteur du trajet peut accepter ; une demande traitée ne peut plus l\'être', async () => {
    const t = await trajet();
    const { body } = await reserver(yasmine.auth, t.id);
    expect((await accepter(rania.auth, body.reservation.id)).status).toBe(404);
    expect((await accepter(karim.auth, body.reservation.id)).status).toBe(200);
    expect((await accepter(karim.auth, body.reservation.id)).status).toBe(409);
    expect((await refuser(karim.auth, body.reservation.id)).status).toBe(409);
  });
});

describe('SMARTC-11 CA2 - refus : passager notifié, autres trajets proposés', () => {
  test('notification ANNULATION avec un lien de recherche et le nombre d\'alternatives', async () => {
    const t = await trajet({ dateDepart: dansJours(1, '08:00') });
    await trajet({ dateDepart: dansJours(1, '10:00') }); // autre trajet du même jour
    const { body } = await reserver(yasmine.auth, t.id);

    const res = await refuser(karim.auth, body.reservation.id);
    expect(res.status).toBe(200);
    expect(res.body.reservation.statut).toBe('REFUSEE');
    expect(res.body.autresTrajets).toBe(1);
    expect(res.body.lienRecherche).toMatch(/^\/recherche\.html\?depart=Ariana&arrivee=Campus%20Polytech&date=\d{4}-\d{2}-\d{2}$/);

    const [notif] = await notifsDe(yasmine);
    expect(notif).toMatchObject({ type: 'ANNULATION', titre: 'Demande refusée', lien: res.body.lienRecherche });
    expect(notif.message).toMatch(/1 autre\(s\) trajet\(s\)/);
    await t.reload();
    expect(t.placesDisponibles).toBe(2); // aucune place consommée
  });
});

describe('SMARTC-11 CA3 - sans réponse 2 h avant le départ, la demande expire', () => {
  test('la demande passe EXPIREE et le passager est notifié', async () => {
    const t = await trajet();
    const { body } = await reserver(yasmine.auth, t.id);
    // Le départ approche : il reste moins de 2 heures
    await t.update({ dateDepart: new Date(Date.now() + 90 * 60 * 1000) });

    expect(await expirerDemandesEchues()).toBe(1);
    const r = await Reservation.findByPk(body.reservation.id);
    expect(r.statut).toBe('EXPIREE');
    const [notif] = await notifsDe(yasmine);
    expect(notif).toMatchObject({ type: 'ANNULATION', titre: 'Demande expirée' });

    // Le conducteur ne peut plus accepter
    expect((await accepter(karim.auth, body.reservation.id)).status).toBe(409);
  });

  test('on ne peut plus réserver un trajet qui part dans moins de 2 heures', async () => {
    const t = await trajet({ dateDepart: new Date(Date.now() + 90 * 60 * 1000) });
    const res = await reserver(yasmine.auth, t.id);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/moins de 2 heures/);
  });

  test('une demande confirmée n\'expire pas', async () => {
    const t = await trajet();
    const { body } = await reserver(yasmine.auth, t.id);
    await accepter(karim.auth, body.reservation.id);
    await t.update({ dateDepart: new Date(Date.now() + 30 * 60 * 1000) });
    expect(await expirerDemandesEchues()).toBe(0);
  });
});
