// SMARTC-18 [BF-SPA-03] Réserver une salle sur un créneau
// SMARTC-19 [BF-SPA-04] Modifier ou annuler une réservation de salle
// SMARTC-21 [BF-SPA-05] Faire le check-in par QR code
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Op } = require('sequelize');
const { Salle, ReservationSalle } = require('../models');
const { STATUTS_RESA_SALLE_ACTIFS } = require('../models/ReservationSalle');
const HttpError = require('../utils/HttpError');
const { notifier } = require('./notificationService');
const pointsService = require('./pointsService');
const { salleActive } = require('./salleService');
const { avecVerrou } = require('../utils/verrou');

const MINUTE_MS = 60 * 1000;
const JOUR_MS = 24 * 60 * MINUTE_MS;
const DUREE_MIN = 30; // RG-SPA-01 (minutes)
const DUREE_MAX = 240; // RG-SPA-01
const MAX_RESA_ETUDIANT = 2; // RG-SPA-02
const MAX_RESA_AUTRES = 5; // plafond de sécurité pour les enseignants et le personnel
const HORIZON_ETUDIANT_JOURS = 7; // RG-SPA-05
const HORIZON_AUTRES_JOURS = 30; // RG-SPA-05 : enseignants et personnel prioritaires
const DELAI_CHECKIN_MS = 15 * MINUTE_MS; // RG-SPA-04
const AVANCE_CHECKIN_MS = 10 * MINUTE_MS; // on accepte un scan jusqu'à 10 min avant le début

/*
 * RG-SPA-03 et RG-SPA-02 : deux verrous imbriqués, toujours dans le même ordre
 * (utilisateur puis salle) :
 *  - verrou utilisateur : le quota étudiant (2 réservations actives) est vérifié et
 *    consommé sans entrelacement, même sur des salles différentes ;
 *  - verrou salle : le contrôle de conflit de créneau et l'écriture se suivent.
 */
function lienCheckin(code) {
  const baseUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  return `${baseUrl}/checkin.html?code=${code}`;
}

async function avecQr(resa) {
  const brut = resa.toJSON();
  if (resa.statut === 'CONFIRMEE') {
    brut.lienCheckin = lienCheckin(resa.codeCheckin);
    brut.qrCode = await QRCode.toDataURL(brut.lienCheckin, { margin: 1, width: 220 });
  } else {
    delete brut.codeCheckin; // inutile une fois la réservation passée
  }
  return brut;
}

function chevauchement(salleId, debut, fin, exclureId) {
  return {
    salleId,
    statut: { [Op.in]: STATUTS_RESA_SALLE_ACTIFS },
    debut: { [Op.lt]: fin },
    fin: { [Op.gt]: debut },
    ...(exclureId ? { id: { [Op.ne]: exclureId } } : {}),
  };
}

/** RG-SPA-01, RG-SPA-02, RG-SPA-05 : vérifie un créneau demandé */
async function validerCreneau(user, donnees, exclureId = null) {
  const debut = new Date(donnees.debut);
  const fin = new Date(donnees.fin);
  if (!donnees.debut || !donnees.fin || Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime())) {
    throw new HttpError(400, 'Début et fin du créneau obligatoires.');
  }
  const duree = (fin - debut) / MINUTE_MS;
  if (duree < DUREE_MIN || duree > DUREE_MAX) {
    throw new HttpError(400, 'Une réservation dure entre 30 minutes et 4 heures.');
  }
  if (debut <= new Date()) throw new HttpError(400, 'Le créneau doit commencer dans le futur.');

  const horizonJours = user.role === 'ETUDIANT' ? HORIZON_ETUDIANT_JOURS : HORIZON_AUTRES_JOURS;
  if (debut.getTime() - Date.now() > horizonJours * JOUR_MS) {
    throw new HttpError(400, `Vous pouvez réserver au plus ${horizonJours} jours à l'avance.`);
  }

  // RG-SPA-02 : 2 réservations actives pour un étudiant ; plafond de sécurité pour tous les rôles
  const maximum = user.role === 'ETUDIANT' ? MAX_RESA_ETUDIANT : MAX_RESA_AUTRES;
  const actives = await ReservationSalle.count({
    where: {
      userId: user.id,
      statut: { [Op.in]: STATUTS_RESA_SALLE_ACTIFS },
      fin: { [Op.gt]: new Date() },
      ...(exclureId ? { id: { [Op.ne]: exclureId } } : {}),
    },
  });
  if (actives >= maximum) {
    throw new HttpError(
      409,
      user.role === 'ETUDIANT'
        ? 'Vous avez déjà 2 réservations de salle actives (limite étudiante).'
        : `Vous avez déjà ${MAX_RESA_AUTRES} réservations de salle actives.`
    );
  }
  return { debut, fin };
}

