// User story notifications : un test (au moins) par critère d'acceptation
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const { sequelize, User, Notification } = require('../src/models');
const notificationService = require('../src/services/notificationService');
const emailService = require('../src/services/emailService');

let user, autre, auth;
const envoyes = [];
const JOUR = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  await sequelize.sync({ force: true });
  const motDePasseHash = await bcrypt.hash('Passw0rd!', 4);
  user = await User.create({ nom: 'C', prenom: 'Yasmine', email: 'yasmine@univ.tn', motDePasseHash });
  autre = await User.create({ nom: 'B', prenom: 'Amine', email: 'amine@univ.tn', motDePasseHash });
  const { body } = await request(app).post('/api/auth/login').send({ email: user.email, motDePasse: 'Passw0rd!' });
  auth = { Authorization: `Bearer ${body.token}` };
  emailService.setTransporter({ sendMail: async (m) => { envoyes.push(m); return {}; } });
});

beforeEach(async () => {
  envoyes.length = 0;
  await Notification.destroy({ where: {} });
  await sequelize.models.NotificationPreference.destroy({ where: {} });
});

afterAll(() => sequelize.close());

const evt = (extra = {}) => ({ titre: 'Titre', message: 'Message', ...extra });

describe('CA1 - événement => notification in-app + e-mail', () => {
  test.each(['DEMANDE', 'ACCEPTATION', 'ANNULATION', 'RAPPEL'])('%s', async (type) => {
    await notificationService.notifier(user.id, type, evt());

    const res = await request(app).get('/api/notifications').set(auth);
    expect(res.body.notifications).toHaveLength(1);
    expect(res.body.notifications[0]).toMatchObject({ type, lue: false, emailStatut: 'ENVOYE' });
    expect(envoyes).toHaveLength(1);
    expect(envoyes[0].to).toBe(user.email);
  });

  test('type inconnu : erreur 400', async () => {
    const res = await request(app).post('/api/notifications/simuler').set(auth).send({ type: 'BIDON' });
    expect(res.status).toBe(400);
  });

  test('une panne d\'e-mail ne supprime pas la notification in-app', async () => {
    emailService.setTransporter({ sendMail: async () => { throw new Error('SMTP down'); } });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await notificationService.notifier(user.id, 'DEMANDE', evt());
    spy.mockRestore();
    emailService.setTransporter({ sendMail: async (m) => { envoyes.push(m); return {}; } });

    const res = await request(app).get('/api/notifications').set(auth);
    expect(res.body.notifications[0].emailStatut).toBe('ECHEC');
  });
});

describe('CA2 - e-mail désactivé pour un type', () => {
  test('plus d\'e-mail, mais la notification in-app reste affichée', async () => {
    const pref = await request(app)
      .put('/api/notifications/preferences/RAPPEL')
      .set(auth)
      .send({ emailActif: false });
    expect(pref.status).toBe(200);
    expect(pref.body.preferences.find((p) => p.type === 'RAPPEL').emailActif).toBe(false);

    await notificationService.notifier(user.id, 'RAPPEL', evt());
    expect(envoyes).toHaveLength(0);

    const res = await request(app).get('/api/notifications').set(auth);
    expect(res.body.notifications).toHaveLength(1);
    expect(res.body.notifications[0].emailStatut).toBe('DESACTIVE');

    // les autres types continuent d'envoyer des e-mails
    await notificationService.notifier(user.id, 'DEMANDE', evt());
    expect(envoyes).toHaveLength(1);
  });

  test('on peut réactiver, et les valeurs invalides sont refusées', async () => {
    await request(app).put('/api/notifications/preferences/RAPPEL').set(auth).send({ emailActif: false });
    await request(app).put('/api/notifications/preferences/RAPPEL').set(auth).send({ emailActif: true });
    await notificationService.notifier(user.id, 'RAPPEL', evt());
    expect(envoyes).toHaveLength(1);

    const mauvais = await request(app).put('/api/notifications/preferences/RAPPEL').set(auth).send({ emailActif: 'non' });
    expect(mauvais.status).toBe(400);
    const type = await request(app).put('/api/notifications/preferences/XXX').set(auth).send({ emailActif: true });
    expect(type.status).toBe(400);
  });

  test('par défaut tous les e-mails sont activés', async () => {
    const res = await request(app).get('/api/notifications/preferences').set(auth);
    expect(res.body.preferences).toHaveLength(4);
    expect(res.body.preferences.every((p) => p.emailActif && p.inApp)).toBe(true);
  });
});

describe('CA3 - centre de notifications', () => {
  test('30 derniers jours seulement, non lues en premier', async () => {
    const creer = (titre, jours, lue) =>
      Notification.create({
        userId: user.id, type: 'DEMANDE', titre, message: 'm', lue,
        createdAt: new Date(Date.now() - jours * JOUR),
      });
    await creer('lue récente', 1, true);
    await creer('non lue ancienne', 20, false);
    await creer('non lue récente', 2, false);
    await creer('trop vieille', 31, false);
    await Notification.create({ userId: autre.id, type: 'RAPPEL', titre: 'autre utilisateur', message: 'm' });

    const res = await request(app).get('/api/notifications').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.notifications.map((n) => n.titre)).toEqual([
      'non lue récente',
      'non lue ancienne',
      'lue récente',
    ]);
    expect(res.body.nonLues).toBe(2);
  });

  test('marquer comme lue : la notification passe après les non lues', async () => {
    const a = await Notification.create({ userId: user.id, type: 'DEMANDE', titre: 'A', message: 'm' });
    await Notification.create({ userId: user.id, type: 'DEMANDE', titre: 'B', message: 'm' });

    await request(app).patch(`/api/notifications/${a.id}/lue`).set(auth).expect(200);
    const res = await request(app).get('/api/notifications').set(auth);
    expect(res.body.notifications.map((n) => n.titre)).toEqual(['B', 'A']);
    expect(res.body.nonLues).toBe(1);

    await request(app).post('/api/notifications/lire-tout').set(auth).expect(200);
    expect((await request(app).get('/api/notifications').set(auth)).body.nonLues).toBe(0);
  });

  test('on ne peut pas lire/modifier la notification d\'un autre utilisateur', async () => {
    const n = await Notification.create({ userId: autre.id, type: 'DEMANDE', titre: 'X', message: 'm' });
    const res = await request(app).patch(`/api/notifications/${n.id}/lue`).set(auth);
    expect(res.status).toBe(404);
  });

  test('routes protégées : 401 sans jeton', async () => {
    const res = await request(app).get('/api/notifications');
    expect(res.status).toBe(401);
    expect(res.body.redirect).toBe('/login.html');
  });
});
