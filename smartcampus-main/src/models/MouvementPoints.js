// SMARTC-20 : journal des points verts (chaque gain ou pénalité est tracé)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// TRAJET_CONDUCTEUR (+20/passager), TRAJET_PASSAGER (+15), CHECKIN (+5),
// NO_SHOW (-10), ANNULATION_TARDIVE (-10)
const MOTIFS_POINTS = ['TRAJET_CONDUCTEUR', 'TRAJET_PASSAGER', 'CHECKIN', 'NO_SHOW', 'ANNULATION_TARDIVE'];

const MouvementPoints = sequelize.define(
  'MouvementPoints',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    motif: { type: DataTypes.ENUM(...MOTIFS_POINTS), allowNull: false },
    // Points prévus par le barème, et points réellement appliqués (le solde ne descend pas sous 0)
    points: { type: DataTypes.INTEGER, allowNull: false },
    pointsAppliques: { type: DataTypes.INTEGER, allowNull: false },
    // Objet concerné (trajet, réservation de salle...) : "trajet:12", "resa-salle:4"
    reference: { type: DataTypes.STRING, allowNull: true },
  },
  { tableName: 'mouvements_points', updatedAt: false, indexes: [{ fields: ['userId', 'motif', 'createdAt'] }] }
);

module.exports = MouvementPoints;
module.exports.MOTIFS_POINTS = MOTIFS_POINTS;
