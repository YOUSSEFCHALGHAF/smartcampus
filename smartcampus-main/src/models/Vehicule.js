// SMARTC-12 : table "vehicules" (un véhicule par conducteur, RG-MOB-01)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Vehicule = sequelize.define(
  'Vehicule',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    marque: { type: DataTypes.STRING, allowNull: false },
    modele: { type: DataTypes.STRING, allowNull: true },
    couleur: { type: DataTypes.STRING, allowNull: false },
    immatriculation: {
      type: DataTypes.STRING,
      allowNull: false,
      set(valeur) {
        this.setDataValue('immatriculation', String(valeur).trim().toUpperCase().replace(/\s+/g, ' '));
      },
    },
  },
  { tableName: 'vehicules' }
);

module.exports = Vehicule;
