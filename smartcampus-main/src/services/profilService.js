// SMARTC-12 [BF-CPT-04] Gérer son profil et son véhicule
const { Op } = require('sequelize');
const { User, Vehicule, Trajet, Reservation } = require('../models');
const HttpError = require('../utils/HttpError');

const PREFERENCES_AUTORISEES = ['nonFumeur', 'musique', 'discussion'];
const CHAMPS_VEHICULE = { marque: 'Marque', couleur: 'Couleur', immatriculation: 'Immatriculation' };

function texte(valeur) {
  return valeur === undefined || valeur === null ? '' : String(valeur).trim();
}

/** CA3 : un champ obligatoire vide bloque l'enregistrement et est signalé */
function exigerChamps(donnees, libelles) {
  const manquants = Object.keys(libelles).filter((c) => !texte(donnees[c]));
  if (manquants.length) {
    throw new HttpError(
      400,
      `Champs obligatoires manquants : ${manquants.map((c) => libelles[c]).join(', ')}.`,
      { champs: manquants }
    );
  }
}

async function lireProfil(user) {
  const vehicule = await Vehicule.findOne({ where: { userId: user.id } });
  return { user, vehicule };
}

async function modifierProfil(user, donnees = {}) {
  exigerChamps(donnees, { nom: 'Nom', prenom: 'Prénom' });

  const telephone = texte(donnees.telephone);
  if (telephone && !/^\+?[0-9][0-9 .-]{7,18}$/.test(telephone)) {
    throw new HttpError(400, 'Numéro de téléphone invalide.', { champs: ['telephone'] });
  }
  const photoUrl = texte(donnees.photoUrl);
  if (photoUrl && !/^https?:\/\/\S+$/i.test(photoUrl)) {
    throw new HttpError(400, 'Adresse de photo invalide (http:// ou https://).', { champs: ['photoUrl'] });
  }

  const preferences = {};
  const recues = donnees.preferences || {};
  PREFERENCES_AUTORISEES.forEach((cle) => {
    if (recues[cle] !== undefined) preferences[cle] = Boolean(recues[cle]);
  });

  await user.update({
    nom: texte(donnees.nom),
    prenom: texte(donnees.prenom),
    telephone: telephone || null,
    photoUrl: photoUrl || null,
    preferences,
  });
  return lireProfil(user);
}

/** CA1 : marque, couleur et immatriculation valident le véhicule (RG-MOB-01) */
async function enregistrerVehicule(user, donnees = {}) {
  exigerChamps(donnees, CHAMPS_VEHICULE);
  const immatriculation = texte(donnees.immatriculation);
  if (!/^[A-Za-z0-9 -]{4,15}$/.test(immatriculation)) {
    throw new HttpError(400, 'Immatriculation invalide.', { champs: ['immatriculation'] });
  }

  const valeurs = {
    marque: texte(donnees.marque),
    modele: texte(donnees.modele) || null,
    couleur: texte(donnees.couleur),
    immatriculation,
  };
  const existant = await Vehicule.findOne({ where: { userId: user.id } });
  const vehicule = existant
    ? await existant.update(valeurs)
    : await Vehicule.create({ ...valeurs, userId: user.id });
  return { vehicule };
}

function aUnVehicule(userId) {
  return Vehicule.count({ where: { userId } }).then((n) => n > 0);
}

/**
 * CA2 : deux usagers partagent un trajet confirmé si l'un conduit un trajet
 * sur lequel l'autre a une réservation CONFIRMEE.
 */
async function partagentTrajetConfirme(idA, idB) {
  if (!idA || !idB || idA === idB) return false;
  const n = await Reservation.count({
    where: {
      statut: 'CONFIRMEE',
      [Op.or]: [
        { passagerId: idA, '$trajet.conducteurId$': idB },
        { passagerId: idB, '$trajet.conducteurId$': idA },
      ],
    },
    include: [{ model: Trajet, as: 'trajet', attributes: [] }],
  });
  return n > 0;
}

/** Ce qu'un autre usager peut voir de quelqu'un (le téléphone seulement si trajet confirmé) */
async function profilPublic(cible, lecteurId) {
  const user = cible instanceof User ? cible : await User.findByPk(cible);
  if (!user) return null;
  const vehicule = await Vehicule.findOne({ where: { userId: user.id } });
  const visible = {
    id: user.id,
    prenom: user.prenom,
    nom: user.nom,
    role: user.role,
    photoUrl: user.photoUrl,
    preferences: user.preferences,
    vehicule: vehicule ? { marque: vehicule.marque, modele: vehicule.modele, couleur: vehicule.couleur } : null,
  };
  if (user.telephone && (await partagentTrajetConfirme(user.id, lecteurId))) {
    visible.telephone = user.telephone;
  }
  return visible;
}

module.exports = {
  lireProfil,
  modifierProfil,
  enregistrerVehicule,
  aUnVehicule,
  partagentTrajetConfirme,
  profilPublic,
};
