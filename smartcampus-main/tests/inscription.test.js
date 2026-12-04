// SMARTC-6 [BF-CPT-01] : un test (au moins) par critère d'acceptation + cas limites
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const { sequelize, User } = require('../src/models');
const { setTransporter } = require('../src/services/emailService');
const {
  MESSAGE_INSCRIPTION,
  MESSAGE_LIEN_INVALIDE,
  MESSAGE_RENVOI,
} = require('../src/services/inscriptionService');

// On remplace l'envoi d'e-mails par une boîte de réception en mémoire
let emails = [];
beforeAll(async () => {
  await sequelize.sync({ force: true });
  setTransporter({ sendMail: async (msg) => { emails.push(msg); return { messageId: 'test' }; } });
});
beforeEach(() => { emails = []; });
afterAll(() => sequelize.close());

function inscription(champs = {}) {
  return request(app)
    .post('/api/auth/inscription')
    .send({
      prenom: 'Karim',
      nom: 'T',
      email: 'karim@univ.tn',
      motDePasse: 'Passw0rd!',
      consentementRgpd: true,
      ...champs,
    });
}

function jetonDuDernierEmail() {
  const dernier = emails[emails.length - 1];
  const lien = dernier.text.match(/https?:\/\/\S+\/verifier\.html\?token=([a-f0-9]+)/);
  return lien && lien[1];
}

function verifier(token, motDePasse = 'Passw0rd!') {
  return request(app).post('/api/auth/verifier-email').send({ token, motDePasse });
}

function connexion(email, motDePasse = 'Passw0rd!') {
  return request(app).post('/api/auth/login').send({ email, motDePasse });
}

describe('CA1 - adresse universitaire valide : e-mail de vérification envoyé', () => {
  test('201, compte créé inactif, mot de passe haché, consentement enregistré', async () => {
    const res = await inscription();

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ message: MESSAGE_INSCRIPTION });

    const user = await User.findOne({ where: { email: 'karim@univ.tn' } });
    expect(user.emailVerifie).toBe(false);
    expect(user.role).toBe('ETUDIANT');
    expect(user.consentementRgpdLe).toBeInstanceOf(Date);
    expect(user.motDePasseHash).not.toBe('Passw0rd!');
    expect(await bcrypt.compare('Passw0rd!', user.motDePasseHash)).toBe(true);

    // Un seul e-mail, à la bonne adresse, avec un lien de vérification
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe('karim@univ.tn');
    expect(jetonDuDernierEmail()).toHaveLength(64);
    // Seule l'empreinte du jeton est stockée en base
    expect(user.verificationTokenHash).not.toBe(jetonDuDernierEmail());
  });

  test("l'e-mail est normalisé et un sous-domaine de l'université est accepté", async () => {
    const res = await inscription({ email: '  Salma.B@Enseignant.UNIV.tn ', role: 'ENSEIGNANT' });
    expect(res.status).toBe(201);
    const user = await User.findOne({ where: { email: 'salma.b@enseignant.univ.tn' } });
    // Sécurité : le rôle n'est que « demandé », il sera validé par un administrateur (SMARTC-24)
    expect(user.role).toBe('ETUDIANT');
    expect(user.roleDemande).toBe('ENSEIGNANT');
  });

  test('aucune donnée sensible dans la réponse', async () => {
    const res = await inscription({ email: 'mehdi@univ.tn' });
    expect(JSON.stringify(res.body)).not.toMatch(/motDePasse|token|Hash/i);
  });
});

describe('CA2 - adresse hors domaine refusée', () => {
  test.each(['karim@gmail.com', 'karim@univ.tn.fake.com', 'karim@fakeuniv.tn'])(
    '%s : 400 avec un message explicite, aucun compte ni e-mail',
    async (email) => {
      const res = await inscription({ email });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/universitaires/);
      expect(await User.count({ where: { email } })).toBe(0);
      expect(emails).toHaveLength(0);
    }
  );
});

