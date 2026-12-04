// Outils communs aux tests du module Mobilité Verte (pas un fichier de test)
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const { User, Vehicule } = require('../src/models');
const emailService = require('../src/services/emailService');

const MOT_DE_PASSE = 'Passw0rd!';
let hash;

// Aucun e-mail réel pendant les tests
emailService.setTransporter({ sendMail: async () => ({ messageId: 'test' }) });

/** Crée un utilisateur vérifié, le connecte et renvoie { user, auth } */
async function utilisateur(prenom, extra = {}) {
  hash = hash || (await bcrypt.hash(MOT_DE_PASSE, 4));
  const user = await User.create({
    nom: 'Test',
    prenom,
    email: `${prenom.toLowerCase()}@univ.tn`,
    motDePasseHash: hash,
    ...extra,
  });
  const { body } = await request(app).post('/api/auth/login').send({ email: user.email, motDePasse: MOT_DE_PASSE });
  return { user, auth: { Authorization: `Bearer ${body.token}` } };
}

/** Utilisateur avec un véhicule (peut publier des trajets) */
async function conducteur(prenom, extra = {}) {
  const u = await utilisateur(prenom, extra);
  await Vehicule.create({ userId: u.user.id, marque: 'Peugeot', couleur: 'Gris', immatriculation: '123 TU 4567' });
  return u;
}

/** Date locale dans N jours à HH:MM, au format accepté par l'API */
function dansJours(n, heure = '08:00') {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const [h, m] = heure.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

function jourIso(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Publie un trajet par l'API */
function publier(auth, champs = {}) {
  return request(app)
    .post('/api/trajets')
    .set(auth)
    .send({
      depart: 'Ariana',
      arrivee: 'Campus Polytech',
      dateDepart: dansJours(1, '08:00').toISOString(),
      places: 3,
      ...champs,
    });
}

module.exports = { app, request, utilisateur, conducteur, dansJours, jourIso, publier, MOT_DE_PASSE };
