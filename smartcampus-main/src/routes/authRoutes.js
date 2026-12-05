// Fichier : src/routes/authRoutes.js
// Associe les URL /api/auth/... aux contrôleurs
const express = require('express');
const rateLimit = require('express-rate-limit');
const authController = require('../controllers/authController');
const inscriptionController = require('../controllers/inscriptionController');
const motDePasseController = require('../controllers/motDePasseController'); // SMARTC-14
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

// SMARTC-14 / BNF-05 : au maximum 5 e-mails « mot de passe oublié » par 15 minutes et par IP
// (empêche d'inonder une boîte mail ou de tester des adresses en masse)
const limiteReinitialisation = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.RESET_MAX_DEMANDES) || 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Trop de demandes. Réessayez dans 15 minutes.' },
});

// SMARTC-14 : au maximum 20 essais de lien par 15 minutes et par IP
// (compteur séparé de la connexion : ouvrir la page du lien ne bloque pas le login)
const limiteLien = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.RESET_MAX_ESSAIS) || 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Trop de tentatives. Réessayez dans 15 minutes.' },
});

router.post('/inscription', limiteInscription, inscriptionController.inscrire); // publique
router.post('/verifier-email', limiteInscription, inscriptionController.verifierEmail); // publique (mot de passe demandé : limité)
router.post('/renvoyer-verification', limiteInscription, inscriptionController.renvoyerVerification); // publique
router.post('/login', limiteConnexion, authController.login); // publique
router.post('/logout', authentifier, authController.logout); // protégée
router.get('/me', authentifier, authController.me); // protégée

// SMARTC-14 : mot de passe oublié (routes publiques : on n'est pas connecté).
// Le jeton est envoyé dans le corps (POST) et non dans l'URL : il ne finit pas dans les journaux.
router.post('/mot-de-passe-oublie', limiteReinitialisation, motDePasseController.demander);
router.post('/verifier-reinitialisation', limiteLien, motDePasseController.verifier);
router.post('/renvoyer-reinitialisation', limiteReinitialisation, motDePasseController.renvoyer);
router.post('/reinitialiser-mot-de-passe', limiteLien, motDePasseController.reinitialiser);

module.exports = router;