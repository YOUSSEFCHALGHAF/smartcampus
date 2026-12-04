// SMARTC-16 [BF-SPA-01] liste des salles + SMARTC-17 [BF-SPA-02] disponibilité en temps réel
const { app, request, utilisateur } = require('./helpers');
const { sequelize, Salle, ReservationSalle } = require('../src/models');

let yasmine, a101, b201;
const CLE = 'cle_capteur_test';
beforeAll(async () => {
  await sequelize.sync({ force: true });
  yasmine = await utilisateur('Yasmine');
  a101 = await Salle.create({ nom: 'A101', batiment: 'Bloc A', capacite: 6, equipements: [{ nom: 'Écran', etat: 'FONCTIONNEL' }] });
  b201 = await Salle.create({
    nom: 'B201', batiment: 'Bloc B', capacite: 30,
    equipements: [{ nom: 'Vidéoprojecteur', etat: 'FONCTIONNEL' }, { nom: 'Kit visio', etat: 'EN_PANNE' }],
  });
  await Salle.create({ nom: 'Fermée', batiment: 'Bloc C', capacite: 10, active: false });
});
afterAll(() => sequelize.close());

const mesure = (salleId, occupee, cle = CLE) =>
  request(app).post(`/api/capteurs/${salleId}`).set('X-Capteur-Cle', cle).send({ occupee });

describe('SMARTC-16 CA1 - liste des salles avec nom, bâtiment, capacité, équipements', () => {
  test('salles actives triées par bâtiment', async () => {
    const res = await request(app).get('/api/salles').set(yasmine.auth);
    expect(res.status).toBe(200);
    expect(res.body.salles.map((s) => s.nom)).toEqual(['A101', 'B201']);
    expect(res.body.salles[0]).toMatchObject({ batiment: 'Bloc A', capacite: 6 });
  });

  test('filtre de capacité minimale ; valeur invalide : 400', async () => {
    const res = await request(app).get('/api/salles?capaciteMin=10').set(yasmine.auth);
    expect(res.body.salles.map((s) => s.nom)).toEqual(['B201']);
    expect((await request(app).get('/api/salles?capaciteMin=abc').set(yasmine.auth)).status).toBe(400);
  });
});

describe('SMARTC-16 CA2 - fiche d\'une salle : état de chaque équipement', () => {
  test('équipement en panne visible', async () => {
    const res = await request(app).get(`/api/salles/${b201.id}`).set(yasmine.auth);
    expect(res.body.salle.equipements).toContainEqual({ nom: 'Kit visio', etat: 'EN_PANNE' });
  });
});

describe('SMARTC-16 CA3 - une salle désactivée n\'apparaît pas', () => {
  test('ni dans la liste ni en accès direct', async () => {
    const fermee = await Salle.findOne({ where: { nom: 'Fermée' } });
    expect((await request(app).get(`/api/salles/${fermee.id}`).set(yasmine.auth)).status).toBe(404);
  });
});

describe('SMARTC-17 CA1 - un capteur signale l\'occupation : statut mis à jour immédiatement', () => {
  test('occupée puis libre', async () => {
    expect((await mesure(a101.id, true)).status).toBe(200);
    let res = await request(app).get(`/api/salles/${a101.id}`).set(yasmine.auth);
    expect(res.body.salle.statut).toBe('OCCUPEE');

    await mesure(a101.id, false);
    res = await request(app).get('/api/salles').set(yasmine.auth);
    expect(res.body.salles.find((s) => s.id === a101.id).statut).toBe('LIBRE');
  });

  test('clé de capteur absente ou fausse : 401 ; valeur invalide : 400 ; salle inconnue : 404', async () => {
    expect((await mesure(a101.id, true, 'mauvaise')).status).toBe(401);
    expect((await request(app).post(`/api/capteurs/${a101.id}`).send({ occupee: true })).status).toBe(401);
    expect((await mesure(a101.id, 'oui')).status).toBe(400);
    expect((await mesure(9999, true)).status).toBe(404);
  });
});

describe('SMARTC-17 CA2 - planning de la journée', () => {
  test('créneaux réservés du jour, sans le nom des personnes', async () => {
    const debut = new Date();
    debut.setHours(23, 0, 0, 0);
    await ReservationSalle.create({ salleId: b201.id, userId: yasmine.user.id, debut, fin: new Date(debut.getTime() + 30 * 60000), codeCheckin: 'x1' });
    const res = await request(app).get(`/api/salles/${b201.id}/planning`).set(yasmine.auth);
    expect(res.status).toBe(200);
    expect(res.body.creneaux).toHaveLength(1);
    expect(Object.keys(res.body.creneaux[0]).sort()).toEqual(['debut', 'fin', 'statut']);
  });
});

describe('SMARTC-17 CA3 - sans signal depuis 10 minutes : statut « inconnu »', () => {
  test('jamais mesurée ou dernière mesure trop ancienne', async () => {
    let res = await request(app).get(`/api/salles/${b201.id}`).set(yasmine.auth);
    expect(res.body.salle.statut).toBe('INCONNU');

    await mesure(b201.id, true);
    await Salle.update({ derniereMesureLe: new Date(Date.now() - 11 * 60000) }, { where: { id: b201.id } });
    res = await request(app).get(`/api/salles/${b201.id}`).set(yasmine.auth);
    expect(res.body.salle.statut).toBe('INCONNU');
  });
});
