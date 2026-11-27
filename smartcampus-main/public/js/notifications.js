// Centre de notifications + préférences e-mail
const LIBELLES_TYPE = { DEMANDE: 'Demande', ACCEPTATION: 'Acceptation', ANNULATION: 'Annulation', RAPPEL: 'Rappel' };

function formaterDate(iso) {
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function creer(tag, props = {}, ...enfants) {
  const el = Object.assign(document.createElement(tag), props); // textContent : pas d'injection HTML
  enfants.forEach((e) => el.append(e));
  return el;
}

async function chargerNotifications() {
  const { notifications, nonLues } = await api('/api/notifications');

  const compteur = document.getElementById('compteur');
  compteur.textContent = nonLues;
  compteur.hidden = nonLues === 0;

  const liste = document.getElementById('liste');
  liste.replaceChildren();
  if (notifications.length === 0) {
    liste.append(creer('li', { className: 'vide', textContent: 'Aucune notification sur les 30 derniers jours.' }));
    return;
  }

  notifications.forEach((n) => {
    const corps = creer(
      'div',
      {},
      creer('div', {}, creer('span', { className: 'badge', textContent: LIBELLES_TYPE[n.type] }), n.titre),
      creer('div', { className: 'meta', textContent: n.message }),
      creer('div', { className: 'meta', textContent: formaterDate(n.createdAt) })
    );
    const li = creer('li', { className: `notif ${n.lue ? 'lue' : 'non-lue'}` }, creer('span', { className: 'pastille' }), corps);
    if (!n.lue) {
      li.style.cursor = 'pointer';
      li.title = 'Marquer comme lue';
      li.addEventListener('click', async () => {
        await api(`/api/notifications/${n.id}/lue`, { method: 'PATCH' });
        chargerNotifications();
      });
    }
    liste.append(li);
  });
}

async function chargerPreferences() {
  const { preferences } = await api('/api/notifications/preferences');
  const zone = document.getElementById('preferences');
  zone.replaceChildren();
  preferences.forEach((p) => {
    const cache = creer('input', { type: 'checkbox', checked: p.emailActif, id: `pref-${p.type}` });
    cache.addEventListener('change', async () => {
      try {
        await api(`/api/notifications/preferences/${p.type}`, {
          method: 'PUT',
          body: JSON.stringify({ emailActif: cache.checked }),
        });
      } catch {
        cache.checked = !cache.checked; // on annule l'affichage si l'enregistrement échoue
      }
    });
    zone.append(
      creer('div', { className: 'pref' }, creer('label', { htmlFor: cache.id, textContent: `E-mail : ${p.libelle}` }), cache)
    );
  });
}

document.getElementById('btn-lire-tout').addEventListener('click', async () => {
  await api('/api/notifications/lire-tout', { method: 'POST' });
  chargerNotifications();
});

async function demarrer() {
  if (!getToken()) return allerALaConnexion();
  try {
    await api('/api/auth/me');
    await Promise.all([chargerNotifications(), chargerPreferences()]);
    document.body.hidden = false;
  } catch {
    /* api() a déjà redirigé si nécessaire */
  }
}

window.addEventListener('pageshow', (e) => { if (e.persisted) demarrer(); });
demarrer();
