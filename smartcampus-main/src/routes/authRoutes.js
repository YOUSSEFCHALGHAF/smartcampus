// Associe les URL /api/auth/... aux contrôleurs
const express = require('express');
const rateLimit = require('express-rate-limit');
const authController = require('../controllers/authController');
const inscriptionController = require('../controllers/inscriptionController');
const authentifier = require('../middlewares/auth');

const router = express.Router();

// BNF-05 : au maximum 10 tentatives de connexion par 15 minutes et par adresse IP
const limiteConnexion = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_MAX_TENTATIVES) || 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.' },
});

// SMARTC-6 : limite aussi les inscriptions et renvois de lien (évite l'envoi massif d'e-mails)
const limiteInscription = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.INSCRIPTION_MAX_TENTATIVES) || 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: "Trop de demandes d'inscription. Réessayez dans 15 minutes." },
});

router.post('/inscription', limiteInscription, inscriptionController.inscrire); // publique
router.post('/verifier-email', limiteInscription, inscriptionController.verifierEmail); // publique (mot de passe demandé : limité)
router.post('/renvoyer-verification', limiteInscription, inscriptionController.renvoyerVerification); // publique
router.post('/login', limiteConnexion, authController.login); // publique
router.post('/logout', authentifier, authController.logout); // protégée
router.get('/me', authentifier, authController.me); // protégée

module.exports = router;
