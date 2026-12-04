// SMARTC-18 / 19 / 21 : table "reservations_salles"
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// CONFIRMEE -> EN_COURS (check-in) -> TERMINEE ; CONFIRMEE -> ANNULEE | NO_SHOW
const STATUTS_RESA_SALLE = ['CONFIRMEE', 'EN_COURS', 'TERMINEE', 'ANNULEE', 'NO_SHOW'];
const STATUTS_RESA_SALLE_ACTIFS = ['CONFIRMEE', 'EN_COURS'];

const ReservationSalle = sequelize.define(
  'ReservationSalle',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    salleId: { type: DataTypes.INTEGER, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    debut: { type: DataTypes.DATE, allowNull: false },
    fin: { type: DataTypes.DATE, allowNull: false },
    statut: { type: DataTypes.ENUM(...STATUTS_RESA_SALLE), allowNull: false, defaultValue: 'CONFIRMEE' },
    // Code imprimé dans le QR code (aléatoire, impossible à deviner)
    codeCheckin: { type: DataTypes.STRING, allowNull: false, unique: true },
    checkinLe: { type: DataTypes.DATE, allowNull: true },
  },
  {
    tableName: 'reservations_salles',
    indexes: [{ fields: ['salleId', 'statut', 'debut'] }, { fields: ['userId', 'statut'] }],
  }
);

module.exports = ReservationSalle;
module.exports.STATUTS_RESA_SALLE = STATUTS_RESA_SALLE;
module.exports.STATUTS_RESA_SALLE_ACTIFS = STATUTS_RESA_SALLE_ACTIFS;
