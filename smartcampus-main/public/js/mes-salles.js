// SMARTC-19 (modifier / annuler / libérer) + SMARTC-21 (QR code de check-in)
const liste = document.getElementById('reservations');
const zoneErreur = document.getElementById('erreur');
const zoneSucces = document.getElementById('succes');

async function action(url, options) {
  zoneErreur.textContent = '';
  zoneSucces.textContent = '';
  try {
    const { message } = await api(url, options);
    zoneSucces.textContent = message;
    await charger();
  } catch (err) {
    zoneErreur.textContent = err.message;
  }
}

function formulaireModification(r) {
  const debut = new Date(r.debut);
  const duree = Math.round((new Date(r.fin) - debut) / 60000);
  const champDate = creer('input', { type: 'date', value: `${debut.getFullYear()}-${String(debut.getMonth() + 1).padStart(2, '0')}-${String(debut.getDate()).padStart(2, '0')}` });
  const champHeure = creer('input', { type: 'time', step: 1800, value: heureLocale(r.debut) });
  const ok = creer('button', { textContent: 'Enregistrer' });
  ok.addEventListener('click', () => {
    const d = new Date(`${champDate.value}T${champHeure.value}`);
    action(`/api/reservations-salles/${r.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ debut: d.toISOString(), fin: new Date(d.getTime() + duree * 60000).toISOString() }),
    });
  });
  return creer('div', { className: 'ligne', style: 'margin-top:.5rem' }, champDate, champHeure, ok);
}

async function charger() {
  const { reservations } = await api('/api/reservations-salles/mes');
  liste.replaceChildren();
  if (!reservations.length) {
    liste.append(creer('li', { className: 'vide' }, 'Aucune réservation. ', creer('a', { href: '/salles.html', textContent: 'Réserver une salle' })));
    return;
  }
  const maintenant = Date.now();
  reservations.forEach((r) => {
    const commence = new Date(r.debut).getTime() <= maintenant;
    const actions = creer('div', { className: 'actions' });
    const details = creer('div', {},
      creer('strong', { textContent: `${r.salle.nom} · ${formaterDate(r.debut)}–${heureLocale(r.fin)} ` }),
      pastilleStatut(r.statut),
      creer('div', { className: 'meta', textContent: r.salle.batiment }));

    if (r.statut === 'CONFIRMEE' && !commence) {
      const modifier = creer('button', { className: 'secondaire', textContent: 'Modifier' });
      modifier.addEventListener('click', () => { modifier.disabled = true; details.append(formulaireModification(r)); });
      const annuler = creer('button', { className: 'danger', textContent: 'Annuler' });
      annuler.addEventListener('click', () => action(`/api/reservations-salles/${r.id}/annuler`, { method: 'PATCH' }));
      actions.append(modifier, annuler);
    }
    // Libération anticipée seulement après le check-in (sinon : no-show automatique)
    if (r.statut === 'EN_COURS') {
      const liberer = creer('button', { className: 'secondaire', textContent: 'Libérer la salle' });
      liberer.addEventListener('click', () => action(`/api/reservations-salles/${r.id}/liberer`, { method: 'PATCH' }));
      actions.append(liberer);
    }
    if (r.qrCode) {
      details.append(
        creer('img', { className: 'qr', src: r.qrCode, alt: `QR code de check-in pour ${r.salle.nom}` }),
        creer('a', { href: r.lienCheckin, className: 'meta', textContent: 'Ouvrir le lien de check-in' }));
    }
    liste.append(creer('li', {}, details, actions));
  });
}

pageProtegee().then(charger).catch(() => {});
