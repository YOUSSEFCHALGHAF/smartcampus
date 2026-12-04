// Démarre le serveur
require('dotenv').config({ quiet: true });
const app = require('./app');
const { sequelize } = require('./models');

const PORT = process.env.PORT || 3000;

async function demarrer() {
  await sequelize.sync(); // crée les tables si elles n'existent pas

  // SMARTC-11 CA3 : toutes les 5 minutes, les demandes sans réponse 2 h avant le départ expirent
  const { expirerDemandesEchues } = require('./services/reservationService');
  setInterval(() => expirerDemandesEchues().catch((err) => console.error(err)), 5 * 60 * 1000).unref();
  // SMARTC-21 CA2 : chaque minute, les réservations de salle sans check-in après 15 min sont libérées
  const { traiterNoShows } = require('./services/reservationSalleService');
  setInterval(() => traiterNoShows().catch((err) => console.error(err)), 60 * 1000).unref();

  app.listen(PORT, () => {
    console.log(`Serveur démarré sur http://localhost:${PORT}`);
  });
}

demarrer().catch((err) => {
  console.error('Impossible de démarrer le serveur :', err);
  process.exit(1);
});
