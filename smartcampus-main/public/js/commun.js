// Outils communs aux pages du module Mobilité Verte
function creer(tag, props = {}, ...enfants) {
  const el = Object.assign(document.createElement(tag), props); // textContent : pas d'injection HTML
  enfants.filter((e) => e !== null && e !== undefined).forEach((e) => el.append(e));
  return el;
}

function formaterDate(iso) {
  return new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

const LIBELLES_STATUT = {
  OUVERT: 'Ouvert', ANNULE: 'Annulé', TERMINE: 'Terminé',
  EN_ATTENTE: 'En attente', CONFIRMEE: 'Confirmée', REFUSEE: 'Refusée', EXPIREE: 'Expirée', ANNULEE: 'Annulée',
};

function pastilleStatut(statut) {
  return creer('span', { className: `statut ${statut}`, textContent: LIBELLES_STATUT[statut] || statut });
}

/** Vérifie le jeton puis affiche la page ; renvoie l'utilisateur connecté */
async function pageProtegee() {
  if (!getToken()) return allerALaConnexion();
  const { user } = await api('/api/auth/me');
  document.body.hidden = false;
  return user;
}

/** Met en évidence les champs signalés par le serveur (réponse { champs: [...] }) */
function signalerChamps(formulaire, champs = []) {
  formulaire.querySelectorAll('.champ-erreur').forEach((el) => el.classList.remove('champ-erreur'));
  champs.forEach((nom) => {
    const el = formulaire.querySelector(`[name="${nom}"]`);
    if (el) el.classList.add('champ-erreur');
  });
}

window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.reload(); });
