// SMARTC-16 [BF-SPA-01] Consulter la liste des salles
// SMARTC-17 [BF-SPA-02] Voir la disponibilité des salles en temps réel (capteurs IoT)
const crypto = require('crypto');
const { Op } = require('sequelize');
const { Salle, ReservationSalle } = require('../models');
const { STATUTS_RESA_SALLE_ACTIFS } = require('../models/ReservationSalle');
const HttpError = require('../utils/HttpError');

// SMARTC-17 CA3 : sans signal depuis 10 minutes, le statut devient « inconnu »
const DELAI_SANS_SIGNAL_MS = 10 * 60 * 1000;

/** Statut temps réel calculé à partir de la dernière mesure du capteur */
function statutTempsReel(salle) {
  if (!salle.derniereMesureLe || Date.now() - new Date(salle.derniereMesureLe).getTime() > DELAI_SANS_SIGNAL_MS) {
    return 'INCONNU';
  }
  return salle.occupee ? 'OCCUPEE' : 'LIBRE';
}

function presenter(salle) {
  return {
    id: salle.id,
    nom: salle.nom,
    batiment: salle.batiment,
    capacite: salle.capacite,
    equipements: salle.equipements, // CA2 : état de chaque équipement
    statut: statutTempsReel(salle),
    derniereMesureLe: salle.derniereMesureLe,
  };
}

/** SMARTC-16 CA1 + CA3 : salles actives seulement, avec filtre de capacité minimale */
async function lister(filtres = {}) {
  const where = { active: true };
  const capaciteMin = Number(filtres.capaciteMin);
  if (filtres.capaciteMin !== undefined && filtres.capaciteMin !== '') {
    if (!Number.isInteger(capaciteMin) || capaciteMin < 1) throw new HttpError(400, 'Capacité minimale invalide.');
    where.capacite = { [Op.gte]: capaciteMin };
  }
  const salles = await Salle.findAll({ where, order: [['batiment', 'ASC'], ['nom', 'ASC']] });
  return { salles: salles.map(presenter) };
}

async function salleActive(id) {
  const salle = await Salle.findByPk(id);
  if (!salle || !salle.active) throw new HttpError(404, 'Salle introuvable.');
  return salle;
}

/** SMARTC-16 CA2 : fiche d'une salle */
async function detail(id) {
  return { salle: presenter(await salleActive(id)) };
}

/** SMARTC-17 CA2 : créneaux réservés de la journée (sans le nom des personnes : RGPD) */
async function planning(id, date) {
  const salle = await salleActive(id);
  const jour = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00`) : new Date();
  jour.setHours(0, 0, 0, 0);
  const lendemain = new Date(jour.getTime() + 24 * 60 * 60 * 1000);
  const creneaux = await ReservationSalle.findAll({
    where: {
      salleId: salle.id,
      statut: { [Op.in]: STATUTS_RESA_SALLE_ACTIFS },
      debut: { [Op.lt]: lendemain },
      fin: { [Op.gt]: jour },
    },
    attributes: ['debut', 'fin', 'statut'],
    order: [['debut', 'ASC']],
  });
  return { salle: presenter(salle), creneaux };
}

/** Comparaison en temps constant de la clé des capteurs */
function cleValide(fournie) {
  const attendue = process.env.CAPTEUR_API_KEY;
  if (!attendue) throw new HttpError(503, 'Réception des capteurs non configurée (CAPTEUR_API_KEY).');
  const a = Buffer.from(String(fournie || ''));
  const b = Buffer.from(attendue);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** SMARTC-17 CA1 : un capteur signale l'occupation d'une salle */
async function recevoirMesure(cle, salleId, donnees = {}) {
  if (!cleValide(cle)) throw new HttpError(401, 'Clé de capteur invalide.');
  if (typeof donnees.occupee !== 'boolean') throw new HttpError(400, '"occupee" doit être true ou false.');
  const salle = await Salle.findByPk(salleId);
  if (!salle) throw new HttpError(404, 'Salle introuvable.');
  await salle.update({ occupee: donnees.occupee, derniereMesureLe: new Date() });
  return { salle: presenter(salle) };
}

module.exports = { lister, detail, planning, recevoirMesure, statutTempsReel, salleActive, DELAI_SANS_SIGNAL_MS };
