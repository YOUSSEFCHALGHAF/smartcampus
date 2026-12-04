// SMARTC-17 : simulateur des capteurs de présence (pas de matériel IoT réel, risque R-03)
// Toutes les 3 secondes, chaque salle envoie « occupée » ou « libre » au serveur.
// Utilisation (serveur déjà lancé) : npm run capteurs
require('dotenv').config({ quiet: true });
const { sequelize, Salle } = require('../src/models');

const URL_API = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
const CLE = process.env.CAPTEUR_API_KEY;
const INTERVALLE_MS = 3000;
// Une salle (la dernière) ne répond jamais : elle s'affiche « inconnue » (CA3)
const SALLE_MUETTE = true;

async function demarrer() {
  if (!CLE) {
    console.error('CAPTEUR_API_KEY manquant dans .env');
    process.exit(1);
  }
  const salles = await Salle.findAll({ where: { active: true }, order: [['id', 'ASC']] });
  await sequelize.close();
  const actives = SALLE_MUETTE && salles.length > 1 ? salles.slice(0, -1) : salles;
  const etat = new Map(actives.map((s) => [s.id, Math.random() < 0.5]));
  console.log(`Simulation de ${actives.length} capteur(s) vers ${URL_API} (Ctrl+C pour arrêter)`);

  setInterval(async () => {
    for (const salle of actives) {
      // 20 % de chances qu'une salle change d'état à chaque mesure
      if (Math.random() < 0.2) etat.set(salle.id, !etat.get(salle.id));
      try {
        const reponse = await fetch(`${URL_API}/api/capteurs/${salle.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Capteur-Cle': CLE },
          body: JSON.stringify({ occupee: etat.get(salle.id) }),
        });
        if (!reponse.ok) console.error(`Salle ${salle.nom} : HTTP ${reponse.status}`);
      } catch (err) {
        console.error(`Serveur injoignable : ${err.message}`);
      }
    }
  }, INTERVALLE_MS);
}

demarrer();
