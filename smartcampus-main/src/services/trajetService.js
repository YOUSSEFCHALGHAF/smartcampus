// SMARTC-8 [BF-MOB-01] Publier un trajet  +  SMARTC-9 [BF-MOB-02] Rechercher un trajet
const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, User, Trajet, Reservation } = require('../models');
const HttpError = require('../utils/HttpError');
const profilService = require('./profilService');
const { exigerNonSuspendu } = require('./pointsService');

const HEURE_MS = 60 * 60 * 1000;
const JOUR_MS = 24 * HEURE_MS;
const PLACES_MIN = 1; // RG-MOB-02
const PLACES_MAX = 4; // RG-MOB-02
const DELAI_PUBLICATION_MS = HEURE_MS; // RG-MOB-03 : au moins 1 h avant le départ
const SEMAINES_REGULIER = 4; // CA3 : occurrences sur 4 semaines
const TOLERANCE_DEFAUT_MIN = 30; // SMARTC-9 : recherche à ±30 min de l'heure demandée
const TOLERANCE_ELARGIE_MIN = 60; // SMARTC-9 CA2 : proposition d'élargir à ±1 h

function texte(valeur) {
  return valeur === undefined || valeur === null ? '' : String(valeur).trim();
}

/** Lundi = 1 ... dimanche = 7 (norme ISO) */
function jourIso(date) {
  return date.getDay() === 0 ? 7 : date.getDay();
}

/**
 * Dates des occurrences d'un trajet régulier : chaque jour choisi, à la même heure,
 * pendant 4 semaines à partir du jour du premier départ.
 */
function occurrencesRegulieres(premierDepart, jours) {
  const dates = [];
  for (let i = 0; i < SEMAINES_REGULIER * 7; i += 1) {
    const d = new Date(premierDepart);
    d.setDate(d.getDate() + i);
    if (jours.includes(jourIso(d))) dates.push(d);
  }
  return dates;
}

/** CA1 + CA2 + CA3 : publication d'un trajet (ponctuel ou régulier) */
async function publier(conducteur, donnees = {}) {
  exigerNonSuspendu(conducteur); // RG-03
  // RG-MOB-01 : véhicule obligatoire
  if (!(await profilService.aUnVehicule(conducteur.id))) {
    throw new HttpError(
      400,
      'Renseignez votre véhicule (marque, couleur, immatriculation) avant de publier un trajet.',
      { redirect: '/profil.html' }
    );
  }

  const depart = texte(donnees.depart);
  const arrivee = texte(donnees.arrivee);
  if (!depart || !arrivee) {
    throw new HttpError(400, 'Lieux de départ et d\'arrivée obligatoires.');
  }
  if (depart.toLowerCase() === arrivee.toLowerCase()) {
    throw new HttpError(400, 'Le départ et l\'arrivée doivent être différents.');
  }

  const dateDepart = new Date(donnees.dateDepart);
  if (!donnees.dateDepart || Number.isNaN(dateDepart.getTime())) {
    throw new HttpError(400, 'Date et heure de départ invalides.');
  }

  // CA2 / RG-MOB-02 : entre 1 et 4 places
  const places = Number(donnees.places);
  if (!Number.isInteger(places) || places < PLACES_MIN || places > PLACES_MAX) {
    throw new HttpError(400, `Le nombre de places doit être compris entre ${PLACES_MIN} et ${PLACES_MAX}.`);
  }

  const distanceKm = donnees.distanceKm === undefined || donnees.distanceKm === '' ? null : Number(donnees.distanceKm);
  if (distanceKm !== null && (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 500)) {
    throw new HttpError(400, 'Distance invalide (en km, entre 0 et 500).');
  }

  const limite = new Date(Date.now() + DELAI_PUBLICATION_MS);
  const regulier = Boolean(donnees.regulier);
  let dates;
  if (regulier) {
    const jours = Array.isArray(donnees.jours) ? [...new Set(donnees.jours.map(Number))] : [];
    if (!jours.length || jours.some((j) => !Number.isInteger(j) || j < 1 || j > 7)) {
      throw new HttpError(400, 'Trajet régulier : choisissez au moins un jour de la semaine (1 = lundi ... 7 = dimanche).');
    }
    // CA3 : une occurrence par jour choisi sur 4 semaines (seulement celles à plus d'1 h)
    dates = occurrencesRegulieres(dateDepart, jours).filter((d) => d >= limite);
    if (!dates.length) {
      throw new HttpError(400, 'Aucune occurrence possible : le départ doit être au moins 1 heure plus tard.');
    }
  } else {
    // CA2 / RG-MOB-03 : au moins 1 heure avant le départ
    if (dateDepart < limite) {
      throw new HttpError(400, 'Un trajet doit être publié au moins 1 heure avant l\'heure de départ.');
    }
    dates = [dateDepart];
  }

  const groupeId = regulier ? crypto.randomUUID() : null;
  const trajets = await sequelize.transaction((transaction) =>
    Trajet.bulkCreate(
      dates.map((d) => ({
        conducteurId: conducteur.id,
        depart,
        arrivee,
        dateDepart: d,
        distanceKm,
        placesTotal: places,
        placesDisponibles: places,
        statut: 'OUVERT', // CA1
        regulier,
        groupeId,
      })),
      { transaction }
    )
  );

  return {
    message: regulier
      ? `${trajets.length} trajets publiés (trajet régulier sur 4 semaines).`
      : 'Trajet publié.',
    trajets,
  };
}

