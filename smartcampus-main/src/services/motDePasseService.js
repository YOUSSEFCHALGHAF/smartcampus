// Fichier : src/services/motDePasseService.js
// SMARTC-14 [BF-CPT-03] : réinitialiser son mot de passe
// Même principe que la vérification de l'e-mail (SMARTC-6) : jeton aléatoire envoyé par
// e-mail, seule son empreinte SHA-256 est stockée dans la table users.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { sequelize, User } = require('../models');
const { envoyerEmail } = require('./emailService');
const { motDePasseValide } = require('./inscriptionService'); // même règle qu'à l'inscription
const HttpError = require('../utils/HttpError');

// CA1 : le lien est valable 1 heure
const DUREE_LIEN_MS = 60 * 60 * 1000;

// BNF-05 : même réponse que l'adresse soit inscrite ou non
const MESSAGE_DEMANDE =
  "Si un compte existe pour cette adresse, un e-mail contenant un lien valable 1 heure vient d'être envoyé.";

const MESSAGE_REGLE =
  'Le mot de passe doit contenir au moins 8 caractères, dont une lettre et un chiffre.';

const LIEN_INVALIDE = {
  status: 400,
  code: 'LIEN_INVALIDE',
  message: "Ce lien de réinitialisation n'est pas valide ou a déjà été utilisé.",
};

// CA2 : un message clair + la proposition d'un nouveau lien
const LIEN_EXPIRE = {
  status: 410,
  code: 'LIEN_EXPIRE',
  message: 'Ce lien a expiré (il était valable 1 heure). Vous pouvez recevoir un nouveau lien.',
};

function erreurLien({ status, code, message }) {
  return new HttpError(status, message, { code });
}

function empreinte(jeton) {
  return crypto.createHash('sha256').update(jeton).digest('hex');
}

// y***@univ.tn : on indique où part le lien sans dévoiler toute l'adresse
function masquerEmail(email) {
  const [nom, domaine] = email.split('@');
  return `${nom[0]}***@${domaine}`;
}

