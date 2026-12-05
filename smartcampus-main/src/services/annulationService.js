// Fichier : src/services/annulationService.js
// SMARTC-15 [BF-MOB-05] Annuler un trajet ou une réservation
//  CA1 : plus de 2 h avant le départ → gratuit, place libérée, l'autre partie est notifiée
//  CA2 : moins de 2 h avant le départ → annulation tardive, -10 points verts (RG-MOB-05)
//  CA3 : le conducteur annule son trajet → réservations annulées, passagers notifiés, sans pénalité pour eux
//  CA4 : 4e annulation tardive sur 30 jours → compte suspendu 7 jours (RG-MOB-08, RG-03)
const { Op } = require('sequelize');
const { sequelize, Trajet, Reservation, User } = require('../models');
const { STATUTS_ACTIFS } = require('../models/Reservation');
const HttpError = require('../utils/HttpError');
const pointsService = require('./pointsService');
const { libelleTrajet, notifierSansBloquer, expirerDemandesEchues } = require('./reservationService');

// RG-MOB-05 : une annulation est gratuite si le départ est dans PLUS de 2 heures
const DELAI_ANNULATION_GRATUITE_MS = 2 * 60 * 60 * 1000;

/** CA2 : il reste 2 heures ou moins avant le départ */
function estTardive(trajet) {
  return new Date(trajet.dateDepart).getTime() - Date.now() <= DELAI_ANNULATION_GRATUITE_MS;
}

/** On n'annule plus un trajet déjà parti */
function exigerPasParti(trajet) {
  if (new Date(trajet.dateDepart) <= new Date()) {
    throw new HttpError(409, 'Le trajet est déjà parti : il ne peut plus être annulé.');
  }
}

/**
 * CA2 + CA4 : applique la pénalité, prévient l'utilisateur s'il est suspendu,
 * et renvoie la phrase à afficher.
 */
async function penaliser(user, reference) {
  const sanction = await pointsService.sanctionnerAnnulationTardive(user.id, reference);
  const bareme = pointsService.BAREME.ANNULATION_TARDIVE; // -10
  // RG-GAM-08 : si le solde était trop bas, on a retiré moins (le solde ne descend jamais sous 0)
  const precision = sanction.pointsAppliques !== bareme ? ' (votre solde est ramené à 0, il ne devient jamais négatif)' : '';
  let texte = `Annulation tardive (moins de 2 heures avant le départ) : ${bareme} points verts${precision}.`;

  if (sanction.suspenduJusquA) {
    const date = sanction.suspenduJusquA.toLocaleDateString('fr-FR');
    texte +=
      ` C'est votre ${sanction.annulationsTardives30j}e annulation tardive en 30 jours : ` +
      `votre compte est suspendu jusqu'au ${date} (ni réservation ni publication).`;
    await notifierSansBloquer(user.id, 'ANNULATION', {
      titre: 'Compte suspendu 7 jours',
      message: `Après ${sanction.annulationsTardives30j} annulations tardives en 30 jours, vous ne pouvez plus réserver ni publier de trajet jusqu'au ${date}.`,
      lien: '/mes-trajets.html',
    });
  }
  return { ...sanction, texte };
}

/** Lien de recherche pré-rempli : même parcours, même jour (comme refuser() de SMARTC-11) */
function lienRecherche(t) {
  const d = new Date(t.dateDepart);
  const jour = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `/recherche.html?depart=${encodeURIComponent(t.depart)}&arrivee=${encodeURIComponent(t.arrivee)}&date=${jour}`;
}

// ---------------------------------------------------------------------------

/**
 * Le PASSAGER annule sa réservation (en attente ou confirmée).
 */
