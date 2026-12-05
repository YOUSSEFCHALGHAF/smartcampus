// Table "users" : les comptes des utilisateurs
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const User = sequelize.define(
  'User',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    nom: { type: DataTypes.STRING, allowNull: false },
    prenom: { type: DataTypes.STRING, allowNull: false },
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
      validate: { isEmail: true },
      // On stocke toujours l'e-mail en minuscules et sans espaces
      set(valeur) {
        this.setDataValue('email', String(valeur).trim().toLowerCase());
      },
    },
    // On ne stocke JAMAIS le mot de passe en clair, seulement son hash bcrypt
    motDePasseHash: { type: DataTypes.STRING, allowNull: false },
    role: {
      type: DataTypes.ENUM('ETUDIANT', 'ENSEIGNANT', 'PERSONNEL', 'ADMIN'),
      allowNull: false,
      defaultValue: 'ETUDIANT',
    },
    // SMARTC-6 : un compte créé par inscription reste inactif tant que l'e-mail
    // n'est pas vérifié. Valeur par défaut true pour les comptes créés autrement
    // (données de démo, administrateur).
    emailVerifie: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    // Seule l'empreinte SHA-256 du jeton de vérification est stockée (jamais le jeton lui-même)
    verificationTokenHash: { type: DataTypes.STRING, allowNull: true },
    verificationExpireLe: { type: DataTypes.DATE, allowNull: true },
    // SMARTC-14 : lien « mot de passe oublié ». Comme pour la vérification de l'e-mail,
    // seule l'empreinte SHA-256 du jeton est stockée. Remise à null dès que le lien a servi.
    reinitTokenHash: { type: DataTypes.STRING, allowNull: true },
    reinitExpireLe: { type: DataTypes.DATE, allowNull: true },
    // SMARTC-14 CA3 : augmente de 1 à chaque changement de mot de passe. Chaque jeton JWT
    // contient la version du moment ("ver") : s'il ne correspond plus, le jeton est refusé.
    versionJeton: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    // RGPD : date à laquelle l'utilisateur a accepté la politique de confidentialité
    consentementRgpdLe: { type: DataTypes.DATE, allowNull: true },
    // SMARTC-12 : profil. Le téléphone n'est montré à un autre usager qu'après
    // la confirmation d'un trajet commun (voir profilService.profilPublic).
    telephone: { type: DataTypes.STRING, allowNull: true },
    photoUrl: { type: DataTypes.STRING, allowNull: true },
    // SMARTC-20 : solde de points verts (jamais négatif, RG-GAM-08)
    soldePoints: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    // RG-03 : compte suspendu (ni réservation ni publication). La pose de la suspension
    // (RG-MOB-08, annulations tardives) arrive avec SMARTC-15.
    suspenduJusquA: { type: DataTypes.DATE, allowNull: true },
    // Sécurité : rôle demandé à l'inscription (ENSEIGNANT ou PERSONNEL). Le compte reste
    // ÉTUDIANT tant qu'un administrateur ne l'a pas validé (SMARTC-24).
    roleDemande: { type: DataTypes.STRING, allowNull: true },
    // RG-SPA-07 : interdiction de réserver une salle après 3 no-shows en 30 jours
    interditSallesJusquA: { type: DataTypes.DATE, allowNull: true },
    // Préférences de covoiturage : { nonFumeur, musique, discussion }
    preferences: {
      type: DataTypes.TEXT,
      allowNull: true,
      get() {
        const brut = this.getDataValue('preferences');
        return brut ? JSON.parse(brut) : {};
      },
      set(valeur) {
        this.setDataValue('preferences', valeur ? JSON.stringify(valeur) : null);
      },
    },
  },
  { tableName: 'users' }
);

// BNF-05 : le hash et le jeton de vérification ne doivent jamais sortir dans une réponse JSON
User.prototype.toJSON = function () {
  const valeurs = { ...this.get() };
  delete valeurs.motDePasseHash;
  delete valeurs.verificationTokenHash;
  delete valeurs.verificationExpireLe;
  delete valeurs.reinitTokenHash; // SMARTC-14
  delete valeurs.reinitExpireLe;
  delete valeurs.versionJeton;
  return valeurs;
};

module.exports = User;
