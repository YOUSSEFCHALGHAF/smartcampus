// URL du module Mobilité Verte (toutes protégées par le jeton)
const express = require('express');
const c = require('../controllers/mobiliteController');
const s2 = require('../controllers/sprint2Controller');
const authentifier = require('../middlewares/auth');

// /api/profil : SMARTC-12
const profil = express.Router();
profil.use(authentifier);
profil.get('/', c.lireProfil);
profil.put('/', c.modifierProfil);
profil.put('/vehicule', c.enregistrerVehicule);
profil.get('/utilisateurs/:id', c.profilPublic);

// /api/trajets : SMARTC-8, SMARTC-9, SMARTC-10
const trajets = express.Router();
trajets.use(authentifier);
trajets.post('/', c.publier); // SMARTC-8
trajets.get('/', c.rechercher); // SMARTC-9 : ?depart=&arrivee=&date=&heure=&tolerance=
trajets.get('/mes', c.mesTrajets);
trajets.get('/:id', c.detail);
trajets.post('/:id/reservations', c.demander); // SMARTC-10
trajets.patch('/:id/annuler', c.annulerTrajet); // SMARTC-15 (le conducteur)
// /api/reservations : SMARTC-10, SMARTC-11
const reservations = express.Router();
reservations.use(authentifier);
reservations.get('/mes', c.mesReservations);
reservations.patch('/:id/accepter', c.accepter); // SMARTC-11
reservations.patch('/:id/refuser', c.refuser);
reservations.patch('/:id/annuler', c.annulerReservation); // SMARTC-15 (le passager) // SMARTC-11
reservations.post('/:id/confirmer-trajet', s2.confirmerTrajet); // SMARTC-20

module.exports = { profil, trajets, reservations };
