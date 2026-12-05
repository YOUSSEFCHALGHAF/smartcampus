// SMARTC-20 [BF-GAM-01] Gagner des points verts automatiquement
// + sanction des no-shows (SMARTC-21)
const { Op } = require('sequelize');
const { sequelize, User, Trajet, Reservation, MouvementPoints } = require('../models');
const HttpError = require('../utils/HttpError');
const { avecVerrou } = require('../utils/verrou');

const JOUR_MS = 24 * 60 * 60 * 1000;
const BAREME = {
  TRAJET_CONDUCTEUR: 20, // RG-GAM-01 : par passager transporté
  TRAJET_PASSAGER: 15, // RG-GAM-02
  CHECKIN: 5, // RG-GAM-03
  NO_SHOW: -10, // RG-GAM-04
  ANNULATION_TARDIVE: -10, // RG-MOB-05
};
const MAX_TRAJETS_RECOMPENSES_PAR_JOUR = 4; // RG-GAM-07
const MAX_CHECKINS_RECOMPENSES_PAR_JOUR = 2; // anti-abus des check-ins de salle
const DELAI_CONFIRMATION_MS = 72 * 60 * 60 * 1000; // RG-GAM-06 : confirmation sous 72 h
const SEUIL_NO_SHOWS = 3; // RG-SPA-07 : 3 no-shows sur 30 jours
const DUREE_SANCTION_MS = 7 * JOUR_MS;
const SEUIL_ANNULATIONS_TARDIVES = 4; // SMARTC-15 / RG-MOB-08 : la 4e annulation tardive sur 30 jours
const DUREE_SUSPENSION_MS = 7 * JOUR_MS; // SMARTC-15 CA4 : suspension de 7 jours

/**
 * Applique un mouvement de points. RG-GAM-08 : le solde ne descend jamais sous 0
 * (une pénalité plus grande que le solde le ramène à 0). Tout est tracé.
 */
async function appliquerSansVerrou(userId, motif, reference = null) {
  const points = BAREME[motif];
  const avant = (await User.findByPk(userId, { attributes: ['soldePoints'] })).soldePoints;
  // Calcul fait par la base en une seule requête : jamais sous 0 (RG-GAM-08)
  await User.update(
    { soldePoints: sequelize.literal(`MAX(0, soldePoints + ${Number(points)})`) },
    { where: { id: userId } }
  );
  const apres = (await User.findByPk(userId, { attributes: ['soldePoints'] })).soldePoints;
  return MouvementPoints.create({ userId, motif, points, pointsAppliques: apres - avant, reference });
}

/** Les mouvements d'un même utilisateur passent l'un après l'autre (pas de solde faux en cas d'appels simultanés) */
function appliquer(userId, motif, reference = null) {
  return avecVerrou(`points:${userId}`, () => appliquerSansVerrou(userId, motif, reference));
}

/** RG-GAM-07 : vérification du plafond quotidien et crédit, sans entrelacement possible */
function recompenserTrajet(userId, motif, reference) {
  return avecVerrou(`points:${userId}`, async () =>
    ((await peutEtreRecompense(userId, reference)) ? appliquerSansVerrou(userId, motif, reference) : null));
}

/**
 * Check-in d'une salle : au plus 2 check-ins récompensés par jour (anti-abus du cycle
 * réserver → check-in → libérer). Comptage et crédit sous le même verrou.
 */
function recompenserCheckin(userId, reference) {
  return avecVerrou(`points:${userId}`, async () => {
    const deja = await MouvementPoints.count({
      where: { userId, motif: 'CHECKIN', createdAt: { [Op.gte]: debutDuJour() } },
    });
    if (deja >= MAX_CHECKINS_RECOMPENSES_PAR_JOUR) return null;
    return appliquerSansVerrou(userId, 'CHECKIN', reference);
  });
}

function debutDuJour() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** RG-GAM-07 : au plus 4 trajets récompensés par jour et par utilisateur */
async function peutEtreRecompense(userId, reference) {
  const deja = await MouvementPoints.findAll({
    where: {
      userId,
      motif: { [Op.in]: ['TRAJET_CONDUCTEUR', 'TRAJET_PASSAGER'] },
      createdAt: { [Op.gte]: debutDuJour() },
    },
    attributes: ['reference'],
  });
  const trajets = new Set(deja.map((m) => m.reference));
  return trajets.has(reference) || trajets.size < MAX_TRAJETS_RECOMPENSES_PAR_JOUR;
}

/**
 * CA1 + RG-GAM-06 : le passager confirme que le trajet terminé a bien eu lieu.
 * Le passager gagne 15 points et le conducteur 20 points pour ce passager.
 */