describe('Validation du formulaire', () => {
  test('consentement RGPD non coché : 400', async () => {
    const res = await inscription({ email: 'a1@univ.tn', consentementRgpd: false });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/confidentialité/);
  });

  test.each(['court1', 'sanschiffre', '12345678'])('mot de passe trop faible (%s) : 400', async (motDePasse) => {
    const res = await inscription({ email: 'a2@univ.tn', motDePasse });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/8 caractères/);
  });

  test('champ obligatoire manquant : 400', async () => {
    const res = await inscription({ prenom: '' });
    expect(res.status).toBe(400);
  });

  test('e-mail mal formé : 400', async () => {
    const res = await inscription({ email: 'pas-un-email' });
    expect(res.status).toBe(400);
  });

  test('impossible de s\'inscrire comme ADMIN : 400', async () => {
    const res = await inscription({ email: 'a3@univ.tn', role: 'ADMIN' });
    expect(res.status).toBe(400);
    expect(await User.count({ where: { email: 'a3@univ.tn' } })).toBe(0);
  });
});

describe('Adresse déjà inscrite (pas de fuite d\'information)', () => {
  test('compte déjà vérifié : même réponse, aucun doublon, mot de passe inchangé', async () => {
    await User.create({
      nom: 'C', prenom: 'Yasmine', email: 'yasmine@univ.tn',
      motDePasseHash: await bcrypt.hash('Ancien1!', 4),
    });

    const res = await inscription({ email: 'yasmine@univ.tn', motDePasse: 'Nouveau1!' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ message: MESSAGE_INSCRIPTION });
    expect(await User.count({ where: { email: 'yasmine@univ.tn' } })).toBe(1);
    expect((await connexion('yasmine@univ.tn', 'Ancien1!')).status).toBe(200);
    // Le titulaire est prévenu, sans lien de vérification
    expect(emails).toHaveLength(1);
    expect(jetonDuDernierEmail()).toBeNull();
  });

  test('compte pas encore vérifié : un nouveau lien remplace l\'ancien', async () => {
    await inscription({ email: 'double@univ.tn' });
    const premierJeton = jetonDuDernierEmail();
    await inscription({ email: 'double@univ.tn' });
    const secondJeton = jetonDuDernierEmail();

    expect(secondJeton).not.toBe(premierJeton);
    expect((await verifier(premierJeton)).status).toBe(400);
    expect((await verifier(secondJeton)).status).toBe(200);
  });
});

describe('Sécurité : pré-détournement de compte', () => {
  test("quelqu'un inscrit l'adresse d'un autre : le vrai titulaire garde la main", async () => {
    // 1. L'attaquant inscrit l'adresse de Sami avec SON mot de passe (il ne reçoit pas le lien)
    await inscription({ email: 'sami@univ.tn', motDePasse: 'Attaque1!' });
    const jetonAttaquant = jetonDuDernierEmail();

    // 2. Sami s'inscrit à son tour : ses informations remplacent celles de l'attaquant
    await inscription({ email: 'sami@univ.tn', motDePasse: 'MonSecret9' });
    const jetonSami = jetonDuDernierEmail();

    // L'ancien lien ne marche plus, et le mot de passe de l'attaquant n'active rien
    expect((await verifier(jetonAttaquant, 'Attaque1!')).status).toBe(400);
    expect((await verifier(jetonSami, 'Attaque1!')).status).toBe(400);

    // Sami active avec son propre mot de passe ; l'attaquant ne peut pas se connecter
    expect((await verifier(jetonSami, 'MonSecret9')).status).toBe(200);
    expect((await connexion('sami@univ.tn', 'MonSecret9')).status).toBe(200);
    expect((await connexion('sami@univ.tn', 'Attaque1!')).status).toBe(401);
  });

  test("si l'attaquant se réinscrit en dernier, le titulaire ne peut pas activer son mot de passe à lui", async () => {
    await inscription({ email: 'lina@univ.tn', motDePasse: 'MonSecret9' });
    await inscription({ email: 'lina@univ.tn', motDePasse: 'Attaque1!' });
    const dernierJeton = jetonDuDernierEmail();

    // Lina clique sur le lien et tape SON mot de passe : refusé, compte toujours inactif
    const res = await verifier(dernierJeton, 'MonSecret9');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Mot de passe incorrect/);
    expect((await User.findOne({ where: { email: 'lina@univ.tn' } })).emailVerifie).toBe(false);
    // L'attaquant n'a pas le lien : il ne peut rien activer
  });
});

