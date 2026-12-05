// Fichier : scripts/expirer-liens.js
// Démo SMARTC-14 CA2 : fait expirer tous les liens « mot de passe oublié » en cours,
// comme si 1 heure était passée. À utiliser seulement en développement.
require('dotenv').config({ quiet: true });
const { Op } = require('sequelize');
const { sequelize, User } = require('../src/models');

async function expirer() {
  const [nombre] = await User.update(
    { reinitExpireLe: new Date(Date.now() - 1000) },
    { where: { reinitTokenHash: { [Op.ne]: null } } }
  );
  console.log(`${nombre} lien(s) de réinitialisation expiré(s).`);
  await sequelize.close();
}

expirer().catch((err) => {
  console.error(err);
  process.exit(1);
});