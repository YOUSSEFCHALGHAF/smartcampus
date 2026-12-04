// Point d'entrée unique des modèles (les relations entre tables seront ajoutées ici)
const sequelize = require('../config/database');
const User = require('./User');
const RevokedToken = require('./RevokedToken');
const Notification = require('./Notification');
const NotificationPreference = require('./NotificationPreference');
const Vehicule = require('./Vehicule');
const Trajet = require('./Trajet');
const Reservation = require('./Reservation');
const Salle = require('./Salle');
const ReservationSalle = require('./ReservationSalle');
const MouvementPoints = require('./MouvementPoints');

User.hasMany(Notification, { foreignKey: 'userId', onDelete: 'CASCADE' });
Notification.belongsTo(User, { foreignKey: 'userId' });
User.hasMany(NotificationPreference, { foreignKey: 'userId', onDelete: 'CASCADE' });
NotificationPreference.belongsTo(User, { foreignKey: 'userId' });

// SMARTC-12 : un véhicule par utilisateur
User.hasOne(Vehicule, { foreignKey: 'userId', as: 'vehicule', onDelete: 'CASCADE' });
Vehicule.belongsTo(User, { foreignKey: 'userId' });

// SMARTC-8 : un conducteur publie des trajets
User.hasMany(Trajet, { foreignKey: 'conducteurId', as: 'trajets', onDelete: 'CASCADE' });
Trajet.belongsTo(User, { foreignKey: 'conducteurId', as: 'conducteur' });

// SMARTC-10 : un passager réserve une place sur un trajet
Trajet.hasMany(Reservation, { foreignKey: 'trajetId', as: 'reservations', onDelete: 'CASCADE' });
Reservation.belongsTo(Trajet, { foreignKey: 'trajetId', as: 'trajet' });
User.hasMany(Reservation, { foreignKey: 'passagerId', as: 'reservations', onDelete: 'CASCADE' });
Reservation.belongsTo(User, { foreignKey: 'passagerId', as: 'passager' });

// SMARTC-18 : réservations de salles
Salle.hasMany(ReservationSalle, { foreignKey: 'salleId', as: 'reservations', onDelete: 'CASCADE' });
ReservationSalle.belongsTo(Salle, { foreignKey: 'salleId', as: 'salle' });
User.hasMany(ReservationSalle, { foreignKey: 'userId', as: 'reservationsSalles', onDelete: 'CASCADE' });
ReservationSalle.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// SMARTC-20 : journal des points verts
User.hasMany(MouvementPoints, { foreignKey: 'userId', as: 'mouvementsPoints', onDelete: 'CASCADE' });
MouvementPoints.belongsTo(User, { foreignKey: 'userId' });

module.exports = {
  Salle,
  ReservationSalle,
  MouvementPoints,
  sequelize,
  User,
  RevokedToken,
  Notification,
  NotificationPreference,
  Vehicule,
  Trajet,
  Reservation,
};
