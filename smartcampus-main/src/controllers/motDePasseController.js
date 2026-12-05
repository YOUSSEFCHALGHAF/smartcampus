// Fichier : src/controllers/motDePasseController.js
// SMARTC-14 : reçoit les requêtes « mot de passe oublié » et appelle le service
const motDePasseService = require('../services/motDePasseService');

// POST /api/auth/mot-de-passe-oublie   { email }   (CA1)
async function demander(req, res, next) {
  try {
    const { email } = req.body || {};
    res.status(200).json(await motDePasseService.demanderReinitialisation(email));
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/verifier-reinitialisation   { token }   (CA2)
async function verifier(req, res, next) {
  try {
    const { token } = req.body || {};
    res.status(200).json(await motDePasseService.verifierLien(token));
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/renvoyer-reinitialisation   { token }   (CA2)
async function renvoyer(req, res, next) {
  try {
    const { token } = req.body || {};
    res.status(200).json(await motDePasseService.renvoyerLien(token));
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/reinitialiser-mot-de-passe   { token, motDePasse }   (CA3)
async function reinitialiser(req, res, next) {
  try {
    const { token, motDePasse } = req.body || {};
    res.status(200).json(await motDePasseService.reinitialiser(token, motDePasse));
  } catch (err) {
    next(err);
  }
}

module.exports = { demander, verifier, renvoyer, reinitialiser };