async function confirmerTrajet(passager, reservationId) {
  const reservation = await Reservation.findByPk(reservationId, { include: [{ model: Trajet, as: 'trajet' }] });
  if (!reservation || reservation.passagerId !== passager.id) {
    throw new HttpError(404, 'Réservation introuvable.');
  }
  if (reservation.statut !== 'CONFIRMEE') {
    throw new HttpError(409, 'Seule une réservation confirmée peut être validée.');
  }
  const t = reservation.trajet;
  const finTrajet = new Date(t.dateDepart).getTime() + (t.dureeMinutes || 60) * 60000;
  if (finTrajet > Date.now()) {
    throw new HttpError(409, 'Le trajet n’est pas encore terminé.');
  }
  if (Date.now() - finTrajet > DELAI_CONFIRMATION_MS) {
    throw new HttpError(409, 'Le délai de confirmation (72 heures) est dépassé : aucun point attribué.');
  }

  // Confirmation « prise » en une seule requête conditionnelle : deux clics simultanés
  // ne peuvent pas créditer deux fois les points (anti-fraude RG-GAM-06)
  const [prise] = await Reservation.update(
    { trajetConfirmeLe: new Date() },
    { where: { id: reservation.id, statut: 'CONFIRMEE', trajetConfirmeLe: null } }
  );
  if (prise !== 1) {
    throw new HttpError(409, 'Vous avez déjà confirmé ce trajet.');
  }
  if (t.statut === 'OUVERT') await t.update({ statut: 'TERMINE' });

  const reference = `trajet:${t.id}`;
  const gains = {};
  const passagerCredite = await recompenserTrajet(passager.id, 'TRAJET_PASSAGER', reference);
  if (passagerCredite) gains.passager = passagerCredite.pointsAppliques;
  const conducteurCredite = await recompenserTrajet(t.conducteurId, 'TRAJET_CONDUCTEUR', reference);
  if (conducteurCredite) gains.conducteur = conducteurCredite.pointsAppliques;

  return {
    message: gains.passager
      ? `Trajet confirmé : +${gains.passager} points verts.`
      : 'Trajet confirmé (limite de 4 trajets récompensés par jour atteinte).',
    gains,
  };
}

/** RG-GAM-04 + RG-SPA-07 : no-show (-10) et interdiction de salles 7 jours au 3e en 30 jours */
async function sanctionnerNoShow(userId, reference) {
  await appliquer(userId, 'NO_SHOW', reference);
  const nb = await MouvementPoints.count({
    where: { userId, motif: 'NO_SHOW', createdAt: { [Op.gte]: new Date(Date.now() - 30 * JOUR_MS) } },
  });
  if (nb >= SEUIL_NO_SHOWS) {
    const jusqua = new Date(Date.now() + DUREE_SANCTION_MS);
    await User.update({ interditSallesJusquA: jusqua }, { where: { id: userId } });
    return { interditSallesJusquA: jusqua };
  }
  return {};
}
/**
 * SMARTC-15 : annulation tardive (moins de 2 h avant le départ).
 * CA2 / RG-MOB-05 : -10 points verts (le solde ne descend jamais sous 0, RG-GAM-08).
 * CA4 / RG-MOB-08 : à la 4e annulation tardive sur 30 jours, compte suspendu 7 jours (RG-03).
 * Même modèle que sanctionnerNoShow ci-dessus.
 */
async function sanctionnerAnnulationTardive(userId, reference) {
  const mouvement = await appliquer(userId, 'ANNULATION_TARDIVE', reference);
  const nb = await MouvementPoints.count({
    where: { userId, motif: 'ANNULATION_TARDIVE', createdAt: { [Op.gte]: new Date(Date.now() - 30 * JOUR_MS) } },
  });
  const resultat = { pointsAppliques: mouvement.pointsAppliques, annulationsTardives30j: nb };
  if (nb >= SEUIL_ANNULATIONS_TARDIVES) {
    resultat.suspenduJusquA = new Date(Date.now() + DUREE_SUSPENSION_MS);
    await User.update({ suspenduJusquA: resultat.suspenduJusquA }, { where: { id: userId } });
  }
  return resultat;
}
/** RG-03 : un utilisateur suspendu ne peut ni réserver ni publier */
function exigerNonSuspendu(user) {
  if (user.suspenduJusquA && new Date(user.suspenduJusquA) > new Date()) {
    const date = new Date(user.suspenduJusquA).toLocaleDateString('fr-FR');
    throw new HttpError(403, `Votre compte est suspendu jusqu’au ${date}.`);
  }
}

/** Solde et derniers mouvements (affichage du solde, SMARTC-20) */
async function lireSolde(user) {
  await user.reload();
  const mouvements = await MouvementPoints.findAll({
    where: { userId: user.id },
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit: 10,
  });
  return { solde: user.soldePoints, mouvements };
}

module.exports = {
  BAREME,
  MAX_TRAJETS_RECOMPENSES_PAR_JOUR,
  MAX_CHECKINS_RECOMPENSES_PAR_JOUR,
  appliquer,
  recompenserCheckin,
  confirmerTrajet,
  sanctionnerNoShow,
  sanctionnerAnnulationTardive, // SMARTC-15
  SEUIL_ANNULATIONS_TARDIVES,
  exigerNonSuspendu,
  lireSolde,
};
