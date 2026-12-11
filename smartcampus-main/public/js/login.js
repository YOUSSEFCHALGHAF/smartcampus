// Page de connexion (CA1 + CA2)
const formulaire = document.getElementById('form-login');
const zoneErreur = document.getElementById('erreur');
const bouton = document.getElementById('btn-connexion');

// Déjà connecté ? On va directement à l'accueil
if (getToken()) window.location.replace('/accueil.html');

// SMARTC-14 : retour de la page « Nouveau mot de passe »
if (new URLSearchParams(window.location.search).get('reinitialise') === '1') {
  const info = document.getElementById('info');
  info.textContent = 'Mot de passe modifié. Connectez-vous avec votre nouveau mot de passe.';
  info.hidden = false;
}

formulaire.addEventListener('submit', async (event) => {
  event.preventDefault();
  zoneErreur.textContent = '';
  bouton.disabled = true;

  try {
    const resultat = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('email').value,
        motDePasse: document.getElementById('motDePasse').value,
      }),
    });
    setToken(resultat.token); // CA1 : on garde le jeton
    // SMARTC-21 : un QR code scanné avant la connexion ramène au check-in
    const checkinEnAttente = sessionStorage.getItem('smartcampus_checkin_en_attente');
    window.location.replace(checkinEnAttente ? '/checkin.html' : resultat.redirect); // CA1 : direction l'accueil
  } catch (err) {
    zoneErreur.className = 'erreur';
    zoneErreur.textContent = err.message; // CA2 : "Identifiants invalides."
    document.getElementById('motDePasse').value = '';
    // SMARTC-6 : compte pas encore vérifié, on propose de renvoyer le lien
    boutonRenvoyer.hidden = !(err.donnees && err.donnees.verificationRequise);
  } finally {
    bouton.disabled = false;
  }
});

// SMARTC-6 : renvoi du lien de vérification (lien expiré ou e-mail perdu)
const boutonRenvoyer = document.getElementById('btn-renvoyer');
boutonRenvoyer.addEventListener('click', async () => {
  boutonRenvoyer.disabled = true;
  try {
    const resultat = await api('/api/auth/renvoyer-verification', {
      method: 'POST',
      body: JSON.stringify({ email: document.getElementById('email').value }),
    });
    zoneErreur.className = 'succes'; // message de réussite : en vert
    zoneErreur.textContent = resultat.message;
    boutonRenvoyer.hidden = true;
  } catch (err) {
    zoneErreur.className = 'erreur';
    zoneErreur.textContent = err.message;
  } finally {
    boutonRenvoyer.disabled = false;
  }
});
