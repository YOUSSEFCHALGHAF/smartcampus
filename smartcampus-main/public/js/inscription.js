// SMARTC-6 : page d'inscription (CA1 + CA2)
const formulaire = document.getElementById('form-inscription');
const zoneErreur = document.getElementById('erreur');
const zoneSucces = document.getElementById('succes');
const bouton = document.getElementById('btn-inscription');

// Déjà connecté ? On va directement à l'accueil
if (getToken()) window.location.replace('/accueil.html');

formulaire.addEventListener('submit', async (event) => {
  event.preventDefault();
  zoneErreur.textContent = '';
  zoneSucces.textContent = '';
  bouton.disabled = true;

  try {
    const resultat = await api('/api/auth/inscription', {
      method: 'POST',
      body: JSON.stringify({
        prenom: document.getElementById('prenom').value,
        nom: document.getElementById('nom').value,
        email: document.getElementById('email').value,
        role: document.getElementById('role').value,
        motDePasse: document.getElementById('motDePasse').value,
        consentementRgpd: document.getElementById('consentement').checked,
      }),
    });
    // CA1 : l'e-mail de vérification est parti
    zoneSucces.textContent = resultat.message;
    formulaire.reset();
  } catch (err) {
    zoneErreur.textContent = err.message; // CA2 : domaine refusé, mot de passe trop faible...
    document.getElementById('motDePasse').value = '';
  } finally {
    bouton.disabled = false;
  }
});
