// Table "notification_preferences" : choix de l'utilisateur, par type d'événement (CA2)
// Absence de ligne = e-mail activé (valeur par défaut).
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const { TYPES_NOTIFICATION } = require('./Notification');

const NotificationPreference = sequelize.define(
  'NotificationPreference',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    type: { type: DataTypes.ENUM(...TYPES_NOTIFICATION), allowNull: false },
    emailActif: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  },
  {
    tableName: 'notification_preferences',
    indexes: [{ unique: true, fields: ['userId', 'type'] }],
  }
);

module.exports = NotificationPreference;
