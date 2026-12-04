// SMARTC-8 : table "trajets" (trajets de covoiturage publiés par les conducteurs)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const STATUTS_TRAJET = ['OUVERT', 'ANNULE', 'TERMINE'];

const Trajet = sequelize.define(
  'Trajet',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    conducteurId: { type: DataTypes.INTEGER, allowNull: false },
    depart: { type: DataTypes.STRING, allowNull: false },
    arrivee: { type: DataTypes.STRING, allowNull: false },
    dateDepart: { type: DataTypes.DATE, allowNull: false },
    // Durée estimée : sert à détecter les trajets qui se chevauchent (RG-MOB-04)
    dureeMinutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 60 },
    // Distance (km) : servira au calcul du CO₂ économisé (BF-MOB-08)
    distanceKm: { type: DataTypes.FLOAT, allowNull: true },
    placesTotal: { type: DataTypes.INTEGER, allowNull: false },
    // RG-MOB-09 : ne descend jamais sous 0 (décrément contrôlé en base)
    placesDisponibles: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0 } },
    statut: { type: DataTypes.ENUM(...STATUTS_TRAJET), allowNull: false, defaultValue: 'OUVERT' },
    // Trajet régulier : toutes les occurrences partagent le même identifiant de groupe
    regulier: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    groupeId: { type: DataTypes.STRING, allowNull: true },
  },
  {
    tableName: 'trajets',
    indexes: [{ fields: ['statut', 'dateDepart'] }, { fields: ['conducteurId'] }],
  }
);

module.exports = Trajet;
module.exports.STATUTS_TRAJET = STATUTS_TRAJET;
