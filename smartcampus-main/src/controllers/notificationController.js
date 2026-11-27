const notificationService = require('../services/notificationService');

const enveloppe = (fn) => async (req, res, next) => {
  try {
    res.status(200).json(await fn(req));
  } catch (err) {
    next(err);
  }
};

// CA3
const lister = enveloppe((req) =>
  notificationService.lister(req.user.id, { limite: req.query.limite })
);
const marquerLue = enveloppe(async (req) => ({
  notification: await notificationService.marquerLue(req.user.id, Number(req.params.id)),
}));
const toutMarquerLu = enveloppe((req) => notificationService.toutMarquerLu(req.user.id));
const lirePreferences = enveloppe(async (req) => ({
  preferences: await notificationService.lirePreferences(req.user.id),
}));
// CA2
const modifierPreference = enveloppe(async (req) => ({
  preferences: await notificationService.modifierPreference(
    req.user.id,
    req.params.type,
    (req.body || {}).emailActif
  ),
}));

// Démo uniquement (désactivé en production) : déclenche un événement pour soi-même
const simuler = enveloppe(async (req) => {
  const { type } = req.body || {};
  const notification = await notificationService.notifier(req.user.id, type, {
    titre: `Événement : ${type}`,
    message: `Notification de démonstration (${type}).`,
  });
  return { notification };
});

module.exports = { lister, marquerLue, toutMarquerLu, lirePreferences, modifierPreference, simuler };
