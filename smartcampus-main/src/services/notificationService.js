// Notifications in-app + e-mail (user story "recevoir des notifications et choisir lesquelles")
const { Op } = require('sequelize');
const { User, Notification, NotificationPreference } = require('../models');
const { TYPES_NOTIFICATION } = require('../models/Notification');
const emailService = require('./emailService');
const HttpError = require('../utils/HttpError');

const JOURS_HISTORIQUE = 30; // CA3

const LIBELLES = {
  DEMANDE: 'Demande',
  ACCEPTATION: 'Acceptation',
  ANNULATION: 'Annulation',
  RAPPEL: 'Rappel',
};

function verifierType(type) {
  if (!TYPES_NOTIFICATION.includes(type)) {
    throw new HttpError(400, `Type invalide. Types possibles : ${TYPES_NOTIFICATION.join(', ')}.`);
  }
}

async function emailActif(userId, type) {
  const pref = await NotificationPreference.findOne({ where: { userId, type } });
  return pref ? pref.emailActif : true; // activé par défaut
}

/**
 * CA1 + CA2 : à appeler par les autres modules (trajets, réservations) quand
 * un événement se produit. Crée TOUJOURS la notification in-app, et envoie
 * l'e-mail seulement si l'utilisateur ne l'a pas désactivé pour ce type.
 * Une panne d'e-mail ne casse jamais l'action métier ni la notification in-app.
 */
async function notifier(userId, type, { titre, message, lien = null }) {
  verifierType(type);
  const user = await User.findByPk(userId);
  if (!user) throw new HttpError(404, 'Utilisateur introuvable.');

  const envoyerMail = await emailActif(userId, type);
  const notification = await Notification.create({
    userId,
    type,
    titre,
    message,
    lien,
    emailStatut: envoyerMail ? 'ENVOYE' : 'DESACTIVE',
  });

  if (envoyerMail) {
    try {
      await emailService.envoyerEmail({
        to: user.email,
        subject: `[SmartCampus] ${titre}`,
        text: `Bonjour ${user.prenom},\n\n${message}\n\nVous pouvez gérer vos notifications dans le centre de notifications de SmartCampus.`,
      });
    } catch (err) {
      console.error('Échec envoi e-mail :', err.message);
      await notification.update({ emailStatut: 'ECHEC' });
    }
  }
  return notification;
}

/**
 * CA3 : notifications des 30 derniers jours, non lues d'abord,
 * puis les plus récentes en premier.
 */
async function lister(userId, { limite = 100 } = {}) {
  const depuis = new Date(Date.now() - JOURS_HISTORIQUE * 24 * 60 * 60 * 1000);
  const notifications = await Notification.findAll({
    where: { userId, createdAt: { [Op.gte]: depuis } },
    order: [
      ['lue', 'ASC'],
      ['createdAt', 'DESC'],
      ['id', 'DESC'],
    ],
    limit: Math.min(Math.max(Number(limite) || 100, 1), 200),
  });
  const nonLues = await compterNonLues(userId);
  return { notifications, nonLues };
}

function compterNonLues(userId) {
  const depuis = new Date(Date.now() - JOURS_HISTORIQUE * 24 * 60 * 60 * 1000);
  return Notification.count({ where: { userId, lue: false, createdAt: { [Op.gte]: depuis } } });
}

async function marquerLue(userId, id) {
  const notif = await Notification.findOne({ where: { id, userId } }); // jamais celle d'un autre
  if (!notif) throw new HttpError(404, 'Notification introuvable.');
  if (!notif.lue) await notif.update({ lue: true });
  return notif;
}

async function toutMarquerLu(userId) {
  const [modifiees] = await Notification.update({ lue: true }, { where: { userId, lue: false } });
  return { modifiees };
}

/** Préférences : un état par type (activé par défaut) */
async function lirePreferences(userId) {
  const lignes = await NotificationPreference.findAll({ where: { userId } });
  const parType = Object.fromEntries(lignes.map((l) => [l.type, l.emailActif]));
  return TYPES_NOTIFICATION.map((type) => ({
    type,
    libelle: LIBELLES[type],
    emailActif: parType[type] !== undefined ? parType[type] : true,
    inApp: true, // toujours actif : seule l'e-mail est configurable (CA2)
  }));
}

async function modifierPreference(userId, type, actif) {
  verifierType(type);
  if (typeof actif !== 'boolean') {
    throw new HttpError(400, '"emailActif" doit être true ou false.');
  }
  await NotificationPreference.upsert({ userId, type, emailActif: actif });
  return lirePreferences(userId);
}

module.exports = {
  notifier,
  lister,
  compterNonLues,
  marquerLue,
  toutMarquerLu,
  lirePreferences,
  modifierPreference,
  JOURS_HISTORIQUE,
};
