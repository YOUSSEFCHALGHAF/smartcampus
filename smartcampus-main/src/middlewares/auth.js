// Fichier : src/middlewares/auth.js
// Protège les routes : il faut un jeton valide et non révoqué
const { User } = require('../models');
const authService = require('../services/authService');
const HttpError = require('../utils/HttpError');

async function authentifier(req, res, next) {
  try {
    // L'en-tête attendu : "Authorization: Bearer <jeton>"
    const [type, token] = (req.headers.authorization || '').split(' ');
    if (type !== 'Bearer' || !token) {
      throw new HttpError(401, 'Authentification requise.', { redirect: '/login.html' });
    }

    const payload = await authService.verifierToken(token);

    const user = await User.findByPk(payload.sub);
    // SMARTC-14 CA3 : jeton émis avant un changement de mot de passe → refusé
    // (les jetons créés avant cette version n'ont pas de "ver" : ils valent 0)
    if (!user || (payload.ver ?? 0) !== user.versionJeton) {
      throw new HttpError(401, 'Session expirée ou invalide.', { redirect: '/login.html' });
    }

    req.user = user; // l'utilisateur connecté, disponible dans les contrôleurs
    req.tokenPayload = payload; // utile pour la déconnexion (jti, exp)
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = authentifier;