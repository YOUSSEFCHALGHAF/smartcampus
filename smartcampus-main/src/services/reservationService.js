// SMARTC-10 [BF-MOB-03] Réserver une place  +  SMARTC-11 [BF-MOB-04] Accepter ou refuser une demande
const { Op } = require('sequelize');
const { sequelize, User, Trajet, Reservation } = require('../models');
const { STATUTS_ACTIFS } = require('../models/Reservation');
const HttpError = require('../utils/HttpError');
const { notifier } = require('./notificationService');
const { exigerNonSuspendu } = require('./pointsService');

const MINUTE_MS = 60 * 1000;
// SMARTC-11 CA3 : sans réponse 2 heures avant le départ, la demande expire
const DELAI_EXPIRATION_MS = 2 * 60 * MINUTE_MS;

function libelleTrajet(t) {
  const quand = new Date(t.dateDepart).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  return `${t.depart} → ${t.arrivee} (${quand})`;
}

/** Une notification qui échoue ne doit jamais annuler l'action métier */
async function notifierSansBloquer(userId, type, contenu) {
  try {
    await notifier(userId, type, contenu);
  } catch (err) {
    console.error('Notification non envoyée :', err.message);
  }
}

/**
 * SMARTC-11 CA3 : les demandes EN_ATTENTE dont le départ est dans moins de 2 h
 * passent EXPIREE et le passager est prévenu. Appelée au début de chaque action
 * et périodiquement par le serveur.
 */
async function expirerDemandesEchues() {
  const echues = await Reservation.findAll({
    where: { statut: 'EN_ATTENTE', '$trajet.dateDepart$': { [Op.lte]: new Date(Date.now() + DELAI_EXPIRATION_MS) } },
    include: [{ model: Trajet, as: 'trajet' }],
  });
  for (const r of echues) {
    await r.update({ statut: 'EXPIREE' });
    await notifierSansBloquer(r.passagerId, 'ANNULATION', {
      titre: 'Demande expirée',
      message: `Le conducteur n'a pas répondu à temps pour le trajet ${libelleTrajet(r.trajet)}. Cherchez un autre trajet.`,
      lien: '/recherche.html',
    });
  }
  return echues.length;
}

/** Intervalle [départ, départ + durée] d'un trajet */
function intervalle(t) {
  const debut = new Date(t.dateDepart).getTime();
  return [debut, debut + (t.dureeMinutes || 60) * MINUTE_MS];
}

function chevauche(a, b) {
  const [d1, f1] = intervalle(a);
  const [d2, f2] = intervalle(b);
  return d1 < f2 && d2 < f1;
}

/**
 * SMARTC-10 CA1 : envoie une demande au conducteur.
 * CA2 / RG-MOB-04 : refus si le passager a déjà un trajet sur le même créneau.
 */
async function demander(passager, trajetId) {
  exigerNonSuspendu(passager); // RG-03
  await expirerDemandesEchues();
  const trajet = await Trajet.findByPk(trajetId);
  if (!trajet || trajet.statut !== 'OUVERT' || trajet.dateDepart <= new Date()) {
    throw new HttpError(404, 'Trajet introuvable ou plus disponible.');
  }
  if (trajet.conducteurId === passager.id) {
    throw new HttpError(400, 'Vous ne pouvez pas réserver votre propre trajet.');
  }
  if (trajet.dateDepart.getTime() - Date.now() <= DELAI_EXPIRATION_MS) {
    throw new HttpError(409, 'Ce trajet part dans moins de 2 heures : les réservations sont closes.');
  }
  // RG-MOB-09
  if (trajet.placesDisponibles < 1) {
    throw new HttpError(409, 'Plus de place disponible sur ce trajet.');
  }

  const dejaDemande = await Reservation.findOne({
    where: { trajetId: trajet.id, passagerId: passager.id, statut: { [Op.in]: STATUTS_ACTIFS } },
  });
  if (dejaDemande) {
    throw new HttpError(409, 'Vous avez déjà une demande en cours pour ce trajet.');
  }

  // RG-MOB-04 : réservations actives du passager + trajets qu'il conduit lui-même
  const autres = await Reservation.findAll({
    where: { passagerId: passager.id, statut: { [Op.in]: STATUTS_ACTIFS } },
    include: [{ model: Trajet, as: 'trajet' }],
  });
  const conduits = await Trajet.findAll({ where: { conducteurId: passager.id, statut: 'OUVERT' } });
  const conflit = [...autres.map((r) => r.trajet), ...conduits].find((t) => t && chevauche(t, trajet));
  if (conflit) {
    throw new HttpError(
      409,
      `Vous avez déjà un trajet sur ce créneau (${libelleTrajet(conflit)}). Réservation impossible.`
    );
  }

  const reservation = await Reservation.create({ trajetId: trajet.id, passagerId: passager.id });

  // CA1 : le conducteur est notifié de la demande
  await notifierSansBloquer(trajet.conducteurId, 'DEMANDE', {
    titre: 'Nouvelle demande de réservation',
    message: `${passager.prenom} souhaite réserver une place sur votre trajet ${libelleTrajet(trajet)}.`,
    lien: '/mes-trajets.html',
  });

  return { message: 'Demande envoyée au conducteur.', reservation };
}