/** CA3 : créneaux proches et libres, de même durée, à proposer en cas de conflit */
async function creneauxProches(salleId, debut, fin) {
  const duree = fin - debut;
  const candidats = [];
  for (let decalage = -4; decalage <= 8; decalage += 1) {
    if (decalage === 0) continue;
    const d = new Date(debut.getTime() + decalage * 30 * MINUTE_MS);
    if (d <= new Date()) continue;
    const f = new Date(d.getTime() + duree);
    // eslint-disable-next-line no-await-in-loop
    const pris = await ReservationSalle.count({ where: chevauchement(salleId, d, f) });
    if (!pris) candidats.push({ debut: d, fin: f, ecart: Math.abs(decalage) });
  }
  return candidats.sort((a, b) => a.ecart - b.ecart).slice(0, 3).map(({ debut: d, fin: f }) => ({ debut: d, fin: f }));
}

function exigerAccesSalles(user) {
  pointsService.exigerNonSuspendu(user); // RG-03
  if (user.interditSallesJusquA && new Date(user.interditSallesJusquA) > new Date()) {
    const date = new Date(user.interditSallesJusquA).toLocaleDateString('fr-FR');
    throw new HttpError(403, `Réservation de salle impossible jusqu’au ${date} (3 absences sans check-in en 30 jours).`);
  }
}

/**
 * SMARTC-18 CA1 : réservation enregistrée (moins de 2 s) avec un QR code.
 * CA2 : limites étudiantes (2 réservations actives, 7 jours d'avance ; 30 jours pour un enseignant).
 * CA3 : conflit de créneau -> la seconde demande reçoit des créneaux proches.
 */
async function reserver(user, salleId, donnees = {}) {
  exigerAccesSalles(user);
  await traiterNoShows();
  const salle = await salleActive(salleId);

  const resa = await avecVerrou(`user:${user.id}`, async () => {
    const { debut, fin } = await validerCreneau(user, donnees);
    return avecVerrou(`salle:${salle.id}`, () => creerSiLibre(user, salle, debut, fin));
  });

  return { message: `Salle ${salle.nom} réservée.`, reservation: await avecQr(resa) };
}

async function creerSiLibre(user, salle, debut, fin) {
  const conflit = await ReservationSalle.count({ where: chevauchement(salle.id, debut, fin) });
  if (conflit) {
    throw new HttpError(409, 'Ce créneau vient d’être réservé. Voici des créneaux proches disponibles.', {
      creneauxProches: await creneauxProches(salle.id, debut, fin),
    });
  }
  return ReservationSalle.create({
    salleId: salle.id,
    userId: user.id,
    debut,
    fin,
    codeCheckin: crypto.randomBytes(16).toString('hex'),
  });
}

async function reservationDe(user, id) {
  const resa = await ReservationSalle.findByPk(id, { include: [{ model: Salle, as: 'salle' }] });
  if (!resa || resa.userId !== user.id) throw new HttpError(404, 'Réservation introuvable.');
  return resa;
}

/** SMARTC-19 CA1 : changer de créneau avant le début (mêmes règles, l'ancien est libéré) */
async function modifier(user, id, donnees = {}) {
  exigerAccesSalles(user);
  const resa = await reservationDe(user, id);
  if (resa.statut !== 'CONFIRMEE') throw new HttpError(409, 'Cette réservation ne peut plus être modifiée.');
  if (new Date(resa.debut) <= new Date()) {
    throw new HttpError(409, 'Le créneau a commencé : seule la libération anticipée est possible.');
  }
  await avecVerrou(`user:${user.id}`, async () => {
    const { debut, fin } = await validerCreneau(user, donnees, resa.id);
    await avecVerrou(`salle:${resa.salleId}`, async () => {
      const conflit = await ReservationSalle.count({ where: chevauchement(resa.salleId, debut, fin, resa.id) });
      if (conflit) {
        throw new HttpError(409, 'Ce nouveau créneau est déjà réservé.', {
          creneauxProches: await creneauxProches(resa.salleId, debut, fin),
        });
      }
      await resa.update({ debut, fin });
    });
  });
  return { message: 'Réservation modifiée.', reservation: await avecQr(resa) };
}

/** SMARTC-19 CA2 : annulation avant le début, la salle redevient libre immédiatement */
async function annuler(user, id) {
  const resa = await reservationDe(user, id);
  if (resa.statut !== 'CONFIRMEE') throw new HttpError(409, 'Cette réservation n’est plus active.');
  if (new Date(resa.debut) <= new Date()) {
    throw new HttpError(409, 'Le créneau a commencé : utilisez « Libérer la salle ».');
  }
  await resa.update({ statut: 'ANNULEE' });
  return { message: 'Réservation annulée : la salle est de nouveau disponible.' };
}

/**
 * SMARTC-19 CA3 : créneau commencé -> seule la libération anticipée est possible.
 * Elle exige un check-in : sinon, libérer servirait à échapper à la pénalité de no-show (RG-GAM-04).
 */