describe('CA3 - lien de vérification valable 24 heures', () => {
  test('mauvais mot de passe : refusé, le lien reste utilisable', async () => {
    await inscription({ email: 'oubli@univ.tn' });
    const token = jetonDuDernierEmail();

    expect((await verifier(token, 'Mauvais99')).status).toBe(400);
    expect((await request(app).post('/api/auth/verifier-email').send({ token })).status).toBe(400);
    expect((await verifier(token)).status).toBe(200);
  });

  test('avant vérification la connexion est refusée (403), après elle fonctionne', async () => {
    await inscription({ email: 'nadia@univ.tn' });
    const token = jetonDuDernierEmail();

    const avant = await connexion('nadia@univ.tn');
    expect(avant.status).toBe(403);
    expect(avant.body.verificationRequise).toBe(true);
    expect(avant.body.token).toBeUndefined();

    const verif = await verifier(token);
    expect(verif.status).toBe(200);
    expect(verif.body.redirect).toBe('/login.html');

    const apres = await connexion('nadia@univ.tn');
    expect(apres.status).toBe(200);
    expect(apres.body.token).toBeDefined();
  });

  test('un lien ne sert qu\'une seule fois', async () => {
    await inscription({ email: 'unique@univ.tn' });
    const token = jetonDuDernierEmail();
    await verifier(token);

    const deuxieme = await verifier(token);
    expect(deuxieme.status).toBe(400);
    expect(deuxieme.body.message).toBe(MESSAGE_LIEN_INVALIDE);
  });

  test('un lien de plus de 24 heures est refusé et le compte reste inactif', async () => {
    await inscription({ email: 'tard@univ.tn' });
    const token = jetonDuDernierEmail();
    const user = await User.findOne({ where: { email: 'tard@univ.tn' } });
    user.verificationExpireLe = new Date(Date.now() - 1000); // 24 h écoulées
    await user.save();

    const res = await verifier(token);
    expect(res.status).toBe(400);
    await user.reload();
    expect(user.emailVerifie).toBe(false);
  });

  test('le lien expire bien 24 heures après l\'inscription', async () => {
    const avant = Date.now();
    await inscription({ email: 'delai@univ.tn' });
    const user = await User.findOne({ where: { email: 'delai@univ.tn' } });
    const ecart = user.verificationExpireLe.getTime() - avant;
    expect(ecart).toBeGreaterThanOrEqual(24 * 3600 * 1000 - 1000);
    expect(ecart).toBeLessThanOrEqual(24 * 3600 * 1000 + 5000);
  });

  test('jeton absent ou inventé : 400', async () => {
    expect((await request(app).post('/api/auth/verifier-email').send({})).status).toBe(400);
    expect((await verifier('a'.repeat(64))).status).toBe(400);
  });

  test('renvoi du lien : nouveau lien pour un compte inactif, même réponse sinon', async () => {
    await inscription({ email: 'perdu@univ.tn' });
    emails = [];

    const res = await request(app).post('/api/auth/renvoyer-verification').send({ email: 'Perdu@univ.tn' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: MESSAGE_RENVOI });
    expect(emails).toHaveLength(1);
    expect((await verifier(jetonDuDernierEmail())).status).toBe(200);

    emails = [];
    const inconnu = await request(app).post('/api/auth/renvoyer-verification').send({ email: 'inconnu@univ.tn' });
    expect(inconnu.body).toEqual({ message: MESSAGE_RENVOI });
    const dejaVerifie = await request(app).post('/api/auth/renvoyer-verification').send({ email: 'perdu@univ.tn' });
    expect(dejaVerifie.body).toEqual({ message: MESSAGE_RENVOI });
    expect(emails).toHaveLength(0);
  });
});
