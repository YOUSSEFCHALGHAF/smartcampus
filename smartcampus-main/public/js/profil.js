// SMARTC-12 : page « Mon profil » (profil + véhicule)
const formProfil = document.getElementById('form-profil');
const formVehicule = document.getElementById('form-vehicule');
const PREFS = ['nonFumeur', 'musique', 'discussion'];
const valeur = (id) => document.getElementById(id).value;

function message(prefixe, erreur, succes) {
  document.getElementById(`erreur-${prefixe}`).textContent = erreur || '';
  document.getElementById(`succes-${prefixe}`).textContent = succes || '';
}

async function charger() {
  await pageProtegee();
  const { user, vehicule } = await api('/api/profil');
  ['prenom', 'nom', 'telephone', 'photoUrl'].forEach((c) => { document.getElementById(c).value = user[c] || ''; });
  PREFS.forEach((p) => { document.getElementById(p).checked = Boolean((user.preferences || {})[p]); });
  if (vehicule) {
    ['marque', 'modele', 'couleur', 'immatriculation'].forEach((c) => { document.getElementById(c).value = vehicule[c] || ''; });
  }
}

formProfil.addEventListener('submit', async (e) => {
  e.preventDefault();
  message('profil');
  try {
    await api('/api/profil', {
      method: 'PUT',
      body: JSON.stringify({
        prenom: valeur('prenom'), nom: valeur('nom'), telephone: valeur('telephone'), photoUrl: valeur('photoUrl'),
        preferences: Object.fromEntries(PREFS.map((p) => [p, document.getElementById(p).checked])),
      }),
    });
    signalerChamps(formProfil);
    message('profil', '', 'Profil enregistré.');
  } catch (err) {
    signalerChamps(formProfil, err.donnees && err.donnees.champs); // CA3 : champ signalé
    message('profil', err.message);
  }
});

formVehicule.addEventListener('submit', async (e) => {
  e.preventDefault();
  message('vehicule');
  try {
    await api('/api/profil/vehicule', {
      method: 'PUT',
      body: JSON.stringify({ marque: valeur('marque'), modele: valeur('modele'), couleur: valeur('couleur'), immatriculation: valeur('immatriculation') }),
    });
    signalerChamps(formVehicule);
    message('vehicule', '', 'Véhicule enregistré : vous pouvez proposer des trajets.'); // CA1
  } catch (err) {
    signalerChamps(formVehicule, err.donnees && err.donnees.champs);
    message('vehicule', err.message);
  }
});

charger().catch(() => {});
