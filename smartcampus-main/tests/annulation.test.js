// Fichier : tests/annulation.test.js
// SMARTC-15 [BF-MOB-05] Annuler un trajet ou une réservation
const { app, request, utilisateur, conducteur, dansJours } = require('./helpers');
const { sequelize, User, Trajet, Reservation, Notification, MouvementPoints } = require('../src/models');

const HEURE_MS = 60 * 60 * 1000;
const JOUR_MS = 24 * HEURE_MS;

let karim, yasmine, rania;
beforeAll(async () => {
  await sequelize.sync({ force: true });
  karim = await conducteur('Karim');
  yasmine = await utilisateur('Yasmine');
  rania = await utilisateur('Rania');
});
beforeEach(async () => {
  await Reservation.destroy({ where: {} });
  await Trajet.destroy({ where: {} });
  await Notification.destroy({ where: {} });
  await MouvementPoints.destroy({ where: {} });
  await User.update({ soldePoints: 30, suspenduJusquA: null }, { where: {} });
});
afterAll(() => sequelize.close());

/** Trajet de Karim (par défaut demain 8 h, 3 places) */
function trajet(extra = {}) {
  return Trajet.create({
    conducteurId: karim.user.id,
    depart: 'Ariana',
    arrivee: 'Campus Polytech',
    dateDepart: dansJours(1, '08:00'),
    placesTotal: 3,
    placesDisponibles: 3,
    ...extra,
  });
}

/** Réservation déjà CONFIRMEE (la place est décomptée, comme après accepter()) */
async function reservationConfirmee(passager, t) {
  await t.decrement('placesDisponibles');
  return Reservation.create({ trajetId: t.id, passagerId: passager.user.id, statut: 'CONFIRMEE' });
}

/** Départ dans "minutes" minutes (pour tester le seuil des 2 heures) */
const dansMinutes = (minutes) => new Date(Date.now() + minutes * 60 * 1000);

const annulerReservation = (auth, id) => request(app).patch(`/api/reservations/${id}/annuler`).set(auth);
const annulerTrajet = (auth, id) => request(app).patch(`/api/trajets/${id}/annuler`).set(auth);
const notifsDe = (u) => Notification.findAll({ where: { userId: u.user.id }, order: [['id', 'ASC']] });
const solde = async (u) => (await User.findByPk(u.user.id)).soldePoints;

/** Simule des annulations tardives passées (il y a "joursAvant" jours) */
async function historiqueTardives(u, nombre, joursAvant = 1) {
  for (let i = 0; i < nombre; i += 1) {
    const m = await MouvementPoints.create({
      userId: u.user.id, motif: 'ANNULATION_TARDIVE', points: -10, pointsAppliques: -10, reference: `ancien:${i}`,
    });
    // createdAt est rempli automatiquement : on le recule avec une requête SQL directe
    await sequelize.query('UPDATE mouvements_points SET createdAt = ? WHERE id = ?', {
      replacements: [new Date(Date.now() - joursAvant * JOUR_MS), m.id],
    });
  }
}