/** "HH:MM" -> minutes depuis minuit, ou null */
function minutes(heure) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(texte(heure));
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * SMARTC-9 CA1 : trajets ouverts avec au moins une place, triés par heure de départ.
 * CA2 : sans résultat, on propose d'élargir l'horaire à ±1 h.
 */
async function rechercher(utilisateur, filtres = {}) {
  const depart = texte(filtres.depart);
  const arrivee = texte(filtres.arrivee);
  const date = texte(filtres.date);
  if (!depart && !arrivee) {
    throw new HttpError(400, 'Indiquez au moins un lieu de départ ou d\'arrivée.');
  }
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new HttpError(400, 'Date invalide (format AAAA-MM-JJ).');
  }
  const heure = filtres.heure ? minutes(filtres.heure) : null;
  if (filtres.heure && heure === null) {
    throw new HttpError(400, 'Heure invalide (format HH:MM).');
  }
  if (heure !== null && !date) {
    throw new HttpError(400, 'Indiquez la date pour rechercher à une heure précise.');
  }
  const tolerance = Math.min(Math.max(Number(filtres.tolerance) || TOLERANCE_DEFAUT_MIN, 0), 180);

  const maintenant = new Date();
  let debut = maintenant;
  let fin = null;
  if (date) {
    const minuit = new Date(`${date}T00:00:00`);
    if (heure !== null) {
      debut = new Date(minuit.getTime() + (heure - tolerance) * 60000);
      fin = new Date(minuit.getTime() + (heure + tolerance) * 60000);
    } else {
      debut = minuit;
      fin = new Date(minuit.getTime() + JOUR_MS);
    }
    if (debut < maintenant) debut = maintenant; // jamais de trajet déjà parti
  }

  const where = {
    statut: 'OUVERT',
    placesDisponibles: { [Op.gte]: 1 },
    conducteurId: { [Op.ne]: utilisateur.id }, // on ne se réserve pas soi-même
    dateDepart: fin ? { [Op.gte]: debut, [Op.lt]: fin } : { [Op.gte]: debut },
  };
  // Recherche insensible à la casse sur une partie du nom (ex. "campus" trouve "Campus Nord").
  // Les jokers de LIKE (% et _) tapés par l'utilisateur sont retirés.
  const contient = (colonne, valeur) =>
    sequelize.where(sequelize.fn('lower', sequelize.col(`Trajet.${colonne}`)), {
      [Op.like]: `%${valeur.toLowerCase().replace(/[%_]/g, '')}%`,
    });
  const conditionsTexte = [];
  if (depart) conditionsTexte.push(contient('depart', depart));
  if (arrivee) conditionsTexte.push(contient('arrivee', arrivee));
  where[Op.and] = conditionsTexte;

  const resultats = await Trajet.findAll({
    where,
    include: [{ model: User, as: 'conducteur', attributes: ['id', 'prenom', 'nom'] }],
    order: [['dateDepart', 'ASC'], ['id', 'ASC']],
    limit: 100,
  });

  const trajets = resultats.map((t) => ({
    id: t.id,
    depart: t.depart,
    arrivee: t.arrivee,
    dateDepart: t.dateDepart,
    placesDisponibles: t.placesDisponibles,
    distanceKm: t.distanceKm,
    conducteur: {
      id: t.conducteur.id,
      prenom: t.conducteur.prenom,
      nom: t.conducteur.nom,
      noteMoyenne: null, // les évaluations arrivent avec BF-MOB-07
    },
  }));

  let suggestion = null;
  if (!trajets.length) {
    suggestion =
      heure !== null && tolerance < TOLERANCE_ELARGIE_MIN
        ? {
            message: 'Aucun trajet à cette heure. Voulez-vous élargir la recherche à ±1 heure ?',
            tolerance: TOLERANCE_ELARGIE_MIN,
          }
        : { message: 'Aucun trajet ne correspond à votre recherche.' };
  }
  return { trajets, suggestion };
}

/** Trajets publiés par le conducteur connecté, avec les demandes reçues */
async function mesTrajets(conducteur) {
  const trajets = await Trajet.findAll({
    where: { conducteurId: conducteur.id, dateDepart: { [Op.gte]: new Date(Date.now() - JOUR_MS) } },
    include: [
      {
        model: Reservation,
        as: 'reservations',
        include: [{ model: User, as: 'passager', attributes: ['id', 'prenom', 'nom', 'telephone'] }],
      },
    ],
    order: [['dateDepart', 'ASC']],
  });
  return {
    trajets: trajets.map((t) => {
      const brut = t.toJSON();
      brut.reservations = brut.reservations.map((r) => ({
        ...r,
        // SMARTC-12 CA2 : le téléphone du passager seulement après confirmation
        passager: {
          id: r.passager.id,
          prenom: r.passager.prenom,
          nom: r.passager.nom,
          ...(r.statut === 'CONFIRMEE' && r.passager.telephone ? { telephone: r.passager.telephone } : {}),
        },
      }));
      return brut;
    }),
  };
}

/** Détail d'un trajet (avec le profil public du conducteur) */
async function detail(utilisateur, id) {
  const trajet = await Trajet.findByPk(id);
  if (!trajet) throw new HttpError(404, 'Trajet introuvable.');
  const conducteur = await profilService.profilPublic(trajet.conducteurId, utilisateur.id);
  return { trajet, conducteur };
}

module.exports = {
  publier,
  rechercher,
  mesTrajets,
  detail,
  occurrencesRegulieres,
  PLACES_MIN,
  PLACES_MAX,
  TOLERANCE_ELARGIE_MIN,
};
