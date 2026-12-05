// Fichier : public/js/nouveau-mot-de-passe.js
// SMARTC-14 : page ouverte depuis le lien reçu par e-mail
//  CA2 : lien expiré → message + bouton « M'envoyer un nouveau lien »
//  CA3 : nouveau mot de passe → retour à la connexion
const formulaire = document.getElementById('form-nouveau');
const zoneMessage = document.getElementById('message');
const chargement = document.getElementById('chargement');
const btnRenvoyer = document.getElementById('btn-renvoyer');
const lienOubli = document.getElementById('lien-oubli');
const token = new URLSearchParams(window.location.search).get('token');

// Comme verifier.js (SMARTC-6) : le jeton est envoyé en POST puis retiré de la barre d'adresse
window.history.replaceState(null, '', '/nouveau-mot-de-passe.html');

function afficher(texte, classe) {
  zoneMessage.textContent = texte;
  zoneMessage.className = classe;
}

// Selon l'erreur renvoyée par le serveur, on propose la bonne solution
function gererErreurLien(err) {
  formulaire.hidden = true;
  afficher(err.message, 'erreur');
  const code = err.donnees && err.donnees.code;
  if (code === 'LIEN_EXPIRE') {
    btnRenvoyer.hidden = false; // CA2 : un nouveau lien est proposé
  } else {
    lienOubli.hidden = false; // lien inconnu ou déjà utilisé
  }
}

// 1) Au chargement : le lien est-il encore valable ?
async function verifierLien() {
  if (!token) {
    chargement.hidden = true;
    return gererErreurLien(new Error('Lien invalide. Ouvrez le lien reçu par e-mail.'));
  }
  try {
    await api('/api/auth/verifier-reinitialisation', { method: 'POST', body: JSON.stringify({ token }) });
    formulaire.hidden = false;
  } catch (err) {
    gererErreurLien(err);
  } finally {
    chargement.hidden = true;
  }
}

// 2) CA2 : « M'envoyer un nouveau lien »
btnRenvoyer.addEventListener('click', async () => {
  btnRenvoyer.disabled = true;
  try {
    const resultat = await api('/api/auth/renvoyer-reinitialisation', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
    afficher(resultat.message, 'succes');
    btnRenvoyer.hidden = true;
  } catch (err) {
    afficher(err.message, 'erreur');
  } finally {
    btnRenvoyer.disabled = false;
  }
});

// 3) CA3 : enregistrer le nouveau mot de passe
formulaire.addEventListener('submit', async (event) => {
  event.preventDefault();
  const motDePasse = document.getElementById('motDePasse').value;

  // Vérification rapide dans le navigateur (le serveur revérifie tout)
  if (motDePasse !== document.getElementById('confirmation').value) {
    return afficher('Les deux mots de passe ne sont pas identiques.', 'erreur');
  }

  const bouton = document.getElementById('btn-valider');
  bouton.disabled = true;
  try {
    const resultat = await api('/api/auth/reinitialiser-mot-de-passe', {
      method: 'POST',
      body: JSON.stringify({ token, motDePasse }),
    });
    supprimerToken(); // une session ouverte dans ce navigateur est fermée elle aussi
    window.location.replace(resultat.redirect); // /login.html?reinitialise=1
  } catch (err) {
    if (err.donnees && err.donnees.code) {
      gererErreurLien(err); // lien expiré ou utilisé entre-temps
    } else {
      afficher(err.message, 'erreur'); // ex : mot de passe trop faible
    }
  } finally {
    bouton.disabled = false;
  }
});

verifierLien();