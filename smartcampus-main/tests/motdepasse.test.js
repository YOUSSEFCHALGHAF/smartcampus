// Fichier : tests/motdepasse.test.js
// SMARTC-52 : tests de SMARTC-14 [BF-CPT-03] Réinitialiser son mot de passe
const { app, request, utilisateur, MOT_DE_PASSE } = require('./helpers');
const { sequelize, User } = require('../src/models');
const emailService = require('../src/services/emailService');
const { MESSAGE_DEMANDE, MESSAGE_REGLE } = require('../src/services/motDePasseService');

const NOUVEAU = 'NouveauMdp2026';
const emails = []; // e-mails "envoyés" pendant les tests (aucun vrai envoi)

// Lit le jeton dans le lien du dernier e-mail reçu par cette adresse (comme l'utilisateur)
function jetonRecu(adresse) {
  const mail = [...emails].reverse().find((m) => m.to === adresse);
  const trouve = mail && mail.text.match(/nouveau-mot-de-passe\.html\?token=([a-f0-9]{64})/);
  return trouve ? trouve[1] : null;
}

const demander = (email) => request(app).post('/api/auth/mot-de-passe-oublie').send({ email });
const verifier = (token) => request(app).post('/api/auth/verifier-reinitialisation').send({ token });
const renvoyer = (token) => request(app).post('/api/auth/renvoyer-reinitialisation').send({ token });
const reinitialiser = (token, motDePasse) =>
  request(app).post('/api/auth/reinitialiser-mot-de-passe').send({ token, motDePasse });
const connexion = (email, motDePasse) =>
  request(app).post('/api/auth/login').send({ email, motDePasse });

// Simule « 1 heure plus tard » : le lien de ce compte est expiré
function faireExpirer(email) {
  return User.update({ reinitExpireLe: new Date(Date.now() - 1000) }, { where: { email } });
}

beforeAll(async () => {
  await sequelize.sync({ force: true });
  // Après helpers.js (qui installe un transport muet) : on garde une copie des e-mails
  emailService.setTransporter({ sendMail: async (m) => { emails.push(m); return {}; } });
});

beforeEach(() => {
  emails.length = 0;
});

afterAll(() => sequelize.close());

