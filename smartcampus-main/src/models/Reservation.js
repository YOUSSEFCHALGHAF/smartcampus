// SMARTC-10 / SMARTC-11 : table "reservations" (demandes de place sur un trajet)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// EN_ATTENTE -> CONFIRMEE | REFUSEE | EXPIREE ; une demande active peut être ANNULEE
const STATUTS_RESERVATION = ['EN_ATTENTE', 'CONFIRMEE', 'REFUSEE', 'EXPIREE', 'ANNULEE'];
const STATUTS_ACTIFS = ['EN_ATTENTE', 'CONFIRMEE'];

const Reservation = sequelize.define(
  'Reservation',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    trajetId: { type: DataTypes.INTEGER, allowNull: false },
    passagerId: { type: DataTypes.INTEGER, allowNull: false },
    statut: {
      type: DataTypes.ENUM(...STATUTS_RESERVATION),
      allowNull: false,
      defaultValue: 'EN_ATTENTE',
    },
    // SMARTC-20 / RG-GAM-06 : le passager confirme que le trajet a bien eu lieu
    trajetConfirmeLe: { type: DataTypes.DATE, allowNull: true },
  },
  {
    tableName: 'reservations',
    indexes: [{ fields: ['trajetId', 'statut'] }, { fields: ['passagerId', 'statut'] }],
  }
);

module.exports = Reservation;
module.exports.STATUTS_RESERVATION = STATUTS_RESERVATION;
module.exports.STATUTS_ACTIFS = STATUTS_ACTIFS;
