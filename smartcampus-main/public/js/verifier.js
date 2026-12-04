// SMARTC-6 CA3 : page ouverte depuis le lien reçu par e-mail
const zoneMessage = document.getElementById('message');
const token = new URLSearchParams(window.location.search).get('token');

// Le jeton est envoyé en POST (pas laissé dans les journaux du serveur)
// puis retiré de la barre d'adresse.
window.history.replaceState(null, '', '/verifier.html');

(async () => {
  try {
    const resultat = await api('/api/auth/verifier-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
    zoneMessage.textContent = resultat.message;
  } catch (err) {
    zoneMessage.textContent = err.message;
    zoneMessage.classList.add('erreur');
  }
})();
