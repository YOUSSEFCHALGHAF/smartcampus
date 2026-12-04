// SMARTC-16 / SMARTC-17 : table "salles" (salles de travail et leurs capteurs)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Salle = sequelize.define(
  'Salle',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    nom: { type: DataTypes.STRING, allowNull: false },
    batiment: { type: DataTypes.STRING, allowNull: false },
    capacite: { type: DataTypes.INTEGER, allowNull: false },
    // Équipements : [{ nom: 'Vidéoprojecteur', etat: 'FONCTIONNEL' | 'EN_PANNE' }]
    equipements: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '[]',
      get() {
        return JSON.parse(this.getDataValue('equipements') || '[]');
      },
      set(valeur) {
        this.setDataValue('equipements', JSON.stringify(valeur || []));
      },
    },
    // Une salle désactivée par l'administrateur n'apparaît plus (SMARTC-16 CA3)
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    // SMARTC-17 : dernière mesure du capteur de présence
    occupee: { type: DataTypes.BOOLEAN, allowNull: true },
    derniereMesureLe: { type: DataTypes.DATE, allowNull: true },
  },
  { tableName: 'salles' }
);

module.exports = Salle;