/** Charge une demande et vérifie que l'utilisateur est bien le conducteur du trajet */
async function demandeDuConducteur(conducteur, reservationId) {
  const reservation = await Reservation.findByPk(reservationId, {
    include: [{ model: Trajet, as: 'trajet' }, { model: User, as: 'passager' }],
  });
  // 404 aussi si ce n'est pas son trajet : on ne révèle pas les demandes des autres
  if (!reservation || reservation.trajet.conducteurId !== conducteur.id) {
    throw new HttpError(404, 'Demande introuvable.');
  }
  if (reservation.statut !== 'EN_ATTENTE') {
    throw new HttpError(409, `Cette demande a déjà été traitée (${reservation.statut.toLowerCase()}).`);
  }
  return reservation;
}

/**
 * SMARTC-11 CA1 (et SMARTC-10 CA3) : la réservation est confirmée, la place
 * décomptée et le passager notifié.
 * RG-MOB-09 : chaque étape est UNE requête UPDATE conditionnelle, donc atomique.
 * Deux acceptations simultanées ne peuvent ni traiter deux fois la même demande,
 * ni dépasser le nombre de places.
 */
async function accepter(conducteur, reservationId) {
  await expirerDemandesEchues();
  const reservation = await demandeDuConducteur(conducteur, reservationId);

  // 1. On "réserve" la demande : seulement si elle est encore EN_ATTENTE
  const [demandePrise] = await Reservation.update(
    { statut: 'CONFIRMEE' },
    { where: { id: reservation.id, statut: 'EN_ATTENTE' } }
  );
  if (demandePrise !== 1) {
    throw new HttpError(409, 'Cette demande a déjà été traitée.');
  }

  // 2. On décompte la place : seulement s'il en reste au moins une
  const [placeDecomptee] = await Trajet.update(
    { placesDisponibles: sequelize.literal('placesDisponibles - 1') },
    { where: { id: reservation.trajetId, placesDisponibles: { [Op.gte]: 1 } } }
  );
  if (placeDecomptee !== 1) {
    // Plus de place : la demande redevient EN_ATTENTE (le conducteur pourra la refuser)
    await Reservation.update({ statut: 'EN_ATTENTE' }, { where: { id: reservation.id } });
    throw new HttpError(409, 'Plus de place disponible : impossible d\'accepter cette demande.');
  }

  await reservation.reload();
  await reservation.trajet.reload();
  await notifierSansBloquer(reservation.passagerId, 'ACCEPTATION', {
    titre: 'Réservation confirmée',
    message: `${conducteur.prenom} a accepté votre demande pour le trajet ${libelleTrajet(reservation.trajet)}.`,
    lien: '/mes-trajets.html',
  });

  return {
    message: 'Demande acceptée.',
    reservation,
    placesDisponibles: reservation.trajet.placesDisponibles,
  };
}

/** SMARTC-11 CA2 : le passager est notifié et d'autres trajets lui sont proposés */
async function refuser(conducteur, reservationId) {
  await expirerDemandesEchues();
  const reservation = await demandeDuConducteur(conducteur, reservationId);
  await reservation.update({ statut: 'REFUSEE' });

  const t = reservation.trajet;
  const debutJour = new Date(t.dateDepart);
  debutJour.setHours(0, 0, 0, 0);
  const autresTrajets = await Trajet.count({
    where: {
      id: { [Op.ne]: t.id },
      statut: 'OUVERT',
      placesDisponibles: { [Op.gte]: 1 },
      depart: t.depart,
      arrivee: t.arrivee,
      conducteurId: { [Op.ne]: reservation.passagerId },
      dateDepart: { [Op.gte]: new Date(Math.max(debutJour.getTime(), Date.now())), [Op.lt]: new Date(debutJour.getTime() + 24 * 60 * MINUTE_MS) },
    },
  });

  const jour = `${debutJour.getFullYear()}-${String(debutJour.getMonth() + 1).padStart(2, '0')}-${String(debutJour.getDate()).padStart(2, '0')}`;
  const lien = `/recherche.html?depart=${encodeURIComponent(t.depart)}&arrivee=${encodeURIComponent(t.arrivee)}&date=${jour}`;
  await notifierSansBloquer(reservation.passagerId, 'ANNULATION', {
    titre: 'Demande refusée',
    message:
      `Votre demande pour le trajet ${libelleTrajet(t)} a été refusée. ` +
      (autresTrajets
        ? `${autresTrajets} autre(s) trajet(s) sont disponibles le même jour sur ce parcours.`
        : 'Recherchez un autre trajet.'),
    lien,
  });

  return { message: 'Demande refusée.', reservation, autresTrajets, lienRecherche: lien };
}

/** Réservations du passager connecté (avec le téléphone du conducteur si confirmée) */
async function mesReservations(passager) {
  await expirerDemandesEchues();
  const reservations = await Reservation.findAll({
    where: { passagerId: passager.id },
    include: [
      {
        model: Trajet,
        as: 'trajet',
        include: [{ model: User, as: 'conducteur', attributes: ['id', 'prenom', 'nom', 'telephone'] }],
      },
    ],
    order: [[{ model: Trajet, as: 'trajet' }, 'dateDepart', 'ASC']],
  });
  return {
    reservations: reservations.map((r) => {
      const brut = r.toJSON();
      const c = brut.trajet.conducteur;
      brut.trajet.conducteur = {
        id: c.id,
        prenom: c.prenom,
        nom: c.nom,
        // SMARTC-12 CA2 : téléphone visible seulement après confirmation
        ...(r.statut === 'CONFIRMEE' && c.telephone ? { telephone: c.telephone } : {}),
      };
      return brut;
    }),
  };
}

module.exports = {
  demander,
  accepter,
  refuser,
  mesReservations,
  expirerDemandesEchues,
  DELAI_EXPIRATION_MS,
  // SMARTC-15 : réutilisés par annulationService
  libelleTrajet,
  notifierSansBloquer,
};