async function liberer(user, id) {
  const resa = await reservationDe(user, id);
  const maintenant = new Date();
  if (resa.statut === 'CONFIRMEE' && new Date(resa.debut) > maintenant) {
    throw new HttpError(409, 'Le créneau n’a pas commencé : utilisez « Annuler ».');
  }
  if (resa.statut === 'CONFIRMEE') {
    throw new HttpError(409, 'Faites d’abord le check-in avec le QR code : sans check-in, la réservation sera libérée automatiquement après 15 minutes.');
  }
  if (resa.statut !== 'EN_COURS' || new Date(resa.fin) <= maintenant) {
    throw new HttpError(409, 'Cette réservation n’est plus active.');
  }
  await resa.update({ statut: 'TERMINEE', fin: maintenant });
  return { message: 'Salle libérée, merci !' };
}

/** SMARTC-21 CA1 : check-in avec le code du QR, dans les 15 minutes suivant le début : +5 points */
async function checkin(user, code) {
  if (!code || typeof code !== 'string') throw new HttpError(400, 'QR code invalide.');
  const resa = await ReservationSalle.findOne({ where: { codeCheckin: code }, include: [{ model: Salle, as: 'salle' }] });
  if (!resa || resa.userId !== user.id) throw new HttpError(404, 'Réservation introuvable pour ce QR code.');
  if (resa.statut === 'EN_COURS') throw new HttpError(409, 'Check-in déjà effectué.');
  if (resa.statut !== 'CONFIRMEE') throw new HttpError(409, 'Cette réservation n’est plus active.');

  const debut = new Date(resa.debut).getTime();
  const maintenant = Date.now();
  if (maintenant < debut - AVANCE_CHECKIN_MS) throw new HttpError(409, 'Trop tôt : le check-in ouvre 10 minutes avant le début.');
  if (maintenant > debut + DELAI_CHECKIN_MS) throw new HttpError(409, 'Délai de 15 minutes dépassé : la réservation a été libérée.');

  const [pris] = await ReservationSalle.update(
    { statut: 'EN_COURS', checkinLe: new Date() },
    { where: { id: resa.id, statut: 'CONFIRMEE' } }
  );
  if (pris !== 1) throw new HttpError(409, 'Check-in déjà effectué.');
  // Au plus 2 check-ins récompensés par jour : réserver, faire le check-in et libérer en boucle
  // ne rapporte donc rien au-delà (même principe que RG-GAM-07 pour les trajets)
  const mouvement = await pointsService.recompenserCheckin(user.id, `resa-salle:${resa.id}`);
  return {
    message: mouvement
      ? `Check-in enregistré en salle ${resa.salle.nom} : +${mouvement.pointsAppliques} points verts.`
      : `Check-in enregistré en salle ${resa.salle.nom} (limite de ${pointsService.MAX_CHECKINS_RECOMPENSES_PAR_JOUR} check-ins récompensés par jour atteinte).`,
  };
}

/**
 * SMARTC-21 CA2 + CA3 : sans check-in 15 min après le début, la réservation est
 * libérée (NO_SHOW, -10 points) ; au 3e no-show sur 30 jours, interdiction 7 jours.
 * Appelée au début des actions et chaque minute par le serveur.
 */
async function traiterNoShows() {
  const limite = new Date(Date.now() - DELAI_CHECKIN_MS);
  const absents = await ReservationSalle.findAll({
    where: { statut: 'CONFIRMEE', debut: { [Op.lt]: limite } },
    include: [{ model: Salle, as: 'salle' }],
  });
  for (const r of absents) {
    // eslint-disable-next-line no-await-in-loop
    const [pris] = await ReservationSalle.update({ statut: 'NO_SHOW' }, { where: { id: r.id, statut: 'CONFIRMEE' } });
    if (pris === 1) {
      // eslint-disable-next-line no-await-in-loop
      const sanction = await pointsService.sanctionnerNoShow(r.userId, `resa-salle:${r.id}`);
      try {
        // eslint-disable-next-line no-await-in-loop
        await notifier(r.userId, 'ANNULATION', {
          titre: 'Réservation de salle libérée',
          message:
            `Sans check-in 15 minutes après le début, votre réservation de la salle ${r.salle.nom} a été libérée (-10 points verts).` +
            (sanction.interditSallesJusquA ? ' Troisième absence en 30 jours : réservation de salles impossible pendant 7 jours.' : ''),
          lien: '/mes-salles.html',
        });
      } catch (err) {
        console.error('Notification non envoyée :', err.message);
      }
    }
  }
  // Ménage : les réservations en cours dont l'heure de fin est passée sont terminées
  await ReservationSalle.update({ statut: 'TERMINEE' }, { where: { statut: 'EN_COURS', fin: { [Op.lt]: new Date() } } });
  return absents.length;
}

async function mesReservations(user) {
  await traiterNoShows();
  const resas = await ReservationSalle.findAll({
    where: { userId: user.id, fin: { [Op.gte]: new Date(Date.now() - 7 * JOUR_MS) } },
    include: [{ model: Salle, as: 'salle', attributes: ['id', 'nom', 'batiment'] }],
    order: [['debut', 'ASC']],
  });
  return { reservations: await Promise.all(resas.map(avecQr)) };
}

module.exports = {
  reserver,
  modifier,
  annuler,
  liberer,
  checkin,
  traiterNoShows,
  mesReservations,
  DUREE_MIN,
  DUREE_MAX,
};
