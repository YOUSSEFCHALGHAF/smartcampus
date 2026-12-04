// Crée des utilisateurs de démonstration (mot de passe : Passw0rd!)
require('dotenv').config({ quiet: true });
const bcrypt = require('bcryptjs');
const { sequelize, User, Notification, Vehicule, Trajet } = require('../src/models');

async function seed() {
  await sequelize.sync({ force: true }); // ATTENTION : vide la base
  const rounds = Number(process.env.BCRYPT_ROUNDS) || 10;
  const motDePasseHash = await bcrypt.hash('Passw0rd!', rounds);

  await User.bulkCreate([
    { nom: 'C', prenom: 'Yasmine', email: 'yasmine@univ.tn', motDePasseHash },
    { nom: 'B', prenom: 'Amine', email: 'amine@univ.tn', motDePasseHash },
    { nom: 'R', prenom: 'Rania', email: 'rania@univ.tn', motDePasseHash },
  ]);

  const yasmine = await User.findOne({ where: { email: 'yasmine@univ.tn' } });
  await Notification.bulkCreate([
    { userId: yasmine.id, type: 'DEMANDE', titre: 'Nouvelle demande de réservation', message: 'Amine souhaite réserver une place dans votre trajet de demain.', emailStatut: 'ENVOYE' },
    { userId: yasmine.id, type: 'RAPPEL', titre: 'Rappel de trajet', message: 'Votre trajet part demain à 8h00.', emailStatut: 'ENVOYE' },
  ]);

  // Module Mobilité Verte : Amine est conducteur et propose des trajets demain
  const amine = await User.findOne({ where: { email: 'amine@univ.tn' } });
  await amine.update({ telephone: '+216 20 123 456' });
  await yasmine.update({ telephone: '+216 50 987 654' });
  await Vehicule.create({ userId: amine.id, marque: 'Peugeot', modele: '208', couleur: 'Gris', immatriculation: '123 TU 4567' });
  const demain = (h, m = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(h, m, 0, 0);
    return d;
  };
  await Trajet.bulkCreate([
    { conducteurId: amine.id, depart: 'Ariana Centre', arrivee: 'Campus Polytech', dateDepart: demain(7, 45), distanceKm: 12, placesTotal: 3, placesDisponibles: 3 },
    { conducteurId: amine.id, depart: 'La Marsa', arrivee: 'Campus Polytech', dateDepart: demain(8, 30), distanceKm: 18, placesTotal: 2, placesDisponibles: 2 },
    { conducteurId: amine.id, depart: 'Campus Polytech', arrivee: 'Ariana Centre', dateDepart: demain(17, 30), distanceKm: 12, placesTotal: 3, placesDisponibles: 3 },
  ]);

  console.log('3 utilisateurs créés (mot de passe : Passw0rd!), Amine a un véhicule et 3 trajets demain');
  await sequelize.close();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
