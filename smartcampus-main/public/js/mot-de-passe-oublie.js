// Fichier : public/js/mot-de-passe-oublie.js
// SMARTC-14 CA1 : page « Mot de passe oublié »
const formulaire = document.getElementById('form-oubli');
const zoneMessage = document.getElementById('message');
const bouton = document.getElementById('btn-envoyer');

formulaire.addEventListener('submit', async (event) => {
  event.preventDefault();
  zoneMessage.textContent = '';
  bouton.disabled = true;
  try {
    const resultat = await api('/api/auth/mot-de-passe-oublie', {
      method: 'POST',
      body: JSON.stringify({ email: document.getElementById('email').value }),
    });
    // BNF-05 : le même message, que l'adresse ait un compte ou non
    formulaire.hidden = true;
    zoneMessage.textContent = resultat.message;
    zoneMessage.className = 'succes';
  } catch (err) {
    zoneMessage.textContent = err.message; // ex : trop de demandes (429)
    zoneMessage.className = 'erreur';
  } finally {
    bouton.disabled = false;
  }
});