// Fichier : scripts/demo-annulation.js
// Démo SMARTC-15 (à utiliser seulement en développement)
//
//   npm run demo:depart-proche [-- <idTrajet>]
//     Avance le départ d'un trajet à « dans 90 minutes » pour montrer une annulation
//     tardive (CA2). Sans identifiant : le prochain trajet qui a une réservation confirmée.
//     (Les réservations se font plus de 2 h avant le départ : réservez et acceptez AVANT.)
//
//   npm run demo:historique-tardives -- <email>
//     Ajoute 3 annulations tardives « d'hier » à cet utilisateur : la suivante sera
//     la 4e en 30 jours et suspendra le compte 7 jours (CA4).
require('dotenv').config({ quiet: true });
const { Op } = require('sequelize');
const { sequelize, User, Trajet, Reservation, MouvementPoints } = require('../src/models');

async function departProche(idTrajet) {
  const trajet = idTrajet
    ? await Trajet.findByPk(Number(idTrajet))
    : await Trajet.findOne({
      where: { statut: 'OUVERT', dateDepart: { [Op.gt]: new Date() } },
      include: [{ model: Reservation, as: 'reservations', where: { statut: 'CONFIRMEE' }, required: true }],
      order: [['dateDepart', 'ASC']],
    });
  if (!trajet) {
    console.log('Aucun trajet trouvé (réservez puis acceptez une place d’abord, ou donnez un identifiant).');
    return;
  }
  const dateDepart = new Date(Date.now() + 90 * 60 * 1000);
  await trajet.update({ dateDepart });
  console.log(`Trajet ${trajet.id} (${trajet.depart} → ${trajet.arrivee}) : départ avancé à ${dateDepart.toLocaleTimeString('fr-FR')}.`);
}

async function historiqueTardives(email) {
  const user = email && (await User.findOne({ where: { email: email.trim().toLowerCase() } }));
  if (!user) {
    console.log('Utilisateur introuvable. Exemple : npm run demo:historique-tardives -- yasmine@univ.tn');
    return;
  }
  const hier = new Date(Date.now() - 24 * 60 * 60 * 1000);
  for (let i = 1; i <= 3; i += 1) {
    const m = await MouvementPoints.create({
      userId: user.id, motif: 'ANNULATION_TARDIVE', points: -10, pointsAppliques: 0, reference: `demo:${i}`,
    });
    // createdAt est rempli automatiquement : on le recule à hier
    await sequelize.query('UPDATE mouvements_points SET createdAt = ? WHERE id = ?', { replacements: [hier, m.id] });
  }
  console.log(`${user.email} : 3 annulations tardives ajoutées (hier). La prochaine suspendra le compte 7 jours.`);
}

const [commande, argument] = process.argv.slice(2);
const actions = { 'depart-proche': departProche, 'historique-tardives': historiqueTardives };

(actions[commande] || (async () => console.log('Commande inconnue.')))(argument)
  .then(() => sequelize.close())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });