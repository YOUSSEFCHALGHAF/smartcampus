// SMARTC-6 [BF-CPT-01] : inscription avec un e-mail universitaire vérifié
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { User } = require('../models');
const HttpError = require('../utils/HttpError');
const { envoyerEmail } = require('./emailService');

// CA3 : le lien de vérification est valable 24 heures
const DUREE_VALIDITE_MS = 24 * 60 * 60 * 1000;

// Rôles qu'un visiteur peut choisir lui-même (ADMIN est attribué par un administrateur)
const ROLES_INSCRIPTION = ['ETUDIANT', 'ENSEIGNANT', 'PERSONNEL'];

// Même réponse que le compte existe ou non : on ne révèle pas quelles adresses sont inscrites
const MESSAGE_INSCRIPTION =
  'Inscription enregistrée. Un e-mail de vérification a été envoyé à votre adresse universitaire.';
const MESSAGE_RENVOI =
  'Si un compte non vérifié existe pour cette adresse, un nouveau lien de vérification a été envoyé.';
const MESSAGE_LIEN_INVALIDE =
  'Lien de vérification invalide ou expiré. Demandez un nouveau lien depuis la page de connexion.';

/** RG-01 : domaines universitaires autorisés (ALLOWED_EMAIL_DOMAINS="univ.tn,polytech.tn") */
function domainesAutorises() {
  return (process.env.ALLOWED_EMAIL_DOMAINS || 'univ.tn')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

/** Accepte le domaine exact ou un sous-domaine (etudiant.univ.tn) */
function estEmailUniversitaire(email) {
  const domaine = email.split('@')[1] || '';
  return domainesAutorises().some((d) => domaine === d || domaine.endsWith(`.${d}`));
}

/** BNF-05 : au moins 8 caractères, une lettre et un chiffre */
function motDePasseValide(motDePasse) {
  return (
    typeof motDePasse === 'string' &&
    motDePasse.length >= 8 &&
    motDePasse.length <= 128 &&
    /[A-Za-z]/.test(motDePasse) &&
    /\d/.test(motDePasse)
  );
}

function empreinte(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Crée un nouveau jeton de vérification, l'enregistre (haché) et envoie le lien */
async function envoyerLienVerification(user) {
  const token = crypto.randomBytes(32).toString('hex');
  user.verificationTokenHash = empreinte(token);
  user.verificationExpireLe = new Date(Date.now() + DUREE_VALIDITE_MS);
  await user.save();

  const baseUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const lien = `${baseUrl}/verifier.html?token=${token}`;
  // Démo sans serveur SMTP : le lien est affiché dans la console du serveur
  if (!process.env.SMTP_HOST && !['test', 'production'].includes(process.env.NODE_ENV)) {
    console.log(`[démo] lien de vérification pour ${user.email} : ${lien}`);
  }
  await envoyerEmail({
    to: user.email,
    subject: 'SmartCampus : confirmez votre adresse e-mail',
    text:
      `Bonjour ${user.prenom},\n\n` +
      'Pour activer votre compte SmartCampus, cliquez sur ce lien (valable 24 heures) :\n' +
      `${lien}\n\n` +
      "Si vous n'êtes pas à l'origine de cette inscription, ignorez ce message.",
  });
}

/**
 * CA1 + CA2 : crée un compte inactif et envoie l'e-mail de vérification.
 */
async function inscrire(donnees = {}) {
  const nom = String(donnees.nom || '').trim();
  const prenom = String(donnees.prenom || '').trim();
  const email = String(donnees.email || '').trim().toLowerCase();
  const { motDePasse, consentementRgpd } = donnees;
  // Sécurité : le rôle n'est pas choisi librement. Tout compte est créé ÉTUDIANT ;
  // un rôle ENSEIGNANT ou PERSONNEL est seulement « demandé » et doit être validé par
  // un administrateur (SMARTC-24), car il ouvre des droits plus larges (horizon de 30 jours).
  const role = donnees.role || 'ETUDIANT';
  const roleDemande = role === 'ETUDIANT' ? null : role;

  if (!nom || !prenom || !email || !motDePasse) {
    throw new HttpError(400, 'Nom, prénom, e-mail et mot de passe sont obligatoires.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Adresse e-mail invalide.');
  }
  // CA2 / RG-01 : seules les adresses de l'université sont acceptées
  if (!estEmailUniversitaire(email)) {
    throw new HttpError(
      400,
      `Seules les adresses e-mail universitaires sont acceptées (${domainesAutorises()
        .map((d) => `@${d}`)
        .join(', ')}).`
    );
  }
  if (!motDePasseValide(motDePasse)) {
    throw new HttpError(
      400,
      'Le mot de passe doit contenir au moins 8 caractères, dont une lettre et un chiffre.'
    );
  }
  // CA1 / RGPD : le consentement explicite est obligatoire
  if (consentementRgpd !== true) {
    throw new HttpError(400, "Vous devez accepter la politique de confidentialité pour vous inscrire.");
  }
  if (!ROLES_INSCRIPTION.includes(role)) {
    throw new HttpError(400, 'Rôle invalide.');
  }

  const rounds = Number(process.env.BCRYPT_ROUNDS) || 10;
  const existant = await User.findOne({ where: { email } });
  if (existant) {
    if (!existant.emailVerifie) {
      // Compte pas encore activé : la nouvelle inscription REMPLACE les informations
      // (dont le mot de passe) et invalide l'ancien lien. Ainsi, une personne qui
      // aurait inscrit l'adresse de quelqu'un d'autre ne garde pas son mot de passe
      // sur ce compte (pré-détournement de compte).
      existant.nom = nom;
      existant.prenom = prenom;
      existant.role = 'ETUDIANT';
      existant.roleDemande = roleDemande;
      existant.motDePasseHash = await bcrypt.hash(String(motDePasse), rounds);
      existant.consentementRgpdLe = new Date();
      await envoyerLienVerification(existant);
    } else {
      // Compte déjà actif : rien n'est modifié, on prévient seulement le titulaire.
      await envoyerEmail({
        to: existant.email,
        subject: 'SmartCampus : tentative de nouvelle inscription',
        text:
          `Bonjour ${existant.prenom},\n\n` +
          'Quelqu’un a tenté de créer un compte avec votre adresse, qui est déjà inscrite. ' +
          'Si c’était vous, connectez-vous ou réinitialisez votre mot de passe.',
      });
    }
    return { message: MESSAGE_INSCRIPTION };
  }

  const user = await User.create({
    nom,
    prenom,
    email,
    role: 'ETUDIANT',
    roleDemande,
    motDePasseHash: await bcrypt.hash(String(motDePasse), rounds),
    emailVerifie: false,
    consentementRgpdLe: new Date(),
  });
  await envoyerLienVerification(user);

  return { message: MESSAGE_INSCRIPTION };
}

/**
 * CA3 : active le compte si le lien est valide et a moins de 24 heures.
 * Un lien ne sert qu'une seule fois.
 * Sécurité : il faut AUSSI le mot de passe choisi à l'inscription. Activer un compte
 * demande donc l'accès à la boîte mail ET la connaissance du mot de passe enregistré :
 * quelqu'un qui aurait inscrit l'adresse d'un autre ne peut pas faire activer « son »
 * mot de passe par le vrai titulaire.
 */
async function verifierEmail(token, motDePasse) {
  if (!token || typeof token !== 'string') {
    throw new HttpError(400, MESSAGE_LIEN_INVALIDE);
  }
  const user = await User.findOne({ where: { verificationTokenHash: empreinte(token) } });
  if (!user || !user.verificationExpireLe || user.verificationExpireLe < new Date()) {
    throw new HttpError(400, MESSAGE_LIEN_INVALIDE);
  }
  if (!motDePasse) {
    throw new HttpError(400, 'Saisissez le mot de passe choisi lors de votre inscription.');
  }
  // Mot de passe différent : le lien n'est PAS consommé (on peut réessayer)
  if (!(await bcrypt.compare(String(motDePasse), user.motDePasseHash))) {
    throw new HttpError(
      400,
      "Mot de passe incorrect. Si vous ne vous êtes pas inscrit avec ce mot de passe, recommencez l'inscription."
    );
  }

  user.emailVerifie = true;
  user.verificationTokenHash = null;
  user.verificationExpireLe = null;
  await user.save();

  return { message: 'Votre adresse est vérifiée : vous pouvez vous connecter.', redirect: '/login.html' };
}

/** Lien expiré ou perdu : renvoie un nouveau lien (réponse identique dans tous les cas) */
async function renvoyerVerification(email) {
  const adresse = String(email || '').trim().toLowerCase();
  if (adresse) {
    const user = await User.findOne({ where: { email: adresse } });
    if (user && !user.emailVerifie) {
      await envoyerLienVerification(user);
    }
  }
  return { message: MESSAGE_RENVOI };
}

module.exports = {
  inscrire,
  verifierEmail,
  renvoyerVerification,
  estEmailUniversitaire,
  motDePasseValide, // SMARTC-14 : même règle pour le nouveau mot de passe
  DUREE_VALIDITE_MS,
  MESSAGE_INSCRIPTION,
  MESSAGE_RENVOI,
  MESSAGE_LIEN_INVALIDE,
};