async function annulerReservation(passager, reservationId) {
  await expirerDemandesEchues();
  const reservation = await Reservation.findByPk(reservationId, { include: [{ model: Trajet, as: 'trajet' }] });

  // 404 aussi si ce n'est pas sa réservation : on ne révèle pas celles des autres
  if (!reservation || reservation.passagerId !== passager.id) {
    throw new HttpError(404, 'Réservation introuvable.');
  }
  if (!STATUTS_ACTIFS.includes(reservation.statut)) {
    throw new HttpError(409, `Cette réservation ne peut plus être annulée (${reservation.statut.toLowerCase()}).`);
  }
  const trajet = reservation.trajet;
  exigerPasParti(trajet);
  const etaitConfirmee = reservation.statut === 'CONFIRMEE';

  // 1. Annulation en UNE requête conditionnelle : si le statut a changé entre-temps
  //    (acceptée, refusée, déjà annulée...), rien n'est modifié.
  const [annulee] = await Reservation.update(
    { statut: 'ANNULEE' },
    { where: { id: reservation.id, statut: reservation.statut } }
  );
  if (annulee !== 1) {
    throw new HttpError(409, 'Cette réservation vient d’être modifiée : rechargez la page.');
  }

  // 2. CA1 : la place est libérée (seulement si elle avait été décomptée, c'est-à-dire
  //    si la réservation était confirmée). Jamais plus de places que placesTotal.
  if (etaitConfirmee) {
    await Trajet.update(
      { placesDisponibles: sequelize.literal('placesDisponibles + 1') },
      { where: { id: trajet.id, placesDisponibles: { [Op.lt]: sequelize.col('placesTotal') } } }
    );
  }

  // 3. CA2 / CA4 : pénalité si annulation tardive d'une place confirmée.
  //    (Une demande EN_ATTENTE n'a bloqué aucune place ; elle expire de toute façon 2 h avant.)
  const penalite = etaitConfirmee && estTardive(trajet)
    ? await penaliser(passager, `reservation:${reservation.id}`)
    : null;

  // 4. CA1 : l'autre partie (le conducteur) est notifiée
  await notifierSansBloquer(trajet.conducteurId, 'ANNULATION', {
    titre: 'Réservation annulée',
    message:
      `${passager.prenom} a annulé sa réservation pour le trajet ${libelleTrajet(trajet)}.` +
      (etaitConfirmee ? ' La place est de nouveau disponible.' : ''),
    lien: '/mes-trajets.html',
  });

  await reservation.reload();
  return {
    message: penalite
      ? `Réservation annulée. ${penalite.texte}`
      : 'Réservation annulée sans frais. Le conducteur a été prévenu.',
    tardive: Boolean(penalite),
    pointsAppliques: penalite ? penalite.pointsAppliques : 0,
    suspenduJusquA: penalite && penalite.suspenduJusquA ? penalite.suspenduJusquA : null,
    reservation,
  };
}

/**
 * CA3 : le CONDUCTEUR annule son trajet.
 * Toutes les réservations (en attente ou confirmées) sont annulées et les passagers
 * notifiés, sans pénalité pour eux. Le conducteur, lui, est pénalisé si c'est tardif (CA2).
 */
async function annulerTrajet(conducteur, trajetId) {
  await expirerDemandesEchues();
  const trajet = await Trajet.findByPk(trajetId);

  if (!trajet || trajet.conducteurId !== conducteur.id) {
    throw new HttpError(404, 'Trajet introuvable.');
  }
  if (trajet.statut !== 'OUVERT') {
    throw new HttpError(409, `Ce trajet ne peut plus être annulé (${trajet.statut.toLowerCase()}).`);
  }
  exigerPasParti(trajet);

  // 1. Le trajet passe ANNULE en une requête conditionnelle (pas de double annulation).
  //    Dès cet instant, plus personne ne peut le réserver (demander() exige OUVERT).
  //    Toutes les places sont libérées : placesDisponibles reprend la valeur de placesTotal.
  const [annule] = await Trajet.update(
    { statut: 'ANNULE', placesDisponibles: sequelize.col('placesTotal') },
    { where: { id: trajet.id, statut: 'OUVERT' } }
  );
  if (annule !== 1) {
    throw new HttpError(409, 'Ce trajet vient d’être modifié : rechargez la page.');
  }

  // 2. CA3 : toutes les réservations actives sont annulées
  const concernees = await Reservation.findAll({
    where: { trajetId: trajet.id, statut: { [Op.in]: STATUTS_ACTIFS } },
    include: [{ model: User, as: 'passager', attributes: ['id', 'prenom'] }],
  });
  await Reservation.update(
    { statut: 'ANNULEE' },
    { where: { trajetId: trajet.id, statut: { [Op.in]: STATUTS_ACTIFS } } }
  );

  // 3. CA3 : chaque passager est notifié, SANS pénalité pour lui
  for (const r of concernees) {
    await notifierSansBloquer(r.passagerId, 'ANNULATION', {
      titre: 'Trajet annulé par le conducteur',
      message:
        `${conducteur.prenom} a annulé le trajet ${libelleTrajet(trajet)}. ` +
        'Votre réservation est annulée, sans pénalité pour vous. Cherchez un autre trajet.',
      lien: lienRecherche(trajet),
    });
  }

  // 4. CA2 / CA4 : le conducteur qui annule tardivement est pénalisé
  const penalite = estTardive(trajet) ? await penaliser(conducteur, `trajet:${trajet.id}`) : null;

  await trajet.reload();
  const prevenus = concernees.length
    ? `${concernees.length} passager(s) prévenu(s).`
    : 'Aucun passager à prévenir.';
  return {
    message: penalite ? `Trajet annulé. ${prevenus} ${penalite.texte}` : `Trajet annulé sans frais. ${prevenus}`,
    passagersNotifies: concernees.length,
    tardive: Boolean(penalite),
    pointsAppliques: penalite ? penalite.pointsAppliques : 0,
    suspenduJusquA: penalite && penalite.suspenduJusquA ? penalite.suspenduJusquA : null,
    trajet,
  };
}

module.exports = {
  annulerReservation,
  annulerTrajet,
  estTardive,
  DELAI_ANNULATION_GRATUITE_MS,
};