/** Crée un nouveau lien (il remplace l'ancien) et l'envoie par e-mail */
async function envoyerLienReinitialisation(user) {
  const jeton = crypto.randomBytes(32).toString('hex'); // 64 caractères, impossible à deviner
  user.reinitTokenHash = empreinte(jeton);
  user.reinitExpireLe = new Date(Date.now() + DUREE_LIEN_MS);
  await user.save();

  // L'adresse du site vient de .env (APP_URL), JAMAIS de la requête : un faux en-tête
  // "Host" ne peut donc pas faire envoyer le lien vers le site d'un pirate.
  const baseUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const lien = `${baseUrl}/nouveau-mot-de-passe.html?token=${jeton}`;
  const heure = user.reinitExpireLe.toLocaleTimeString('fr-FR', {
    timeZone: 'Africa/Tunis',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Démo sans serveur SMTP : le lien est affiché dans la console du serveur (comme SMARTC-6)
  if (!process.env.SMTP_HOST && !['test', 'production'].includes(process.env.NODE_ENV)) {
    console.log(`[démo] lien de réinitialisation pour ${user.email} : ${lien}`);
  }
  await envoyerEmail({
    to: user.email,
    subject: 'SmartCampus : réinitialisation de votre mot de passe',
    text:
      `Bonjour ${user.prenom},\n\n` +
      'Pour choisir un nouveau mot de passe, cliquez sur ce lien :\n' +
      `${lien}\n\n` +
      `Ce lien est valable 1 heure (jusqu'à ${heure}) et ne fonctionne qu'une seule fois.\n` +
      "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : " +
      'votre mot de passe ne changera pas.',
  });
}

/** Retrouve le compte à partir du jeton reçu (on compare les empreintes) */
function trouverCompte(jeton) {
  if (typeof jeton !== 'string' || !/^[a-f0-9]{64}$/.test(jeton)) return null;
  return User.findOne({ where: { reinitTokenHash: empreinte(jeton) } });
}

/** Lève une erreur si le lien est inconnu / déjà utilisé, ou expiré (CA2) */
function controlerLien(user) {
  if (!user || !user.reinitExpireLe) throw erreurLien(LIEN_INVALIDE);
  if (user.reinitExpireLe <= new Date()) throw erreurLien(LIEN_EXPIRE);
}

// ---------------------------------------------------------------------------

/** CA1 : « Mot de passe oublié » → un lien valable 1 heure est envoyé */
async function demanderReinitialisation(email) {
  const adresse = String(email || '').trim().toLowerCase();
  if (!adresse) {
    throw new HttpError(400, 'Adresse e-mail obligatoire.');
  }

  const user = await User.findOne({ where: { email: adresse } });
  if (user) {
    try {
      await envoyerLienReinitialisation(user);
    } catch (err) {
      // On ne révèle rien au visiteur : l'erreur est seulement notée côté serveur
      console.error("Échec de l'envoi du lien de réinitialisation :", err.message);
    }
  }
  return { message: MESSAGE_DEMANDE };
}

/** La page « Nouveau mot de passe » vérifie le lien avant d'afficher le formulaire */
async function verifierLien(jeton) {
  const user = await trouverCompte(jeton);
  controlerLien(user); // CA2 : 410 LIEN_EXPIRE après 1 heure
  return { valide: true, expireLe: user.reinitExpireLe };
}

/** CA2 : à partir d'un lien expiré, un nouveau lien est envoyé à la même adresse */
async function renvoyerLien(jeton) {
  const user = await trouverCompte(jeton);
  if (!user) throw erreurLien(LIEN_INVALIDE);

  await envoyerLienReinitialisation(user); // l'ancien lien est remplacé
  return {
    message: `Un nouveau lien valable 1 heure a été envoyé à ${masquerEmail(user.email)}.`,
  };
}

/**
 * CA3 : nouveau mot de passe valide
 *  → l'ancien ne fonctionne plus
 *  → toutes les sessions ouvertes sont fermées (versionJeton + 1)
 */
async function reinitialiser(jeton, motDePasse) {
  if (!jeton || !motDePasse) {
    throw new HttpError(400, 'Lien et nouveau mot de passe obligatoires.');
  }

  const user = await trouverCompte(jeton);
  controlerLien(user);

  // On contrôle le mot de passe AVANT de consommer le lien :
  // en cas d'erreur de saisie, on peut réessayer avec le même lien.
  if (!motDePasseValide(motDePasse)) {
    throw new HttpError(400, MESSAGE_REGLE);
  }
  if (await bcrypt.compare(String(motDePasse), user.motDePasseHash)) {
    throw new HttpError(400, "Le nouveau mot de passe doit être différent de l'ancien.");
  }

  const rounds = Number(process.env.BCRYPT_ROUNDS) || 10;
  const motDePasseHash = await bcrypt.hash(String(motDePasse), rounds);

  // UNE SEULE requête UPDATE, conditionnée par l'empreinte du lien :
  //  - nouveau mot de passe ;
  //  - lien effacé (il ne sert qu'une fois) ;
  //  - versionJeton + 1 (CA3 : toutes les sessions sont fermées).
  // Si le même lien est envoyé deux fois en même temps, une seule requête trouve encore
  // l'empreinte : l'autre modifie 0 ligne et reçoit LIEN_INVALIDE.
  const [lignes] = await User.update(
    {
      motDePasseHash,
      reinitTokenHash: null,
      reinitExpireLe: null,
      versionJeton: sequelize.literal('versionJeton + 1'),
    },
    { where: { id: user.id, reinitTokenHash: empreinte(jeton) } }
  );
  if (lignes === 0) throw erreurLien(LIEN_INVALIDE);

  // BNF-05 : on prévient le titulaire du compte (utile si ce n'était pas lui)
  try {
    await envoyerEmail({
      to: user.email,
      subject: 'SmartCampus : votre mot de passe a été modifié',
      text:
        `Bonjour ${user.prenom},\n\n` +
        'Le mot de passe de votre compte SmartCampus vient d’être modifié et toutes vos ' +
        'sessions ont été fermées.\n' +
        "Si vous n'êtes pas à l'origine de ce changement, contactez immédiatement le support.",
    });
  } catch (err) {
    console.error("Échec de l'e-mail de confirmation :", err.message);
  }

  return {
    message:
      'Votre mot de passe a été modifié. Toutes vos sessions ont été fermées : ' +
      'connectez-vous avec votre nouveau mot de passe.',
    redirect: '/login.html?reinitialise=1',
  };
}

module.exports = {
  demanderReinitialisation,
  verifierLien,
  renvoyerLien,
  reinitialiser,
  DUREE_LIEN_MS,
  MESSAGE_DEMANDE,
  MESSAGE_REGLE,
};