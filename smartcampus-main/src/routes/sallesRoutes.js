// Module Smart Spaces (SMARTC-16 à 21) + points verts (SMARTC-20)
const express = require('express');
const rateLimit = require('express-rate-limit');
const c = require('../controllers/sprint2Controller');
const authentifier = require('../middlewares/auth');

// /api/salles : SMARTC-16, 17, 18
const salles = express.Router();
salles.use(authentifier);
salles.get('/', c.listerSalles);
salles.get('/:id', c.detailSalle);
salles.get('/:id/planning', c.planningSalle);
salles.post('/:id/reservations', c.reserverSalle);

// /api/reservations-salles : SMARTC-18, 19, 21
const reservationsSalles = express.Router();
reservationsSalles.use(authentifier);
reservationsSalles.get('/mes', c.mesReservationsSalles);
reservationsSalles.post('/checkin', c.checkin); // SMARTC-21
reservationsSalles.patch('/:id', c.modifierReservationSalle); // SMARTC-19 CA1
reservationsSalles.patch('/:id/annuler', c.annulerReservationSalle); // SMARTC-19 CA2
reservationsSalles.patch('/:id/liberer', c.libererSalle); // SMARTC-19 CA3

// /api/capteurs : SMARTC-17 (appelé par les capteurs ou le simulateur, protégé par une clé)
const capteurs = express.Router();
capteurs.use(rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }));
capteurs.post('/:id', c.recevoirMesure);

// /api/points : SMARTC-20
const points = express.Router();
points.use(authentifier);
points.get('/', c.lireSolde);

module.exports = { salles, reservationsSalles, capteurs, points };
