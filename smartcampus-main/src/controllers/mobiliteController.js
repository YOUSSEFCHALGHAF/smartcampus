// SMARTC-12, SMARTC-8, SMARTC-9, SMARTC-10, SMARTC-11 : contrôleurs (même modèle que notificationController)
const profilService = require('../services/profilService');
const trajetService = require('../services/trajetService');
const reservationService = require('../services/reservationService');
const annulationService = require('../services/annulationService'); // SMARTC-15
const enveloppe = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json(await fn(req));
  } catch (err) {
    next(err);
  }
};

const id = (req) => Number(req.params.id);

module.exports = {
  // SMARTC-12
  lireProfil: enveloppe((req) => profilService.lireProfil(req.user)),
  modifierProfil: enveloppe((req) => profilService.modifierProfil(req.user, req.body || {})),
  enregistrerVehicule: enveloppe((req) => profilService.enregistrerVehicule(req.user, req.body || {})),
  profilPublic: enveloppe(async (req) => {
    const profil = await profilService.profilPublic(id(req), req.user.id);
    if (!profil) {
      const err = new Error('Utilisateur introuvable.');
      err.status = 404;
      throw err;
    }
    return { profil };
  }),
  // SMARTC-8
  publier: enveloppe((req) => trajetService.publier(req.user, req.body || {}), 201),
  mesTrajets: enveloppe((req) => trajetService.mesTrajets(req.user)),
  detail: enveloppe((req) => trajetService.detail(req.user, id(req))),
  // SMARTC-9
  rechercher: enveloppe((req) => trajetService.rechercher(req.user, req.query)),
  // SMARTC-10
  demander: enveloppe((req) => reservationService.demander(req.user, id(req)), 201),
  mesReservations: enveloppe((req) => reservationService.mesReservations(req.user)),
  // SMARTC-11
  accepter: enveloppe((req) => reservationService.accepter(req.user, id(req))),
  refuser: enveloppe((req) => reservationService.refuser(req.user, id(req))),
    // SMARTC-15
  annulerReservation: enveloppe((req) => annulationService.annulerReservation(req.user, id(req))),
  annulerTrajet: enveloppe((req) => annulationService.annulerTrajet(req.user, id(req))),
};