// ---------------------------------------------------------------------------
describe('CA1 - adresse inscrite : je reçois un lien valable 1 heure', () => {
  let yasmine;
  beforeAll(async () => {
    ({ user: yasmine } = await utilisateur('Yasmine'));
  });

  test('envoie un e-mail avec un lien qui expire dans 1 heure', async () => {
    const avant = Date.now();
    const res = await demander('yasmine@univ.tn');

    expect(res.status).toBe(200);
    expect(res.body.message).toBe(MESSAGE_DEMANDE);
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe('yasmine@univ.tn');
    expect(emails[0].text).toContain('valable 1 heure');

    const token = jetonRecu('yasmine@univ.tn');
    expect(token).toMatch(/^[a-f0-9]{64}$/);

    await yasmine.reload();
    const duree = yasmine.reinitExpireLe.getTime() - avant;
    expect(duree).toBeGreaterThan(59 * 60 * 1000);
    expect(duree).toBeLessThanOrEqual(60 * 60 * 1000 + 5000);

    expect((await verifier(token)).body.valide).toBe(true);
  });

  test("BNF-05 : le jeton n'est jamais stocké en clair ni renvoyé par l'API", async () => {
    await demander('yasmine@univ.tn');
    const token = jetonRecu('yasmine@univ.tn');
    await yasmine.reload();
    expect(yasmine.reinitTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(yasmine.reinitTokenHash).not.toBe(token);

    const { body } = await connexion('yasmine@univ.tn', MOT_DE_PASSE);
    expect(body.user.reinitTokenHash).toBeUndefined();
    expect(body.user.reinitExpireLe).toBeUndefined();
    expect(body.user.versionJeton).toBeUndefined();
  });

  test('BNF-05 : adresse inconnue → même réponse, mais aucun e-mail', async () => {
    const res = await demander('inconnu@univ.tn');
    expect(res.status).toBe(200);
    expect(res.body.message).toBe(MESSAGE_DEMANDE);
    expect(emails).toHaveLength(0);
  });

  test("l'adresse est acceptée avec des majuscules et des espaces", async () => {
    await demander('  YASMINE@Univ.TN ');
    expect(emails.map((m) => m.to)).toEqual(['yasmine@univ.tn']);
  });

  test('une nouvelle demande remplace le lien précédent', async () => {
    await demander('yasmine@univ.tn');
    const premier = jetonRecu('yasmine@univ.tn');
    await demander('yasmine@univ.tn');
    const second = jetonRecu('yasmine@univ.tn');

    expect((await verifier(premier)).body.code).toBe('LIEN_INVALIDE');
    expect((await verifier(second)).status).toBe(200);
  });

  test('adresse manquante → 400', async () => {
    expect((await demander(undefined)).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
describe("CA2 - lien expiré : un message s'affiche et un nouveau lien m'est proposé", () => {
  beforeAll(async () => {
    await utilisateur('Amine');
  });

  test('ouvrir un lien expiré → 410 LIEN_EXPIRE avec un message explicite', async () => {
    await demander('amine@univ.tn');
    const token = jetonRecu('amine@univ.tn');
    await faireExpirer('amine@univ.tn');

    const res = await verifier(token);
    expect(res.status).toBe(410);
    expect(res.body.code).toBe('LIEN_EXPIRE');
    expect(res.body.message).toContain('a expiré');
    expect(res.body.message).toContain('nouveau lien');
  });

  test('un lien expiré ne permet pas de changer le mot de passe', async () => {
    await demander('amine@univ.tn');
    const token = jetonRecu('amine@univ.tn');
    await faireExpirer('amine@univ.tn');

    expect((await reinitialiser(token, NOUVEAU)).status).toBe(410);
    expect((await connexion('amine@univ.tn', MOT_DE_PASSE)).status).toBe(200); // inchangé
  });

  test('« M’envoyer un nouveau lien » : un nouveau lien valide part à la même adresse', async () => {
    await demander('amine@univ.tn');
    const expire = jetonRecu('amine@univ.tn');
    await faireExpirer('amine@univ.tn');
    emails.length = 0;

    const res = await renvoyer(expire);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Un nouveau lien valable 1 heure a été envoyé à a***@univ.tn.');
    const nouveau = jetonRecu('amine@univ.tn');
    expect(nouveau).not.toBe(expire);
    expect((await verifier(nouveau)).status).toBe(200);
    expect((await verifier(expire)).body.code).toBe('LIEN_INVALIDE'); // l'ancien est remplacé
  });

  test('lien inventé ou mal formé → 400 LIEN_INVALIDE (aussi pour « renvoyer »)', async () => {
    const faux = 'a'.repeat(64);
    expect((await verifier(faux)).body.code).toBe('LIEN_INVALIDE');
    expect((await verifier('abc')).status).toBe(400);
    expect((await verifier(undefined)).status).toBe(400);
    expect((await renvoyer(faux)).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
describe("CA3 - nouveau mot de passe valide : l'ancien ne marche plus et mes sessions sont fermées", () => {
  let pc;
  beforeAll(async () => {
    ({ auth: pc } = await utilisateur('Rania')); // 1re session (ordinateur)
  });

  test('ancien mot de passe refusé, nouveau accepté, toutes les sessions fermées', async () => {
    // 2e session ouverte (téléphone)
    const telephone = {
      Authorization: `Bearer ${(await connexion('rania@univ.tn', MOT_DE_PASSE)).body.token}`,
    };
    expect((await request(app).get('/api/auth/me').set(pc)).status).toBe(200);

    await demander('rania@univ.tn');
    const res = await reinitialiser(jetonRecu('rania@univ.tn'), NOUVEAU);

    expect(res.status).toBe(200);
    expect(res.body.message).toContain('Toutes vos sessions ont été fermées');
    expect(res.body.redirect).toBe('/login.html?reinitialise=1');

    // L'ancien mot de passe ne fonctionne plus, le nouveau oui
    expect((await connexion('rania@univ.tn', MOT_DE_PASSE)).status).toBe(401);
    expect((await connexion('rania@univ.tn', NOUVEAU)).status).toBe(200);

    // Les deux sessions ouvertes avant le changement sont fermées
    for (const session of [pc, telephone]) {
      const me = await request(app).get('/api/auth/me').set(session);
      expect(me.status).toBe(401);
      expect(me.body.redirect).toBe('/login.html');
    }

    // Le titulaire est prévenu par e-mail
    expect(emails.some((m) => m.subject.includes('a été modifié'))).toBe(true);
  });

  test("un lien ne sert qu'une seule fois", async () => {
    await demander('rania@univ.tn');
    const token = jetonRecu('rania@univ.tn');

    expect((await reinitialiser(token, 'Encore1Autre')).status).toBe(200);
    const deuxieme = await reinitialiser(token, 'EtEncore2Autre');
    expect(deuxieme.status).toBe(400);
    expect(deuxieme.body.code).toBe('LIEN_INVALIDE');
  });

  test('mot de passe trop faible → 400, et le lien reste utilisable', async () => {
    await demander('rania@univ.tn');
    const token = jetonRecu('rania@univ.tn');

    for (const faible of ['court1', 'seulementdeslettres', '1234567890']) {
      const res = await reinitialiser(token, faible);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(MESSAGE_REGLE);
    }
    expect((await verifier(token)).status).toBe(200); // pas consommé
  });

  test("le nouveau mot de passe doit être différent de l'ancien", async () => {
    await demander('rania@univ.tn');
    await reinitialiser(jetonRecu('rania@univ.tn'), 'Different3Mdp');

    await demander('rania@univ.tn');
    const res = await reinitialiser(jetonRecu('rania@univ.tn'), 'Different3Mdp');
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("différent de l'ancien");
  });

  test('champs manquants → 400', async () => {
    expect((await reinitialiser(undefined, NOUVEAU)).status).toBe(400);
    expect((await reinitialiser('a'.repeat(64), undefined)).status).toBe(400);
  });
});