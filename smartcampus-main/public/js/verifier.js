// SMARTC-6 CA3 : page ouverte depuis le lien reçu par e-mail
const formulaire = document.getElementById('form-verification');
const zoneMessage = document.getElementById('message');
const bouton = document.getElementById('btn-activer');
const token = new URLSearchParams(window.location.search).get('token');

// Le jeton est envoyé en POST (pas laissé dans les journaux du serveur)
// puis retiré de la barre d'adresse.
window.history.replaceState(null, '', '/verifier.html');

if (!token) {
  formulaire.hidden = true;
  zoneMessage.textContent = 'Lien de vérification invalide. Ouvrez le lien reçu par e-mail.';
  zoneMessage.className = 'erreur';
}

formulaire.addEventListener('submit', async (event) => {
  event.preventDefault();
  zoneMessage.textContent = '';
  bouton.disabled = true;
  try {
    const resultat = await api('/api/auth/verifier-email', {
      method: 'POST',
      body: JSON.stringify({ token, motDePasse: document.getElementById('motDePasse').value }),
    });
    formulaire.hidden = true;
    zoneMessage.textContent = resultat.message;
    zoneMessage.className = 'succes';
  } catch (err) {
    zoneMessage.textContent = err.message;
    zoneMessage.className = 'erreur';
    document.getElementById('motDePasse').value = '';
  } finally {
    bouton.disabled = false;
  }
});
