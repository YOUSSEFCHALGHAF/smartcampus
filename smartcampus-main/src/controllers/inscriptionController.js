// SMARTC-6 : reçoit les requêtes d'inscription et appelle le service
const inscriptionService = require('../services/inscriptionService');

async function inscrire(req, res, next) {
  try {
    const resultat = await inscriptionService.inscrire(req.body || {});
    res.status(201).json(resultat);
  } catch (err) {
    next(err);
  }
}

async function verifierEmail(req, res, next) {
  try {
    const { token, motDePasse } = req.body || {};
    const resultat = await inscriptionService.verifierEmail(token, motDePasse);
    res.status(200).json(resultat);
  } catch (err) {
    next(err);
  }
}

async function renvoyerVerification(req, res, next) {
  try {
    const { email } = req.body || {};
    const resultat = await inscriptionService.renvoyerVerification(email);
    res.status(200).json(resultat);
  } catch (err) {
    next(err);
  }
}

module.exports = { inscrire, verifierEmail, renvoyerVerification };
