// Table "notifications" : les notifications in-app (centre de notifications)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// Événements qui déclenchent une notification (CA1)
const TYPES_NOTIFICATION = ['DEMANDE', 'ACCEPTATION', 'ANNULATION', 'RAPPEL'];

const Notification = sequelize.define(
  'Notification',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    type: { type: DataTypes.ENUM(...TYPES_NOTIFICATION), allowNull: false },
    titre: { type: DataTypes.STRING, allowNull: false },
    message: { type: DataTypes.TEXT, allowNull: false },
    // Lien optionnel vers la ressource concernée (trajet, réservation...)
    lien: { type: DataTypes.STRING, allowNull: true },
    lue: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    // ENVOYE, DESACTIVE (préférence de l'utilisateur) ou ECHEC
    emailStatut: { type: DataTypes.STRING, allowNull: false, defaultValue: 'ENVOYE' },
  },
  {
    tableName: 'notifications',
    indexes: [{ fields: ['userId', 'lue', 'createdAt'] }],
  }
);

module.exports = Notification;
module.exports.TYPES_NOTIFICATION = TYPES_NOTIFICATION;
