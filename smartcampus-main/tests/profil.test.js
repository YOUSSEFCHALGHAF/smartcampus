// SMARTC-12 [BF-CPT-04] Gérer son profil et son véhicule : un test (au moins) par critère
const { app, request, utilisateur, publier } = require('./helpers');
const { sequelize, Vehicule, Reservation, Trajet } = require('../src/models');

let karim, yasmine;
beforeAll(async () => {
  await sequelize.sync({ force: true });
  karim = await utilisateur('Karim', { telephone: '+216 20 123 456' });
  yasmine = await utilisateur('Yasmine', { telephone: '+216 50 987 654' });
});
afterAll(() => sequelize.close());

const vehiculeValide = { marque: 'Peugeot', modele: '208', couleur: 'Gris', immatriculation: '123 tu 4567' };

describe('CA1 - véhicule renseigné : il peut publier un trajet', () => {
  test('sans véhicule, la publication est refusée et renvoie vers le profil', async () => {
    const res = await publier(karim.auth);
    expect(res.status).toBe(400);
    expect(res.body.redirect).toBe('/profil.html');
  });

  test('marque, couleur et immatriculation : véhicule enregistré, puis publication possible', async () => {
    const res = await request(app).put('/api/profil/vehicule').set(karim.auth).send(vehiculeValide);
    expect(res.status).toBe(200);
    expect(res.body.vehicule).toMatchObject({ marque: 'Peugeot', couleur: 'Gris', immatriculation: '123 TU 4567' });

    expect((await publier(karim.auth)).status).toBe(201);
  });

  test('un second enregistrement met à jour le même véhicule (pas de doublon)', async () => {
    await request(app).put('/api/profil/vehicule').set(karim.auth).send({ ...vehiculeValide, couleur: 'Bleu' });
    expect(await Vehicule.count({ where: { userId: karim.user.id } })).toBe(1);
    const { body } = await request(app).get('/api/profil').set(karim.auth);
    expect(body.vehicule.couleur).toBe('Bleu');
  });
});

describe('CA2 - téléphone visible seulement après un trajet confirmé', () => {
  test('avant confirmation, le téléphone du conducteur est masqué', async () => {
    const res = await request(app).get(`/api/profil/utilisateurs/${karim.user.id}`).set(yasmine.auth);
    expect(res.status).toBe(200);
    expect(res.body.profil.prenom).toBe('Karim');
    expect(res.body.profil.telephone).toBeUndefined();
  });

  test('après une réservation confirmée, chacun voit le téléphone de l\'autre', async () => {
    const trajet = await Trajet.findOne({ where: { conducteurId: karim.user.id } });
    await Reservation.create({ trajetId: trajet.id, passagerId: yasmine.user.id, statut: 'CONFIRMEE' });

    const vuParYasmine = await request(app).get(`/api/profil/utilisateurs/${karim.user.id}`).set(yasmine.auth);
    expect(vuParYasmine.body.profil.telephone).toBe('+216 20 123 456');
    const vuParKarim = await request(app).get(`/api/profil/utilisateurs/${yasmine.user.id}`).set(karim.auth);
    expect(vuParKarim.body.profil.telephone).toBe('+216 50 987 654');
  });

  test('un tiers sans trajet commun ne voit pas le téléphone', async () => {
    const rania = await utilisateur('Rania');
    const res = await request(app).get(`/api/profil/utilisateurs/${karim.user.id}`).set(rania.auth);
    expect(res.body.profil.telephone).toBeUndefined();
  });
});

describe('CA3 - champ obligatoire vide : enregistrement bloqué et champ signalé', () => {
  test('véhicule sans couleur ni immatriculation', async () => {
    const res = await request(app).put('/api/profil/vehicule').set(yasmine.auth).send({ marque: 'Kia', couleur: ' ' });
    expect(res.status).toBe(400);
    expect(res.body.champs).toEqual(['couleur', 'immatriculation']);
    expect(await Vehicule.count({ where: { userId: yasmine.user.id } })).toBe(0);
  });

  test('profil sans prénom', async () => {
    const res = await request(app).put('/api/profil').set(yasmine.auth).send({ nom: 'C', prenom: '' });
    expect(res.status).toBe(400);
    expect(res.body.champs).toEqual(['prenom']);
  });
});

describe('Profil : modification et validations', () => {
  test('modifie le profil, les préférences inconnues sont ignorées', async () => {
    const res = await request(app)
      .put('/api/profil')
      .set(yasmine.auth)
      .send({
        nom: 'Ben Ali',
        prenom: 'Yasmine',
        telephone: '+216 50 000 111',
        photoUrl: 'https://exemple.tn/photo.jpg',
        preferences: { nonFumeur: true, musique: false, piratage: true },
      });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ nom: 'Ben Ali', telephone: '+216 50 000 111' });
    expect(res.body.user.preferences).toEqual({ nonFumeur: true, musique: false });
    expect(res.body.user.motDePasseHash).toBeUndefined();
  });

  test.each([
    [{ telephone: 'abc' }, 'telephone'],
    [{ photoUrl: 'javascript:alert(1)' }, 'photoUrl'],
  ])('valeur invalide %o : 400', async (champ, nom) => {
    const res = await request(app).put('/api/profil').set(yasmine.auth).send({ nom: 'C', prenom: 'Y', ...champ });
    expect(res.status).toBe(400);
    expect(res.body.champs).toEqual([nom]);
  });

  test('immatriculation invalide : 400', async () => {
    const res = await request(app).put('/api/profil/vehicule').set(yasmine.auth).send({ ...vehiculeValide, immatriculation: '<script>' });
    expect(res.status).toBe(400);
  });

  test('utilisateur inconnu : 404 ; sans jeton : 401', async () => {
    expect((await request(app).get('/api/profil/utilisateurs/9999').set(karim.auth)).status).toBe(404);
    expect((await request(app).get('/api/profil')).status).toBe(401);
  });
});
