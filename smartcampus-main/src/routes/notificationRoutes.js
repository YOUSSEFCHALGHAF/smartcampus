// URL /api/notifications/... (toutes protégées par le jeton)
const express = require('express');
const controller = require('../controllers/notificationController');
const authentifier = require('../middlewares/auth');

const router = express.Router();
router.use(authentifier);

router.get('/', controller.lister); // CA3 : 30 jours, non lues d'abord
router.post('/lire-tout', controller.toutMarquerLu);
router.get('/preferences', controller.lirePreferences);
router.put('/preferences/:type', controller.modifierPreference); // CA2
router.patch('/:id/lue', controller.marquerLue);

// Simulation d'événement pour la démo (absente en production)
if (process.env.NODE_ENV !== 'production') {
  router.post('/simuler', controller.simuler);
}

module.exports = router;