// ---------------------------------------------------------------------------
describe('CA1 - plus de 2 heures avant le départ : gratuit, place libérée, l’autre partie notifiée', () => {
  test('le passager annule une réservation confirmée : 0 point, place 2 → 3, conducteur notifié', async () => {
    const t = await trajet();
    const r = await reservationConfirmee(yasmine, t);

    const res = await annulerReservation(yasmine.auth, r.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tardive: false, pointsAppliques: 0, suspenduJusquA: null });
    expect(res.body.message).toMatch(/sans frais/);
    expect(res.body.reservation.statut).toBe('ANNULEE');
    await t.reload();
    expect(t.placesDisponibles).toBe(3);
    expect(await solde(yasmine)).toBe(30);
    expect(await MouvementPoints.count()).toBe(0);

    const notifs = await notifsDe(karim);
    expect(notifs).toHaveLength(1);
    expect(notifs[0]).toMatchObject({ type: 'ANNULATION', titre: 'Réservation annulée', lien: '/mes-trajets.html' });
    expect(notifs[0].message).toMatch(/Yasmine a annulé.*de nouveau disponible/);
  });

  test('la place libérée peut aussitôt être réservée par un autre passager', async () => {
    const t = await trajet({ placesTotal: 1, placesDisponibles: 1 });
    const r = await reservationConfirmee(yasmine, t);
    expect((await request(app).post(`/api/trajets/${t.id}/reservations`).set(rania.auth)).status).toBe(409);

    await annulerReservation(yasmine.auth, r.id);

    expect((await request(app).post(`/api/trajets/${t.id}/reservations`).set(rania.auth)).status).toBe(201);
  });

  test('annuler une demande EN_ATTENTE : aucune place à rendre, le conducteur est prévenu', async () => {
    const t = await trajet();
    const r = await Reservation.create({ trajetId: t.id, passagerId: yasmine.user.id });

    const res = await annulerReservation(yasmine.auth, r.id);

    expect(res.status).toBe(200);
    expect(res.body.tardive).toBe(false);
    await t.reload();
    expect(t.placesDisponibles).toBe(3); // inchangé
    expect((await notifsDe(karim))[0].message).not.toMatch(/de nouveau disponible/);
  });

  test('les places ne dépassent jamais le nombre total', async () => {
    const t = await trajet(); // 3 / 3 alors qu'une réservation est confirmée (données incohérentes)
    const r = await Reservation.create({ trajetId: t.id, passagerId: yasmine.user.id, statut: 'CONFIRMEE' });
    await annulerReservation(yasmine.auth, r.id);
    await t.reload();
    expect(t.placesDisponibles).toBe(3);
  });

  test('réservation d’un autre : 404 ; déjà annulée : 409 ; trajet parti : 409 ; sans jeton : 401', async () => {
    const t = await trajet();
    const r = await reservationConfirmee(yasmine, t);
    expect((await annulerReservation(rania.auth, r.id)).status).toBe(404);
    expect((await annulerReservation(karim.auth, r.id)).status).toBe(404);
    expect((await annulerReservation(yasmine.auth, 9999)).status).toBe(404);

    expect((await annulerReservation(yasmine.auth, r.id)).status).toBe(200);
    expect((await annulerReservation(yasmine.auth, r.id)).status).toBe(409);

    const parti = await trajet({ dateDepart: dansMinutes(-10) });
    const r2 = await reservationConfirmee(yasmine, parti);
    const res = await annulerReservation(yasmine.auth, r2.id);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/déjà parti/);

    expect((await request(app).patch(`/api/reservations/${r.id}/annuler`)).status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
describe('CA2 - moins de 2 heures avant le départ : annulation tardive, -10 points verts', () => {
  test('le passager annule 1 h avant : -10 points, tracé, place quand même libérée', async () => {
    const t = await trajet({ dateDepart: dansMinutes(60) });
    const r = await reservationConfirmee(yasmine, t);

    const res = await annulerReservation(yasmine.auth, r.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tardive: true, pointsAppliques: -10, suspenduJusquA: null });
    expect(res.body.message).toMatch(/Annulation tardive.*-10 points verts/);
    expect(await solde(yasmine)).toBe(20);
    const mouvement = await MouvementPoints.findOne({ where: { userId: yasmine.user.id } });
    expect(mouvement).toMatchObject({ motif: 'ANNULATION_TARDIVE', points: -10, reference: `reservation:${r.id}` });
    await t.reload();
    expect(t.placesDisponibles).toBe(3);
    expect(await notifsDe(karim)).toHaveLength(1);
  });

  test('le seuil est 2 heures : 2 h 05 avant → gratuit ; 1 h 55 avant → tardif', async () => {
    const loin = await trajet({ dateDepart: dansMinutes(125) });
    const r1 = await reservationConfirmee(yasmine, loin);
    expect((await annulerReservation(yasmine.auth, r1.id)).body.tardive).toBe(false);

    const proche = await trajet({ dateDepart: dansMinutes(115) });
    const r2 = await reservationConfirmee(yasmine, proche);
    expect((await annulerReservation(yasmine.auth, r2.id)).body.tardive).toBe(true);
  });

  test('RG-GAM-08 : avec 5 points, le solde tombe à 0 (jamais négatif)', async () => {
    await User.update({ soldePoints: 5 }, { where: { id: yasmine.user.id } });
    const t = await trajet({ dateDepart: dansMinutes(60) });
    const r = await reservationConfirmee(yasmine, t);

    const res = await annulerReservation(yasmine.auth, r.id);

    expect(res.body.pointsAppliques).toBe(-5);
    expect(res.body.message).toMatch(/-10 points verts \(votre solde est ramené à 0/);
    expect(await solde(yasmine)).toBe(0);
  });

  test('le conducteur qui annule son trajet 1 h avant perd aussi 10 points', async () => {
    const t = await trajet({ dateDepart: dansMinutes(60) });
    await reservationConfirmee(yasmine, t);

    const res = await annulerTrajet(karim.auth, t.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tardive: true, pointsAppliques: -10 });
    expect(await solde(karim)).toBe(20);
    expect(await solde(yasmine)).toBe(30); // CA3 : pas de pénalité pour le passager
  });
});

// ---------------------------------------------------------------------------
describe('CA3 - le conducteur annule son trajet : réservations annulées, passagers notifiés, sans pénalité', () => {
  test('toutes les réservations actives sont annulées et chaque passager est prévenu', async () => {
    const t = await trajet();
    const confirmee = await reservationConfirmee(yasmine, t);
    const enAttente = await Reservation.create({ trajetId: t.id, passagerId: rania.user.id });
    const sami = await utilisateur('Sami');
    const refusee = await Reservation.create({ trajetId: t.id, passagerId: sami.user.id, statut: 'REFUSEE' });

    const res = await annulerTrajet(karim.auth, t.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ passagersNotifies: 2, tardive: false, pointsAppliques: 0 });
    expect(res.body.message).toMatch(/Trajet annulé sans frais\. 2 passager\(s\) prévenu\(s\)/);
    expect(res.body.trajet.statut).toBe('ANNULE');
    expect(res.body.trajet.placesDisponibles).toBe(3); // toutes les places sont libérées

    expect((await confirmee.reload()).statut).toBe('ANNULEE');
    expect((await enAttente.reload()).statut).toBe('ANNULEE');
    expect((await refusee.reload()).statut).toBe('REFUSEE'); // déjà terminée : inchangée

    for (const passager of [yasmine, rania]) {
      const notifs = await notifsDe(passager);
      expect(notifs).toHaveLength(1);
      expect(notifs[0]).toMatchObject({ type: 'ANNULATION', titre: 'Trajet annulé par le conducteur' });
      expect(notifs[0].message).toMatch(/sans pénalité pour vous/);
      expect(notifs[0].lien).toMatch(/^\/recherche\.html\?depart=Ariana&arrivee=Campus%20Polytech&date=/);
    }
    expect(await notifsDe(sami)).toHaveLength(0);

    // Sans pénalité pour les passagers
    expect(await solde(yasmine)).toBe(30);
    expect(await solde(rania)).toBe(30);
    expect(await MouvementPoints.count()).toBe(0);
  });

  test('un passager pénalisé ? Jamais, même si le conducteur annule 30 min avant', async () => {
    const t = await trajet({ dateDepart: dansMinutes(30) });
    await reservationConfirmee(yasmine, t);
    await annulerTrajet(karim.auth, t.id);
    expect(await MouvementPoints.count({ where: { userId: yasmine.user.id } })).toBe(0);
  });

  test('un trajet annulé ne peut plus être réservé ni annulé une 2e fois', async () => {
    const t = await trajet();
    await annulerTrajet(karim.auth, t.id);

    expect((await request(app).post(`/api/trajets/${t.id}/reservations`).set(yasmine.auth)).status).toBe(404);
    expect((await annulerTrajet(karim.auth, t.id)).status).toBe(409);
  });

  test('seul le conducteur peut annuler son trajet (404 pour les autres) ; trajet parti : 409', async () => {
    const t = await trajet();
    expect((await annulerTrajet(yasmine.auth, t.id)).status).toBe(404);
    expect((await annulerTrajet(karim.auth, 9999)).status).toBe(404);

    const parti = await trajet({ dateDepart: dansMinutes(-5) });
    expect((await annulerTrajet(karim.auth, parti.id)).status).toBe(409);
  });

  test('aucun passager : le trajet est annulé et le message le dit', async () => {
    const t = await trajet();
    const res = await annulerTrajet(karim.auth, t.id);
    expect(res.body).toMatchObject({ passagersNotifies: 0 });
    expect(res.body.message).toMatch(/Aucun passager à prévenir/);
  });
});

// ---------------------------------------------------------------------------
describe('CA4 - 4e annulation tardive sur 30 jours : compte suspendu 7 jours', () => {
  test('3 annulations tardives récentes + 1 nouvelle → suspendu 7 jours et prévenu', async () => {
    await historiqueTardives(yasmine, 3);
    const t = await trajet({ dateDepart: dansMinutes(60) });
    const r = await reservationConfirmee(yasmine, t);

    const avant = Date.now();
    const res = await annulerReservation(yasmine.auth, r.id);

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/4e annulation tardive en 30 jours.*suspendu jusqu'au/);
    const fin = new Date(res.body.suspenduJusquA).getTime();
    expect(fin - avant).toBeGreaterThanOrEqual(7 * JOUR_MS - 1000);
    expect(fin - avant).toBeLessThanOrEqual(7 * JOUR_MS + 5000);
    expect(new Date((await User.findByPk(yasmine.user.id)).suspenduJusquA).getTime()).toBe(fin);

    const notifs = await notifsDe(yasmine);
    expect(notifs.map((n) => n.titre)).toContain('Compte suspendu 7 jours');
  });

  test('RG-03 : suspendu, il ne peut plus réserver ni publier (403)', async () => {
    await historiqueTardives(karim, 3);
    const t = await trajet({ dateDepart: dansMinutes(60) });
    await annulerTrajet(karim.auth, t.id); // 4e annulation tardive du conducteur

    const autre = await Trajet.create({
      conducteurId: yasmine.user.id, depart: 'La Marsa', arrivee: 'Campus Polytech',
      dateDepart: dansJours(2, '08:00'), placesTotal: 2, placesDisponibles: 2,
    });
    const reserver = await request(app).post(`/api/trajets/${autre.id}/reservations`).set(karim.auth);
    expect(reserver.status).toBe(403);
    expect(reserver.body.message).toMatch(/suspendu/);

    const publier = await request(app).post('/api/trajets').set(karim.auth).send({
      depart: 'Ariana', arrivee: 'Campus Polytech', dateDepart: dansJours(2, '08:00').toISOString(), places: 2,
    });
    expect(publier.status).toBe(403);
  });

  test('3 annulations tardives seulement : pas de suspension', async () => {
    await historiqueTardives(yasmine, 2);
    const t = await trajet({ dateDepart: dansMinutes(60) });
    const r = await reservationConfirmee(yasmine, t);

    const res = await annulerReservation(yasmine.auth, r.id);

    expect(res.body.suspenduJusquA).toBeNull();
    expect((await User.findByPk(yasmine.user.id)).suspenduJusquA).toBeNull();
  });

  test('les annulations tardives de plus de 30 jours ne comptent pas', async () => {
    await historiqueTardives(yasmine, 3, 31);
    const t = await trajet({ dateDepart: dansMinutes(60) });
    const r = await reservationConfirmee(yasmine, t);

    expect((await annulerReservation(yasmine.auth, r.id)).body.suspenduJusquA).toBeNull();
  });

  test('un compte suspendu peut quand même annuler (il libère une place)', async () => {
    await User.update({ suspenduJusquA: new Date(Date.now() + 3 * JOUR_MS) }, { where: { id: yasmine.user.id } });
    const t = await trajet();
    const r = await reservationConfirmee(yasmine, t);

    expect((await annulerReservation(yasmine.auth, r.id)).status).toBe(200);
  });
});