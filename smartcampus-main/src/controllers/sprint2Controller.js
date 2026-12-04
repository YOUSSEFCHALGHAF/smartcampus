// Sprint 2 : SMARTC-16, 17, 18, 19, 20, 21 (même modèle que mobiliteController)
const pointsService = require('../services/pointsService');
const salleService = require('../services/salleService');
const reservationSalleService = require('../services/reservationSalleService');

const enveloppe = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json(await fn(req));
  } catch (err) {
    next(err);
  }
};
const id = (req) => Number(req.params.id);
const corps = (req) => req.body || {};

module.exports = {
  // SMARTC-20
  confirmerTrajet: enveloppe((req) => pointsService.confirmerTrajet(req.user, id(req))),
  lireSolde: enveloppe((req) => pointsService.lireSolde(req.user)),
  // SMARTC-16 / 17
  listerSalles: enveloppe((req) => salleService.lister(req.query)),
  detailSalle: enveloppe((req) => salleService.detail(id(req))),
  planningSalle: enveloppe((req) => salleService.planning(id(req), req.query.date)),
  recevoirMesure: enveloppe((req) => salleService.recevoirMesure(req.get('X-Capteur-Cle'), id(req), corps(req))),
  // SMARTC-18 / 19 / 21
  reserverSalle: enveloppe((req) => reservationSalleService.reserver(req.user, id(req), corps(req)), 201),
  mesReservationsSalles: enveloppe((req) => reservationSalleService.mesReservations(req.user)),
  modifierReservationSalle: enveloppe((req) => reservationSalleService.modifier(req.user, id(req), corps(req))),
  annulerReservationSalle: enveloppe((req) => reservationSalleService.annuler(req.user, id(req))),
  libererSalle: enveloppe((req) => reservationSalleService.liberer(req.user, id(req))),
  checkin: enveloppe((req) => reservationSalleService.checkin(req.user, corps(req).code)),
};
