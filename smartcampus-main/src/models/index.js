// Point d'entrée unique des modèles (les relations entre tables seront ajoutées ici)
const sequelize = require('../config/database');
const User = require('./User');
const RevokedToken = require('./RevokedToken');
const Notification = require('./Notification');
const NotificationPreference = require('./NotificationPreference');

User.hasMany(Notification, { foreignKey: 'userId', onDelete: 'CASCADE' });
Notification.belongsTo(User, { foreignKey: 'userId' });
User.hasMany(NotificationPreference, { foreignKey: 'userId', onDelete: 'CASCADE' });
NotificationPreference.belongsTo(User, { foreignKey: 'userId' });

module.exports = { sequelize, User, RevokedToken, Notification, NotificationPreference };
