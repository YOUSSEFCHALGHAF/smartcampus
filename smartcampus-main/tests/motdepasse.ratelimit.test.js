// Fichier : tests/motdepasse.ratelimit.test.js
// SMARTC-52 / BNF-05 : on ne peut pas demander des e-mails de réinitialisation sans limite.
// La valeur est fixée ici, AVANT le chargement de l'application (setup-env.js met 1000).
process.env.RESET_MAX_DEMANDES = '3';

const request = require('supertest');
const app = require('../src/app');
const { sequelize } = require('../src/models');

beforeAll(() => sequelize.sync({ force: true }));
afterAll(() => sequelize.close());

test('la 4e demande en 15 minutes est bloquée (429)', async () => {
  for (let i = 0; i < 3; i += 1) {
    const res = await request(app).post('/api/auth/mot-de-passe-oublie').send({ email: 'x@univ.tn' });
    expect(res.status).toBe(200);
  }
  const bloquee = await request(app).post('/api/auth/mot-de-passe-oublie').send({ email: 'x@univ.tn' });
  expect(bloquee.status).toBe(429);
});